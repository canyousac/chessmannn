# Phase 5.4 — WhatsApp Provider Audit & Validation

Canonical reference for the WhatsApp notification provider. Phase 5.5 items
(retry worker, in-app, email, preferences, notification centre) are out of scope.

## Pipeline

```text
workflow (registration / payment / confirmation)
  -> publishers.ts  (publishNotificationSafely — never throws)
  -> NotificationService.publish  (validate, idempotency check, record event)
  -> notification_events                       [outbox row 1]
  -> NotificationDispatcher  (per recipient x channel)
  -> DefaultChannelRouter  (event channels ∩ registered ∩ available ∩ supports)
  -> WhatsAppNotificationChannel.send
  -> WhatsAppCloudClient  POST {base}/{version}/{phoneNumberId}/messages
  -> Meta Cloud API
  -> notification_deliveries                   [outbox row 2, status/message id]
```

Channel registration is automatic: `createDefaultChannels()` instantiates the
WhatsApp channel and registers it only when it reports `available`.
`registerWhatsAppChannel()` remains an optional, idempotent bootstrap helper.

## Configuration (environment only, never hardcoded)

| Variable | Required | Default |
| --- | --- | --- |
| `WHATSAPP_APP_ID` | yes | — |
| `WHATSAPP_APP_SECRET` | yes | — |
| `WHATSAPP_WABA_ID` | yes | — |
| `WHATSAPP_PHONE_NUMBER_ID` | yes | — |
| `WHATSAPP_ACCESS_TOKEN` | yes | — |
| `WHATSAPP_API_VERSION` | no | `v23.0` |
| `WHATSAPP_TEMPLATE_LANGUAGE` | no | `en_US` |
| `WHATSAPP_API_BASE_URL` | no | `https://graph.facebook.com` |
| `WHATSAPP_TEMPLATE_OVERRIDE` | no | unset (production mapping) |

Any missing required variable yields `config: null` plus the missing list; the
channel reports `available: false`, the router never selects it, and the
dispatcher records `skipped / no_channel`. Nothing throws.

Transport: `POST {base}/{version}/{phoneNumberId}/messages`,
`Authorization: Bearer <WHATSAPP_ACCESS_TOKEN>`,
`Content-Type: application/json`, body `type: "template"` only — free-form text
is never sent.

## Template resolution

Production mapping (`src/lib/notifications/whatsapp/templates.ts`):

| Event | Template | Body parameters |
| --- | --- | --- |
| `registration.submitted` | `registration_submitted` | full_name, tournament_name, registration_number |
| `registration.confirmed` | `registration_confirmed` | full_name, tournament_name, registration_number, tracking_url |
| `payment.approved` | `payment_approved` | full_name, amount, currency |
| `payment.rejected` | `payment_rejected` | full_name, reason |

`resolveTemplateForEvent(eventName, override)` is the single decision point:

- **Override unset** — production mapping, ordered positional parameters
  (missing values fall back to the recipient name for `full_name`, otherwise the
  `-` placeholder).
- **Override set** — every event sends that template. A known production
  template keeps its parameter shape; any other name (e.g. Meta's
  `hello_world`, which declares no variables) is sent with `components: []`.
- The notification event, payload, recipients and both outbox rows are
  unchanged — only the outgoing Meta template name differs.

### Production switch (configuration only)

While templates are in review:

```
WHATSAPP_TEMPLATE_OVERRIDE=hello_world
```

Once `registration_submitted`, `payment_approved`, `payment_rejected` and
`registration_confirmed` are Approved in Meta:

1. Remove `WHATSAPP_TEMPLATE_OVERRIDE` (or set it blank) in the environment —
   locally in `.env`, in Vercel under Project → Settings → Environment
   Variables.
2. Confirm `WHATSAPP_TEMPLATE_LANGUAGE` matches the approved template locale
   (`en_US`).
3. Restart / redeploy so the server process re-reads the environment.

No code change, no recompilation, no migration. A blank or whitespace-only
value counts as unset.

## Error handling contract

Provider failures never affect business workflows. Every publish call is wrapped
in `publishNotificationSafely` and `send()` never throws:

| Situation | Delivery status | Recorded |
| --- | --- | --- |
| Config missing | `skipped` | `not_configured` + missing variables |
| No/invalid recipient number | `skipped` | `no_phone_number` |
| Event has no template and no override | `skipped` | `no_template` |
| Meta error / HTTP error | `failed` | `meta_<code>` or `http_<status>` + Meta message |
| Network error or timeout | `failed` | `network_error` + message |
| Success | `sent` | `provider_message_id` = `messages[0].id` |

Failed deliveries carry `attempt_count`, `last_attempt_at`, `error_message` and
`next_retry_at` (`last update + 5 minutes`). No worker consumes `next_retry_at`
yet — that is Phase 5.5.

Idempotency is enforced by the unique index on
`notification_events.idempotency_key`: a duplicate publish records nothing and
sends nothing (`duplicate: true`).

## End-to-end test checklist (`hello_world`)

Preconditions: all five required variables set, `WHATSAPP_API_VERSION=v23.0`,
`WHATSAPP_TEMPLATE_LANGUAGE=en_US`, `WHATSAPP_TEMPLATE_OVERRIDE=hello_world`,
and the test phone number added as a recipient in Meta while the WABA is still
unverified.

For each flow below, verify:

1. `notification_events` row created (correct `event_name`, org, tournament,
   `idempotency_key`).
2. `notification_deliveries` row created with `channel = 'whatsapp'`.
3. Meta request sent to `/v23.0/{phone_number_id}/messages` with
   `template.name = "hello_world"` and `components: []`.
4. `status = 'sent'`, `attempt_count = 1`, `provider_message_id` starts with
   `wamid.`.
5. Message received on the test handset.
6. Event name in the outbox is still the original business event, not
   `hello_world`.

| Flow | Trigger |
| --- | --- |
| Registration submitted | Submit the public registration form with a WhatsApp number |
| Payment approved | Approve a payment in Payment Verification |
| Payment rejected | Reject a payment with a reason |
| Registration confirmed | Confirm a registration (or approve a paid registration) |

### Failure tests

| Test | Setup | Expected |
| --- | --- | --- |
| Invalid token | Corrupt `WHATSAPP_ACCESS_TOKEN` | Workflow succeeds; delivery `failed`, `error_message` from Meta, `next_retry_at` set |
| Invalid phone number | Registrant phone `12` | Delivery `skipped` / `no_phone_number`; workflow succeeds |
| Missing env var | Unset `WHATSAPP_PHONE_NUMBER_ID` | Channel unavailable; delivery `skipped` / `no_channel`; workflow succeeds |
| Meta API failure | Point `WHATSAPP_API_BASE_URL` at a 500 stub | Delivery `failed`, `http_500` |
| Network timeout | Point `WHATSAPP_API_BASE_URL` at an unroutable host | Delivery `failed`, `network_error` |
| Duplicate publication | Approve the same payment twice | Second publish is a no-op (`duplicate`), no second event, no second Meta call |

Automated coverage: `tests/notifications/whatsapp-provider.test.ts`,
`tests/notifications/whatsapp-template-override.test.ts`,
`tests/notifications/event-wiring.test.ts`,
`tests/notifications/outbox-persistence.test.ts`. No test touches the network.

## Payload completeness (Phase 5.4 audit)

Meta body variables are positional. The mapper in
`src/lib/notifications/whatsapp/templates.ts` reads payload keys, so a key the
publisher never sets renders as the placeholder `-`.

| Template | {{1}} | {{2}} | {{3}} |
| --- | --- | --- | --- |
| `registration_submitted` | `full_name` | `tournament_name` | `tracking_url` |
| `registration_confirmed` | `full_name` | `tournament_name` | `registration_number` (+ {{4}} `tracking_url`) |
| `payment_approved` | `full_name` | `amount` | `currency` |
| `payment_rejected` | `full_name` | `reason` | — |

Every publisher emits `player_name`, `full_name`, `tournament_name`,
`organization_name`, `registration_number` and `tracking_url`.

`tracking_url` is `${APP_BASE_URL}/status/{registration public token}`. The
origin comes from `APP_BASE_URL` (falling back to the platform deployment host);
nothing is hardcoded, and the key is omitted when no origin is configured.

Context resolution:
- public submission — from the already-loaded `public_registration_view`
- payment decisions and organizer confirmation —
  `resolveRegistrationNotificationContext` (`src/services/registration/notificationContext.server.ts`)

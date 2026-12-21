# ADR-0032: Payment configuration UI and public status page

- Status: Accepted
- Date: 2026-08-05
- Supersedes: none
- Amended by: ADR-0033 (the automatic OCR trigger described here was removed)
- Related: ADR-0028 (QR payments), ADR-0030 (payment verification), ADR-0033 (OCR removal)

## Context

Phases 3 and 4 shipped complete backend capability — organization/tournament
payment settings services, the payment state machine and the confirmation
engine — but two capabilities had no call site:

1. `getOrganizationPaymentMethod` / `saveOrganizationPaymentMethod` and
   `saveTournamentPaymentSettings` had no organizer UI, so no tournament could
   actually be configured to collect an entry fee.
2. `getPublicRegistrationStatus` had no route, so registrants had no way to
   follow their registration after submitting.

## Decision

Integration only. No engine, registry, pipeline contract, state machine or
workflow was redesigned.

1. **Payment settings UI.** `OrganizationPaymentSettings` (organization UPI
   identity, display name, QR image upload into the public `payment-qr` bucket
   under the `organization_id/` prefix) and `TournamentPaymentSettingsPanel`
   (entry fee, currency, provider selection, instructions) call the existing
   services unchanged. Mounted at `/settings` and as a Settings tab on
   `/tournaments/$slug/payments`.

2. **Public status page.** `/status/$token` renders
   `getPublicRegistrationStatus` through the confirmation engine's derived
   state, readiness score and blockers. No PII, `noindex`, keyed only by the
   unguessable registration token. The confirmation screen links to it.

## Consequences

- Organizers can configure payments without SQL.
- Registrants have a durable self-service status link, reducing organizer
  inbound.

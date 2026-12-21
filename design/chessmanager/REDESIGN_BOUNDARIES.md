# ChessManager — Redesign Boundaries

The redesign must improve the interface **without changing how ChessManager works**. These boundaries apply to every future redesign task.

## Must be preserved (never touched by a redesign task)

- Business logic and business rules of any module
- Database schema, migrations under `db/migrations/`, RLS policies, grants
- Supabase architecture, clients, auth middleware, server functions' behaviour
- API contracts: server function names, inputs, outputs, error shapes; public routes under `src/routes/api/public/*`
- Authentication and session handling
- Authorization, roles, permissions, and organization/academy scoping
- Routing: route paths, params, redirects, URL contracts (tab/filter query params may only be *added*, never renamed silently)
- Tournament logic: rounds, byes, forfeits, standings, tiebreaks
- Pairing logic and the pairing engine (`docs/PAIRING_ENGINE.md`, `scripts/pairing/*`)
- Registration logic: forms, availability, approval, registration numbers
- Check-in logic and QR handling
- Payment logic: gateway contracts, webhooks, verification, refunds
- WhatsApp / notification behaviour: templates, outbox, delivery, channel gating
- Existing integrations and their configuration
- Existing test suites' expectations of behaviour (selector/text updates are allowed only when the test asserts presentation, and must be called out)

## Allowed without further approval

- Visual redesign of existing screens
- Layout and composition improvements
- Spacing, alignment, and density changes
- Typography scale and hierarchy
- Colour token values and semantic token additions
- Component styling and variants (`src/components/ui`, feature components' presentation)
- Responsive improvements and mobile-specific layouts
- Accessibility improvements (semantics, labels, focus, contrast, targets)
- Interaction improvements that do not change outcomes (inline editing instead of a dialog, optimistic UI with identical server calls)
- Purposeful animations that follow ANIMATION_GUIDELINES
- Copy improvements to labels, empty states, and error presentation — provided the meaning is unchanged

## Requires explicit approval before any change

- Business rules
- Data models and types in `src/integrations/supabase/types.ts`
- API contracts (server function signatures, response shapes)
- Database behaviour: triggers, functions, policies, defaults
- Permissions and role checks
- Tournament calculations (scores, tiebreaks, standings ordering)
- Pairing algorithms
- Payment behaviour (amounts, statuses, refund flows, webhook handling)
- Messaging behaviour (when a message is sent, to whom, with which template)
- Adding, removing, or swapping dependencies — including UI libraries
- Changing route paths or removing screens

## Working rules for redesign tasks

1. **Presentation-only diffs.** If a redesign PR touches a `*.server.ts`, a migration, or a server function handler, it has left its lane — split it.
2. **Tokens first.** Change values in the token layer (`src/styles.css`); never hardcode colours in components.
3. **One screen at a time**, with before/after evidence and the audit item it addresses.
4. **Tests stay green.** Behavioural tests must pass unchanged; presentational test updates are explicitly listed in the PR summary.
5. **Every task must end with:** successful production build, clean TypeScript, clean ESLint.
6. **When a UX improvement requires a logic change**, stop and raise it as a separate proposal rather than bundling it.

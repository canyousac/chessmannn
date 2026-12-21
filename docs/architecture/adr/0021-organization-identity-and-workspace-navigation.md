# ADR 0021: Organization Identity & Workspace Navigation

- Status: Accepted
- Date: 2026-07-31

## Context

Phase 15.0 turns the generic organizer shell into a branded workspace. The
bootstrap RPC (ADR-0008) names a new organization `<email>'s Organization`,
which is a technical placeholder, not a brand. The old layout also exposed the
signed-in email and a Sign Out button in the header, and shipped a fixed-width
sidebar.

## Decision

1. **Placeholder detection is pure and shared.**
   `src/services/organization/organization-identity.ts` owns
   `isPlaceholderOrganizationName`, name normalization/validation and avatar
   initials. `CurrentOrganization` gains a derived `needsOnboarding` flag; the
   bootstrap RPC and its migration are unchanged.
2. **Renaming stays server-side and RLS-scoped.**
   `updateOrganizationName` is a `createServerFn` behind `requireSupabaseAuth`;
   the existing `organizations_update_admin` policy authorizes it. No
   service-role key, no client-side writes to `organizations`.
3. **Organization identity is client context.**
   `OrganizationProvider` (`src/hooks/useOrganization.tsx`) holds the resolved
   organization for the `_authenticated` subtree so a rename immediately
   rebrands the sidebar, header and profile without a router reload.
4. **The workspace sidebar is bespoke, not shadcn `sidebar.tsx`.**
   The requirement set (drag-to-resize, persisted width, 72px collapsed rail,
   double-click reset, keyboard resize) is outside that component's model.
   `SidebarContents` is shared by the desktop aside and the mobile `Sheet`
   drawer. Width/collapsed state persist in `localStorage`, read after
   hydration to avoid SSR mismatch.
5. **Sign Out moved to Settings**; the header keeps only the mobile nav
   trigger and page-specific actions.

## Invariants preserved

- No tournament, pairing, standings, results or playoff logic changed.
- RLS is neither disabled nor widened.
- Standings remain derived on read (ADR-0003/0013); playoff evaluation
  untouched (ADR-0020).

## Consequences

- Multi-org support later only extends the provider + resolution helper.
- Future organization fields (logo, website, description, location) attach to
  the same server function and Settings surface.
## Amendment — Phase 15.0.1 (Navigation & identity polish)

- The standalone `/profile` route is removed. Settings is the single account
  surface with Profile / Organization / Appearance / Account sections.
- Organizations gain `logo_url` (migration `20260729001700_organization_logo.sql`)
  plus a public `organization-logos` storage bucket with admin-only writes scoped
  by org-id folder. Generated initials remain the fallback everywhere.
- Sidebar collapse is driven from the brand area: the toggle only appears on
  hover/focus, the collapsed logo is the expand affordance, and the bottom
  toggle is gone. No new persisted state was introduced.
- The resize affordance is a wider edge gutter using `cursor-col-resize`;
  persisted width and min/max clamping are unchanged.

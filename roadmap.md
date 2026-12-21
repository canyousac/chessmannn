# Migration roadmap

- [x] Bring in ChessManager routes, interface, assets, database migration history, docs, and tests; exclude credentials, generated files, and repository metadata.
- [x] Keep the existing external Supabase project and its user accounts; do not enable Lovable Cloud or run database migrations.
- [x] Preserve payment, messaging, AI, email, OAuth, webhook, and scheduler behavior; document Vercel environment setup without secret values.
- [x] Keep the target TanStack package versions, configure Vercel production output, and verify metadata on every content page.
- [x] Verify ESLint, preview compilation, public database connectivity, desktop/mobile screens, and the full imported test suite; record results in `docs/migration-verification.md`.
- [ ] Verify a separate Vercel production build and TypeScript-clean result; blocked on the configured GitHub/Vercel checks, which the preview results do not expose separately.
- [ ] Verify existing-account and provider operations end-to-end; blocked on authorized account access and deployed provider settings.
- [x] Day 1: add organizer-side coupon configuration, validation, saved edit values, and progress documentation without applying production migrations or changing checkout.

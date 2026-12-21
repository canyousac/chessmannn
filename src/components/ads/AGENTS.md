# Sponsored cards

- Sponsored-card collision handling stays inside PromoAdCard: avoid only fixed/sticky critical controls (scrolling content never hides it), fall back right→left, hide (never dismiss) only when both are blocked; PublicPromoAd skips dismissed/broken ads so one eligible ad still shows.
- Full-page campaigns (FullPageCampaign/CampaignAdmin, src/lib/ads/campaigns.ts) are a separate format: own table, query, seen-store and Realtime signal channel; never feed them into the floating-card selection. Public reads go only through the live_promo_campaigns() function; signals carry no campaign data.

- Both formats share scoped sponsored-ads styles but retain separate delivery models; presentation changes never change scheduling or visitor dismissal.
- Ads administration shares AdsAdminUI editor/list primitives and scoped ads-admin styles; card and campaign mutations stay separate so the presentation cannot fork delivery rules.
- Ads editor command-button and text-input styles exclude checkbox, radio and switch controls so shared form-control dimensions remain authoritative.
- Sponsored-card destinations use the admin-managed promo_ad_approved_domains list (exact or dot-boundary subdomain, never substring), enforced by server, write trigger and public read policy; PromoAdCard only checks URL safety. Full-page campaigns keep their own destination rule.

# Classic pages

- Settings → Try New Features → Artwork Themes (device-local flag in src/lib/features/artwork-themes.ts, default off: only an explicit stored "on" enables) swaps the tournaments list, tournament dashboard and event page for checkpoint-based copies in src/components/classic/ via ArtworkSwitch; why: turning the feature off must restore the pre-artwork look. Every non-artwork improvement (row actions, header pills, card starring, feedback scope, tab behaviour, fixes) must also be ported here; only artwork themes and animated flow stay exclusive to the "on" pages.

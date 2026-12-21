-- Migration: player avatar choice
-- Purpose: stores which avatar from the bundled IP-as-Logo library a player
-- picked. Only the slug is persisted; the image itself is a static asset
-- shipped with the app, so no storage bucket is required. Null means "no
-- avatar chosen" and the UI shows the player's initials instead.

alter table public.players
  add column if not exists avatar_slug text;

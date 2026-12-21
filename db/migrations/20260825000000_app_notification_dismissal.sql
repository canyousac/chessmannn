-- Phase 5.8 — in-app notification "clear" (additive).
--
-- Organizers need to dismiss a notification from their inbox without touching
-- the delivery outbox, which the Notification Center reports on. A dismissal is
-- recipient-scoped soft state: the row stays for reporting, the inbox hides it.
--
-- Down:
--   alter table public.app_notifications drop column if exists dismissed_at;

alter table public.app_notifications
  add column if not exists dismissed_at timestamptz;

create index if not exists app_notifications_recipient_active_idx
  on public.app_notifications (recipient_id, created_at desc)
  where dismissed_at is null;

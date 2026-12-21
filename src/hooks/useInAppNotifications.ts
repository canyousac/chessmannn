// Phase 5.5 — in-app notification inbox state.
//
// Reads the recipient's own rows (RLS scopes to auth.uid()), keeps the unread
// count live over Supabase Realtime and persists read state. Newest first,
// paginated; there is no polling.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import { isInAppIcon, type InAppIcon } from "@/lib/notifications/inApp/presentation";

export const NOTIFICATION_PAGE_SIZE = 15;

export interface InAppNotification {
  id: string;
  eventType: string;
  priority: "low" | "normal" | "high";
  title: string;
  body: string;
  deepLink: string | null;
  /** Registration this notification is about, straight from its metadata. */
  registrationId: string | null;
  icon: InAppIcon;
  readAt: string | null;
  createdAt: string;
}

interface NotificationRow {
  id: string;
  event_type: string;
  priority: string | null;
  title: string;
  body: string | null;
  deep_link: string | null;
  metadata: Record<string, unknown> | null;
  read_at: string | null;
  dismissed_at: string | null;
  created_at: string;
}

function toNotification(row: NotificationRow): InAppNotification {
  const icon = row.metadata?.["icon"];
  const registrationId = row.metadata?.["registration_id"];
  return {
    id: row.id,
    eventType: row.event_type,
    priority:
      row.priority === "high" || row.priority === "low"
        ? row.priority
        : ("normal" as InAppNotification["priority"]),
    title: row.title,
    body: row.body ?? "",
    deepLink: row.deep_link,
    registrationId: typeof registrationId === "string" && registrationId ? registrationId : null,
    icon: isInAppIcon(icon) ? icon : "info",
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

const SELECT =
  "id,event_type,priority,title,body,deep_link,metadata,read_at,dismissed_at,created_at";

export function useInAppNotifications() {
  const [items, setItems] = useState<InAppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refreshUnread = useCallback(async (recipient: string) => {
    const { count } = await supabase
      .from("app_notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", recipient)
      .is("dismissed_at", null)
      .is("read_at", null);
    if (mounted.current) setUnreadCount(count ?? 0);
  }, []);

  const loadFirstPage = useCallback(async () => {
    const { data } = await supabase
      .from("app_notifications")
      .select(SELECT)
      .is("dismissed_at", null)
      .order("created_at", { ascending: false })
      .limit(NOTIFICATION_PAGE_SIZE + 1);
    if (!mounted.current) return;
    const rows = (data ?? []) as unknown as NotificationRow[];
    setHasMore(rows.length > NOTIFICATION_PAGE_SIZE);
    setItems(rows.slice(0, NOTIFICATION_PAGE_SIZE).map(toNotification));
    setLoading(false);
  }, []);

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.auth.getUser();
      const id = data.user?.id ?? null;
      if (!mounted.current) return;
      setUserId(id);
      if (!id) {
        setLoading(false);
        return;
      }
      await loadFirstPage();
      await refreshUnread(id);

      if (cancelled) return;
      channel = supabase.channel(`app-notifications:${id}`);
      channel
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "app_notifications",
            filter: `recipient_id=eq.${id}`,
          },
          (payload) => {
            if (!mounted.current) return;
            const row = payload.new as unknown as NotificationRow | null;
            if (payload.eventType === "UPDATE" && row?.dismissed_at) {
              setItems((prev) => prev.filter((item) => item.id !== row.id));
            } else if (payload.eventType === "INSERT" && row) {
              setItems((prev) => [toNotification(row), ...prev].slice(0, 200));
            } else if (payload.eventType === "UPDATE" && row) {
              setItems((prev) =>
                prev.map((item) => (item.id === row.id ? toNotification(row) : item)),
              );
            }
            void refreshUnread(id);
          },
        )
        .subscribe();
    })();

    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [loadFirstPage, refreshUnread]);

  const loadMore = useCallback(async () => {
    const oldest = items[items.length - 1];
    if (!oldest || loadingMore) return;
    setLoadingMore(true);
    const { data } = await supabase
      .from("app_notifications")
      .select(SELECT)
      .is("dismissed_at", null)
      .lt("created_at", oldest.createdAt)
      .order("created_at", { ascending: false })
      .limit(NOTIFICATION_PAGE_SIZE + 1);
    if (!mounted.current) return;
    const rows = (data ?? []) as unknown as NotificationRow[];
    setHasMore(rows.length > NOTIFICATION_PAGE_SIZE);
    setItems((prev) => [...prev, ...rows.slice(0, NOTIFICATION_PAGE_SIZE).map(toNotification)]);
    setLoadingMore(false);
  }, [items, loadingMore]);

  const markRead = useCallback(
    async (id: string) => {
      const now = new Date().toISOString();
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, readAt: item.readAt ?? now } : item)),
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      await supabase
        .from("app_notifications")
        .update({ read_at: now })
        .eq("id", id)
        .is("read_at", null);
      if (userId) void refreshUnread(userId);
    },
    [refreshUnread, userId],
  );

  const markAllRead = useCallback(async () => {
    if (!userId) return;
    const now = new Date().toISOString();
    setItems((prev) => prev.map((item) => ({ ...item, readAt: item.readAt ?? now })));
    setUnreadCount(0);
    await supabase
      .from("app_notifications")
      .update({ read_at: now })
      .eq("recipient_id", userId)
      .is("read_at", null);
    void refreshUnread(userId);
  }, [refreshUnread, userId]);

  const clear = useCallback(
    async (id: string) => {
      const now = new Date().toISOString();
      const target = items.find((item) => item.id === id);
      setItems((prev) => prev.filter((item) => item.id !== id));
      if (target && !target.readAt) setUnreadCount((prev) => Math.max(0, prev - 1));
      await supabase
        .from("app_notifications")
        .update({ dismissed_at: now, read_at: target?.readAt ?? now })
        .eq("id", id);
      if (userId) void refreshUnread(userId);
    },
    [items, refreshUnread, userId],
  );

  const clearAll = useCallback(async () => {
    if (!userId) return;
    const now = new Date().toISOString();
    setItems([]);
    setHasMore(false);
    setUnreadCount(0);
    await supabase
      .from("app_notifications")
      .update({ dismissed_at: now, read_at: now })
      .eq("recipient_id", userId)
      .is("dismissed_at", null);
    void refreshUnread(userId);
  }, [refreshUnread, userId]);

  return useMemo(
    () => ({
      items,
      unreadCount,
      loading,
      loadingMore,
      hasMore,
      loadMore,
      markRead,
      markAllRead,
      clear,
      clearAll,
    }),
    [
      items,
      unreadCount,
      loading,
      loadingMore,
      hasMore,
      loadMore,
      markRead,
      markAllRead,
      clear,
      clearAll,
    ],
  );
}

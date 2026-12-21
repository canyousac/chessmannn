// Phase 5.5 — notification bell + inbox drawer.
//
// Presentation only: all state lives in useInAppNotifications, all content was
// resolved when the event was published. Priority is shown, unread rows are
// marked, and every row deep-links into the surface that resolves it.

import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Bell } from "lucide-react";
import { useState } from "react";

import { NotificationsMenu } from "@/components/notifications/NotificationsMenu";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useInAppNotifications, type InAppNotification } from "@/hooks/useInAppNotifications";
import { resolveRegistrationReviewTarget } from "@/services/registration/registrationWorkspace.functions";

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const resolveReview = useServerFn(resolveRegistrationReviewTarget);
  const {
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
  } = useInAppNotifications();

  const openNotification = (notification: InAppNotification) => {
    if (!notification.readAt) void markRead(notification.id);
    setOpen(false);
    void (async () => {
      // A notification about a registration opens that exact registration's
      // review page, resolved by its stored id — never by name or recency.
      if (notification.registrationId) {
        try {
          const target = await resolveReview({
            data: { registrationId: notification.registrationId },
          });
          if (target) {
            await navigate({
              to: "/registrations/$formId/review/$registrationId",
              params: { formId: target.form_id, registrationId: target.registration_id },
            });
            return;
          }
        } catch {
          // Fall through to the stored deep link below.
        }
      }
      if (notification.deepLink) await navigate({ href: notification.deepLink });
    })();
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          className="relative min-h-11 min-w-11 rounded-full sm:min-h-10 sm:min-w-10"
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        >
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 type-caption-2 font-semibold leading-none text-primary-foreground">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent
        side="right"
        aria-describedby={undefined}
        className="flex w-full flex-col gap-0 p-0 sm:max-w-[520px] [&>button]:top-6"
      >
        <NotificationsMenu
          items={items}
          unreadCount={unreadCount}
          loading={loading}
          loadingMore={loadingMore}
          hasMore={hasMore}
          onOpen={openNotification}
          onMarkAllRead={() => void markAllRead()}
          onClear={(id) => void clear(id)}
          onClearAll={() => void clearAll()}
          onLoadMore={() => void loadMore()}
        />
      </SheetContent>
    </Sheet>
  );
}

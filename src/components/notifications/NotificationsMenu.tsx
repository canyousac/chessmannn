import {
  Bell,
  CheckCheck,
  CircleAlert,
  CircleCheck,
  CreditCard,
  Info,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { SegmentedTabsList, SegmentedTabsTrigger, Tabs } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { InAppNotification } from "@/hooks/useInAppNotifications";
import type { InAppIcon } from "@/lib/notifications/inApp/presentation";
import { cn } from "@/lib/utils";

const ICONS: Record<InAppIcon, typeof Bell> = {
  registration: UserPlus,
  payment: CreditCard,
  confirmed: CircleCheck,
  rejected: CircleAlert,
  info: Info,
};

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

interface NotificationsMenuProps {
  items: InAppNotification[];
  unreadCount: number;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  onOpen: (notification: InAppNotification) => void;
  onMarkAllRead: () => void;
  onClear: (id: string) => void;
  onClearAll: () => void;
  onLoadMore: () => void;
}

export function NotificationsMenu({
  items,
  unreadCount,
  loading,
  loadingMore,
  hasMore,
  onOpen,
  onMarkAllRead,
  onClear,
  onClearAll,
  onLoadMore,
}: NotificationsMenuProps) {
  const [activeTab, setActiveTab] = useState("all");
  const visibleItems = activeTab === "unread" ? items.filter((item) => !item.readAt) : items;

  return (
    <TooltipProvider delayDuration={250}>
      <SheetHeader className="shrink-0 space-y-0 px-5 pb-5 pt-6 text-left sm:px-7">
        <div className="flex min-h-10 items-center justify-between gap-2 pr-10">
          <SheetTitle id="notifications-title" className="text-base font-semibold tracking-normal">
            Your notifications
          </SheetTitle>
          <div className="flex shrink-0 items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Mark all read"
                  disabled={unreadCount === 0}
                  onClick={onMarkAllRead}
                >
                  <CheckCheck />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Mark all read</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Clear all notifications"
                  disabled={items.length === 0}
                  onClick={onClearAll}
                >
                  <Trash2 />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Clear all notifications</TooltipContent>
            </Tooltip>
          </div>
        </div>
        <Tabs value={activeTab} onValueChange={setActiveTab} className="mt-4">
          <SegmentedTabsList aria-label="Filter notifications" className="max-w-full">
            <SegmentedTabsTrigger value="all" className="gap-2 tracking-normal">
              View all{" "}
              <Badge variant="secondary" className="h-5 min-w-5 justify-center px-1.5 text-xs">
                {items.length}
                {hasMore ? "+" : ""}
              </Badge>
            </SegmentedTabsTrigger>
            <SegmentedTabsTrigger value="unread" className="gap-2 tracking-normal">
              Unread{" "}
              <Badge variant="secondary" className="h-5 min-w-5 justify-center px-1.5 text-xs">
                {unreadCount}
              </Badge>
            </SegmentedTabsTrigger>
          </SegmentedTabsList>
        </Tabs>
      </SheetHeader>

      <ScrollArea className="min-h-0 flex-1" aria-busy={loading || loadingMore}>
        <div className="px-5 pb-6 sm:px-7">
          {loading ? (
            <p role="status" className="py-12 text-center text-sm text-muted-foreground">
              Loading notifications…
            </p>
          ) : visibleItems.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center" role="status">
              <span className="flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Bell className="size-6" />
              </span>
              <p className="text-sm font-medium text-muted-foreground">
                {activeTab === "unread" ? "No unread notifications." : "No notifications yet."}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-dashed divide-border">
              {visibleItems.map((notification) => {
                const Icon = ICONS[notification.icon] ?? Info;
                const unread = !notification.readAt;
                return (
                  <li key={notification.id} className="relative py-5 first:pt-1">
                    <Button
                      variant="ghost"
                      onClick={() => onOpen(notification)}
                      className="h-auto w-full items-start justify-start gap-3 whitespace-normal rounded-lg p-0 pr-7 text-left font-normal tracking-normal hover:bg-transparent hover:text-foreground active:scale-100 sm:h-auto"
                    >
                      <span
                        className={cn(
                          "flex size-11 shrink-0 items-center justify-center rounded-full",
                          notification.priority === "high"
                            ? "bg-destructive/10 text-destructive"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        <Icon className="size-5 sm:size-5" />
                      </span>
                      <span className="min-w-0 flex-1 space-y-2">
                        <span className="flex items-start gap-2">
                          <span className="min-w-0 flex-1 break-words text-sm font-medium leading-5 text-foreground">
                            {notification.title}
                          </span>
                          {unread && (
                            <span
                              className="mt-2 size-1.5 shrink-0 rounded-full bg-primary"
                              aria-label="Unread"
                            />
                          )}
                        </span>
                        <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs font-normal leading-4 text-muted-foreground">
                          <time dateTime={notification.createdAt}>
                            {new Date(notification.createdAt).toLocaleString(undefined, {
                              weekday: "short",
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                          </time>
                          <span>{relativeTime(notification.createdAt)}</span>
                        </span>
                        {notification.body && (
                          <span className="block break-words rounded-lg bg-muted p-2.5 text-sm font-normal leading-5 text-muted-foreground">
                            {notification.body}
                          </span>
                        )}
                        {notification.priority === "high" && (
                          <Badge variant="destructive" className="text-xs">
                            High priority
                          </Badge>
                        )}
                      </span>
                    </Button>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="absolute -right-2 top-3 size-9 text-muted-foreground sm:size-9 first:top-0"
                          aria-label={`Clear notification: ${notification.title}`}
                          onClick={() => onClear(notification.id)}
                        >
                          <X />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Clear notification</TooltipContent>
                    </Tooltip>
                  </li>
                );
              })}
            </ul>
          )}
          {hasMore && (
            <Button
              variant="outline"
              className="mt-4 w-full tracking-normal"
              disabled={loadingMore}
              onClick={onLoadMore}
            >
              {loadingMore ? "Loading…" : "Load older notifications"}
            </Button>
          )}
        </div>
      </ScrollArea>
    </TooltipProvider>
  );
}

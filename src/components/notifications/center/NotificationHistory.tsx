// Phase 5.7 — notification history: filters, paginated table, delivery timeline
// and manual resend. Reads the outbox through notificationCenter server fns.
//
// Presentation was reworked in the Notification Center redesign: the same
// queries, filters, pagination, resend mutation and thread dialog are used —
// only the layout, badges, empty/loading states and mobile cards changed.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toastError } from "@/lib/errors/toast";
import { useServerFn } from "@tanstack/react-start";
import { Inbox, RefreshCw, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { RowActions } from "@/components/common/RowActions";
import {
  FilterPopoverButton,
  FilterResetButton,
  FilterSearchInput,
  FilterToolbar,
} from "@/components/common/filter-toolbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { notificationEventLabel } from "@/lib/notifications/center/templateCatalog";
import { cn } from "@/lib/utils";
import {
  getNotificationThread,
  listNotificationHistory,
  resendNotification,
  type NotificationFeedItem,
} from "@/services/notifications/notificationCenter.functions";

import { NotificationStatusBadge } from "./NotificationStatusBadge";
import { CHANNEL_ICONS, CHANNEL_LABELS, formatDateTime, relativeTime } from "./presentation";

const PAGE_SIZE = 25;

type ChannelFilter = "all" | "in_app" | "whatsapp" | "email";
type StatusFilter = "all" | "sent" | "failed" | "pending" | "skipped";
type ReadFilter = "all" | "read" | "unread";

export function NotificationHistory({
  initialChannel = "all",
  initialStatus = "all",
}: {
  initialChannel?: ChannelFilter;
  initialStatus?: StatusFilter;
} = {}) {
  const qc = useQueryClient();
  const fetchFeed = useServerFn(listNotificationHistory);
  const resend = useServerFn(resendNotification);

  const [channel, setChannel] = useState<ChannelFilter>(initialChannel);
  const [status, setStatus] = useState<StatusFilter>(initialStatus);
  const [read, setRead] = useState<ReadFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<NotificationFeedItem | null>(null);

  const queryKey = ["notification-history", channel, status, read, search, page] as const;
  const { data, isLoading, isFetching } = useQuery({
    queryKey,
    queryFn: () =>
      fetchFeed({
        data: { channel, status, read, search, limit: PAGE_SIZE, offset: page * PAGE_SIZE },
      }),
  });

  // Same feed query, narrowed to failures, purely to surface a recovery banner.
  const { data: failures } = useQuery({
    queryKey: ["notification-history", "failed-count"],
    queryFn: () =>
      fetchFeed({
        data: { channel: "all", status: "failed", read: "all", search: null, limit: 1, offset: 0 },
      }),
  });
  const failedCount = failures?.total ?? 0;

  const resendMut = useMutation({
    mutationFn: (eventId: string) => resend({ data: { eventId } }),
    onSuccess: (result) => {
      toast[result.published ? "success" : "error"](result.message);
      void qc.invalidateQueries({ queryKey: ["notification-history"] });
      void qc.invalidateQueries({ queryKey: ["notification-stats"] });
    },
    onError: (error: Error) => toastError(error),
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const activeFilterCount =
    (channel !== "all" ? 1 : 0) + (status !== "all" ? 1 : 0) + (read !== "all" ? 1 : 0);
  const hasQuery = activeFilterCount > 0 || search !== null;

  const applySearch = () => {
    setPage(0);
    setSearch(searchInput.trim() === "" ? null : searchInput.trim());
  };

  const clearFilters = () => {
    setPage(0);
    setChannel("all");
    setStatus("all");
    setRead("all");
    setSearchInput("");
    setSearch(null);
  };

  const rowActions = (item: NotificationFeedItem) => (
    <RowActions label="More actions">
      <DropdownMenuItem onSelect={() => setSelected(item)}>View details</DropdownMenuItem>
      <DropdownMenuItem
        disabled={
          !item.resendable ||
          resendMut.isPending ||
          (item.channel === "whatsapp" && !item.phone && !item.recipient)
        }
        onSelect={() => resendMut.mutate(item.eventId)}
      >
        Resend
      </DropdownMenuItem>
    </RowActions>
  );

  return (
    <TooltipProvider delayDuration={200}>
      <div className="space-y-4">
        <FilterToolbar label="Notification filters">
          <FilterSearchInput
            id="notification-search"
            value={searchInput}
            onChange={setSearchInput}
            onKeyDown={(event) => {
              if (event.key === "Enter") applySearch();
            }}
            placeholder="Search notifications…"
            label="Search notifications by player, registration number, phone or event"
          />

          <FilterPopoverButton label="Filter notifications" activeCount={activeFilterCount}>
            <div className="space-y-1">
              <Label htmlFor="notification-channel-filter">Channel</Label>
              <Select
                value={channel}
                onValueChange={(value) => {
                  setPage(0);
                  setChannel(value as ChannelFilter);
                }}
              >
                <SelectTrigger id="notification-channel-filter" aria-label="Channel filter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All channels</SelectItem>
                  <SelectItem value="in_app">In-app</SelectItem>
                  <SelectItem value="whatsapp">WhatsApp</SelectItem>
                  <SelectItem value="email">Email</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="notification-status-filter">Status</Label>
              <Select
                value={status}
                onValueChange={(value) => {
                  setPage(0);
                  setStatus(value as StatusFilter);
                }}
              >
                <SelectTrigger id="notification-status-filter" aria-label="Status filter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="sent">Sent</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="skipped">Skipped</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="notification-read-filter">Read state</Label>
              <Select
                value={read}
                onValueChange={(value) => {
                  setPage(0);
                  setRead(value as ReadFilter);
                }}
              >
                <SelectTrigger id="notification-read-filter" aria-label="Read filter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Read + unread</SelectItem>
                  <SelectItem value="read">Read</SelectItem>
                  <SelectItem value="unread">Unread</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <FilterResetButton onClick={clearFilters}>Clear filters</FilterResetButton>
          </FilterPopoverButton>

          <Button
            variant="outline"
            size="icon"
            aria-label="Refresh notifications"
            className="bg-muted/40 size-11 shrink-0 rounded-full border-transparent"
            onClick={() => void qc.invalidateQueries({ queryKey: ["notification-history"] })}
          >
            <RefreshCw className={cn("size-4", isFetching && "animate-spin")} aria-hidden="true" />
          </Button>
        </FilterToolbar>

        {failedCount > 0 && status !== "failed" && (
          <div className="border-destructive/30 bg-destructive/10 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border p-3">
            <div className="flex min-w-0 items-center gap-2">
              <TriangleAlert className="text-destructive size-4 shrink-0" aria-hidden="true" />
              <p className="min-w-0 type-subheadline">
                {failedCount} failed notification{failedCount === 1 ? "" : "s"} need attention.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => {
                setPage(0);
                setStatus("failed");
              }}
            >
              View failures
            </Button>
          </div>
        )}

        {/* Desktop / tablet: full table, horizontally scrollable when tight. */}
        <div className="border-border hidden overflow-x-auto rounded-lg border md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Recipient</TableHead>
                <TableHead>Notification</TableHead>
                <TableHead>Channel</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Sent</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading &&
                Array.from({ length: 6 }).map((_, index) => (
                  <TableRow key={index}>
                    <TableCell>
                      <Skeleton className="h-4 w-28" />
                      <Skeleton className="mt-1.5 h-3 w-16" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-36" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-20" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-5 w-16 rounded-md" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-14" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="ml-auto size-8 rounded-md" />
                    </TableCell>
                  </TableRow>
                ))}

              {!isLoading && items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="p-0">
                    <EmptyState filtered={hasQuery} onClear={clearFilters} />
                  </TableCell>
                </TableRow>
              )}

              {items.map((item) => {
                const ChannelIcon = CHANNEL_ICONS[item.channel] ?? CHANNEL_ICONS["in_app"]!;
                return (
                  <TableRow key={item.deliveryId} className="hover:bg-muted/50">
                    <TableCell>
                      <div className="font-medium">{item.playerName ?? item.recipient}</div>
                      <div className="text-muted-foreground type-caption-1">
                        {item.registrationNumber ?? item.tournamentName ?? item.recipient}
                      </div>
                    </TableCell>
                    <TableCell className="type-subheadline whitespace-nowrap">
                      {notificationEventLabel(item.eventName)}
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5 type-subheadline whitespace-nowrap">
                        <ChannelIcon
                          className="text-muted-foreground size-4 shrink-0"
                          aria-hidden="true"
                        />
                        {CHANNEL_LABELS[item.channel] ?? item.channel}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <NotificationStatusBadge status={item.status} />
                        {item.channel === "in_app" && (item.totalCount ?? 0) > 0 && (
                          <span className="text-muted-foreground type-caption-1">
                            {(item.readCount ?? 0) > 0 ? "read" : "unread"}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground type-subheadline">
                      <SentTime iso={item.createdAt} />
                    </TableCell>
                    <TableCell className="text-right">{rowActions(item)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* Mobile: one compact card per notification. */}
        <div className="space-y-2 md:hidden">
          {isLoading &&
            Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="border-border space-y-2 rounded-lg border p-3">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-5 w-24 rounded-md" />
              </div>
            ))}

          {!isLoading && items.length === 0 && (
            <div className="border-border rounded-lg border">
              <EmptyState filtered={hasQuery} onClear={clearFilters} />
            </div>
          )}

          {items.map((item) => {
            const ChannelIcon = CHANNEL_ICONS[item.channel] ?? CHANNEL_ICONS["in_app"]!;
            return (
              <div key={item.deliveryId} className="border-border rounded-lg border p-3">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{item.playerName ?? item.recipient}</div>
                    <div className="truncate type-subheadline">
                      {notificationEventLabel(item.eventName)}
                    </div>
                  </div>
                  {rowActions(item)}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 type-caption-1">
                  <span className="text-muted-foreground inline-flex items-center gap-1.5">
                    <ChannelIcon className="size-3.5 shrink-0" aria-hidden="true" />
                    {CHANNEL_LABELS[item.channel] ?? item.channel}
                  </span>
                  <NotificationStatusBadge status={item.status} />
                  <span className="text-muted-foreground">
                    <SentTime iso={item.createdAt} />
                  </span>
                </div>
                {(item.registrationNumber ?? item.tournamentName) && (
                  <p className="text-muted-foreground mt-1.5 truncate type-caption-1">
                    {[item.registrationNumber, item.tournamentName].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="text-muted-foreground grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 type-subheadline">
          <span className="min-w-0">
            {total} notification{total === 1 ? "" : "s"} · page {page + 1} of {pageCount}
          </span>
          <div className="shrink-0 space-x-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 0}
              onClick={() => setPage((value) => Math.max(0, value - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page + 1 >= pageCount}
              onClick={() => setPage((value) => value + 1)}
            >
              Next
            </Button>
          </div>
        </div>

        <DeliveryTimelineDialog item={selected} onClose={() => setSelected(null)} />
      </div>
    </TooltipProvider>
  );
}

/** Relative time with the exact timestamp behind a tooltip. */
function SentTime({ iso }: { iso: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="rounded whitespace-nowrap focus-visible:ring-2">
          {relativeTime(iso)}
        </span>
      </TooltipTrigger>
      <TooltipContent>{formatDateTime(iso)}</TooltipContent>
    </Tooltip>
  );
}

function EmptyState({ filtered, onClear }: { filtered: boolean; onClear: () => void }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <span className="bg-muted grid size-10 place-items-center rounded-full">
        <Inbox className="text-muted-foreground size-5" aria-hidden="true" />
      </span>
      <p className="font-medium">
        {filtered ? "No notifications match your filters" : "No notifications yet"}
      </p>
      <p className="text-muted-foreground max-w-sm type-subheadline">
        {filtered
          ? "Try a different search term, channel or status."
          : "Notifications sent by ChessManager will appear here."}
      </p>
      {filtered && (
        <Button variant="outline" size="sm" className="mt-1" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}

function DeliveryTimelineDialog({
  item,
  onClose,
}: {
  item: NotificationFeedItem | null;
  onClose: () => void;
}) {
  const fetchThread = useServerFn(getNotificationThread);
  const threadQuery = useQuery({
    queryKey: [
      "notification-thread",
      item?.rootEventId ?? null,
      item?.recipient ?? null,
      item?.channel ?? null,
    ],
    enabled: item !== null,
    queryFn: () =>
      fetchThread({
        data: {
          rootEventId: item!.rootEventId,
          recipient: item!.recipient,
          channel: item!.channel,
        },
      }),
  });
  const attempts = threadQuery.data ?? [];

  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        {item && (
          <>
            <DialogHeader>
              <DialogTitle>{notificationEventLabel(item.eventName)}</DialogTitle>
              <DialogDescription>
                {item.playerName ?? item.recipient} · {CHANNEL_LABELS[item.channel] ?? item.channel}
              </DialogDescription>
            </DialogHeader>

            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 type-subheadline">
              <DetailRow label="Recipient" value={item.recipient} />
              {item.registrationNumber && (
                <DetailRow label="Registration" value={item.registrationNumber} />
              )}
              {item.tournamentName && <DetailRow label="Event" value={item.tournamentName} />}
              <DetailRow label="Channel" value={CHANNEL_LABELS[item.channel] ?? item.channel} />
              <DetailRow label="Created" value={formatDateTime(item.createdAt)} />
              {item.errorMessage && <DetailRow label="Failure" value={item.errorMessage} error />}
            </dl>

            <div className="flex items-center gap-2">
              <NotificationStatusBadge status={item.status} />
              <Badge variant="outline">{item.priority}</Badge>
            </div>

            <ol className="border-border space-y-3 border-l pl-4">
              <TimelineStep
                label="Triggered"
                value={formatDateTime(item.occurredAt ?? item.firstCreatedAt ?? item.createdAt)}
              />
              <TimelineStep
                label="Queued"
                value={formatDateTime(item.firstCreatedAt ?? item.createdAt)}
              />
            </ol>

            <div className="space-y-2">
              <div className="text-muted-foreground type-caption-1 tracking-wide uppercase">
                Attempts ({Math.max(attempts.length, item.attemptTotal, 1)})
              </div>

              {threadQuery.isLoading && <Skeleton className="h-20 w-full" />}
              {threadQuery.isError && (
                <p className="text-destructive type-subheadline">
                  Could not load the attempt history.
                </p>
              )}

              <ol className="space-y-2">
                {attempts.map((attempt) => (
                  <li
                    key={attempt.deliveryId}
                    className={cn(
                      "rounded-md border p-3",
                      attempt.isLatest ? "border-primary/60 bg-muted/40" : "opacity-70",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="type-subheadline font-medium">
                          Attempt {attempt.attemptNumber}
                        </span>
                        <NotificationStatusBadge status={attempt.status} />
                        {attempt.isResend && <Badge variant="outline">manual resend</Badge>}
                      </div>
                      <Badge variant={attempt.isLatest ? "default" : "secondary"}>
                        {attempt.isLatest ? "Active" : "Superseded"}
                      </Badge>
                    </div>
                    <div
                      className="text-muted-foreground mt-1 type-caption-1"
                      title={formatDateTime(attempt.createdAt)}
                    >
                      {formatDateTime(attempt.lastAttemptAt ?? attempt.createdAt)}
                      {attempt.attemptCount > 1 && ` · ${attempt.attemptCount} tries`}
                    </div>
                    {attempt.errorMessage && (
                      <div className="text-destructive mt-1 type-caption-1">
                        {attempt.errorMessage}
                      </div>
                    )}
                    {attempt.providerMessageId && (
                      <div className="text-muted-foreground mt-1 type-caption-1 break-all">
                        {attempt.providerMessageId}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </div>

            <ol className="border-border space-y-3 border-l pl-4">
              <TimelineStep
                label="Current result"
                value={item.status === "sent" ? "Delivered by provider" : item.status}
              />
              {item.channel === "in_app" && (
                <TimelineStep
                  label="Read"
                  value={
                    (item.readCount ?? 0) > 0
                      ? `${item.readCount} of ${item.totalCount} recipients`
                      : "Not read yet"
                  }
                />
              )}
            </ol>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DetailRow({
  label,
  value,
  error = false,
}: {
  label: string;
  value: string;
  error?: boolean;
}) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("min-w-0 break-words", error && "text-destructive")}>{value}</dd>
    </>
  );
}

function TimelineStep({
  label,
  value,
  error = false,
}: {
  label: string;
  value: string;
  error?: boolean;
}) {
  return (
    <li className="relative">
      <span className="bg-border absolute top-1.5 -left-[21px] size-2 rounded-full" />
      <div className="text-muted-foreground type-caption-1 tracking-wide uppercase">{label}</div>
      <div className={cn("type-subheadline", error && "text-destructive")}>{value}</div>
    </li>
  );
}

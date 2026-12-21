// Participant list for an event that has NO tournaments.
//
// When an event collects registrations without any tournament (details-only
// event form), the organizer still needs to see who registered. This panel is
// a read-only list of those real event-level registrations — it creates no
// tournament, derives nothing, and never touches the tournament player
// workflow. Responsive representation follows the same model as the Players
// roster: cards below 640px, a table above.

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { PanelEmpty, PanelError, PanelTableSkeleton } from "@/components/common/PanelStates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FilterSearchInput } from "@/components/common/filter-toolbar";
import { Plus } from "lucide-react";
import { EventPlayersEmpty } from "@/components/events/EventPlayersEmpty";
import { AddPlayerMenu } from "@/components/tournaments/AddPlayerMenu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  listEventParticipants,
  type EventParticipant,
} from "@/services/registration/eventParticipants.functions";

function statusLabel(status: string): string {
  return status.replace(/_/g, " ");
}

function paymentLabel(status: string | null): string {
  return status ? `Payment ${status.replace(/_/g, " ")}` : "No payment";
}

function contactLine(p: EventParticipant): string {
  return [p.email, p.phone].filter(Boolean).join(" · ") || "—";
}

export function EventParticipantsPanel({
  eventId,
  onCreateSection,
  onAddAction,
}: {
  eventId: string;
  onCreateSection?: () => void;
  /** When set, each menu entry proceeds directly instead of asking to create a tournament. */
  onAddAction?: (kind: "player" | "club" | "import" | "existing") => void;
}) {
  const listFn = useServerFn(listEventParticipants);
  const [query, setQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);

  const participantsQuery = useQuery({
    queryKey: ["event-participants", eventId],
    queryFn: () => listFn({ data: { event_id: eventId } }),
  });

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase();
    const all = participantsQuery.data ?? [];
    if (term === "") return all;
    return all.filter(
      (p) =>
        p.full_name.toLowerCase().includes(term) ||
        (p.email ?? "").toLowerCase().includes(term) ||
        (p.phone ?? "").toLowerCase().includes(term),
    );
  }, [participantsQuery.data, query]);

  // Same split button as events with tournaments; every entry first leads to
  // creating a tournament, since players are always tournament-scoped.
  const openAdd = () => setAddOpen(true);
  const addPlayerMenu = onAddAction ? (
    <AddPlayerMenu
      onAddPlayer={() => onAddAction("player")}
      onAddFromClub={() => onAddAction("club")}
      onImportPlayers={() => onAddAction("import")}
      onAddExisting={() => onAddAction("existing")}
    />
  ) : onCreateSection ? (
    <AddPlayerMenu
      onAddPlayer={openAdd}
      onAddFromClub={openAdd}
      onImportPlayers={openAdd}
      onAddExisting={openAdd}
    />
  ) : null;

  const badges = (p: EventParticipant) => (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant="outline" className="capitalize">
        {statusLabel(p.status)}
      </Badge>
      <Badge variant={p.payment_status === "approved" ? "default" : "secondary"}>
        {paymentLabel(p.payment_status)}
      </Badge>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-2xl font-medium tracking-normal">Players</h2>
          <p className="text-text-secondary mt-1 type-footnote">
            Participants registered for this event.
          </p>
        </div>
        <FilterSearchInput
          id="event-participants-search"
          value={query}
          onChange={setQuery}
          placeholder="Search participants"
          className="w-full sm:w-64 sm:flex-none"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          size="sm"
          variant="secondary"
          aria-pressed="true"
          className="min-h-11 rounded-full bg-foreground px-5 text-background type-footnote"
          onClick={() => setQuery("")}
        >
          All players
        </Button>
        {addPlayerMenu}
      </div>

      {participantsQuery.isLoading ? (
        <PanelTableSkeleton rows={5} columns={4} label="Loading participants" />
      ) : participantsQuery.error ? (
        <PanelError
          message="Couldn't load participants. Please try again."
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={participantsQuery.isFetching}
              onClick={() => void participantsQuery.refetch()}
            >
              Retry
            </Button>
          }
        />
      ) : rows.length === 0 ? (
        query.trim() !== "" ? (
          <PanelEmpty
            title="No participants match your search"
            description="Adjust the search text to see the full list."
            action={
              <Button variant="outline" size="sm" onClick={() => setQuery("")}>
                Clear search
              </Button>
            }
          />
        ) : (
          <EventPlayersEmpty
            action={addPlayerMenu ?? undefined}
            onAddPlayer={onCreateSection ? () => setAddOpen(true) : undefined}
          />
        )
      ) : (
        <>
          {/* Tablet / desktop table. */}
          <div className="border-border bg-card hidden overflow-hidden rounded-[24px] border sm:block [&_thead_tr]:h-[76px] [&_tbody_tr]:h-[76px]">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead scope="col" className="h-11">
                    Name
                  </TableHead>
                  <TableHead scope="col" className="h-11">
                    Contact
                  </TableHead>
                  <TableHead scope="col" className="hidden h-11 w-36 lg:table-cell">
                    Registration ID
                  </TableHead>
                  <TableHead scope="col" className="h-11 w-32">
                    Submitted
                  </TableHead>
                  <TableHead scope="col" className="h-11 w-56">
                    Status
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="py-3">
                      <div className="min-w-0">
                        <span className="block truncate font-medium" title={p.full_name}>
                          {p.full_name}
                        </span>
                        {p.federation || (p.rating ?? 0) > 0 ? (
                          <span className="text-muted-foreground block truncate type-caption-1">
                            {[p.federation, (p.rating ?? 0) > 0 ? `Rating ${p.rating}` : null]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground max-w-[1px] truncate type-subheadline">
                      {contactLine(p)}
                    </TableCell>
                    <TableCell className="text-muted-foreground hidden font-mono type-caption-1 tabular-nums lg:table-cell">
                      {p.registration_number ?? "—"}
                    </TableCell>
                    <TableCell className="text-muted-foreground type-subheadline">
                      {new Date(p.submitted_at).toLocaleDateString()}
                    </TableCell>
                    <TableCell>{badges(p)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile cards carrying the same information. */}
          <ul className="space-y-2 sm:hidden">
            {rows.map((p) => (
              <li
                key={p.id}
                className="border-border bg-card space-y-1.5 rounded-[20px] border p-4"
              >
                <p className="truncate font-medium" title={p.full_name}>
                  {p.full_name}
                </p>
                <p className="text-muted-foreground truncate type-caption-1">{contactLine(p)}</p>
                <p className="text-muted-foreground type-caption-1">
                  {p.registration_number ? (
                    <span className="font-mono tabular-nums">{p.registration_number}</span>
                  ) : (
                    "Registration number on approval"
                  )}
                  {" · "}
                  {new Date(p.submitted_at).toLocaleDateString()}
                </p>
                {badges(p)}
              </li>
            ))}
          </ul>
        </>
      )}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add your first player</DialogTitle>
            <DialogDescription>
              This event has no tournaments yet. Create a tournament first to add players to its
              field. Event registrations remain available separately.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setAddOpen(false);
                onCreateSection?.();
              }}
            >
              <Plus className="mr-2 size-4" aria-hidden="true" />
              Create tournament
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

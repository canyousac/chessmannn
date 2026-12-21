/**
 * Attach a standalone tournament to an event. Attaching only writes
 * `tournaments.event_id` — no data is copied, moved, or recreated, and
 * detaching later restores the tournament unchanged.
 *
 * The organizer can either pick an existing event or create a new one on the
 * spot; creating only needs a name (everything else stays editable on the
 * event page) and the fresh event is attached immediately.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createEvent, listEvents } from "@/services/events/events.functions";
import { toast } from "sonner";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  submitting?: boolean;
  onConfirm: (eventId: string) => void;
}

export function AttachToEventDialog({ open, onOpenChange, submitting, onConfirm }: Props) {
  const eventsFn = useServerFn(listEvents);
  const createFn = useServerFn(createEvent);
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [eventId, setEventId] = useState("");
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const eventsQuery = useQuery({
    queryKey: ["events", "attach-picker"],
    queryFn: () => eventsFn({ data: undefined }),
    enabled: open,
  });
  const events = eventsQuery.data ?? [];

  const busy = submitting || creating;

  const handleConfirm = async () => {
    if (mode === "existing") {
      if (eventId) onConfirm(eventId);
      return;
    }
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    try {
      const created = await createFn({ data: { name, status: "draft" } });
      onConfirm(created.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't create the event.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Attach to event</DialogTitle>
          <DialogDescription>
            Grouping only. The tournament keeps its players, rounds, and settings.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          <Button
            type="button"
            variant={mode === "existing" ? "default" : "outline"}
            className="flex-1"
            onClick={() => setMode("existing")}
          >
            Existing event
          </Button>
          <Button
            type="button"
            variant={mode === "new" ? "default" : "outline"}
            className="flex-1"
            onClick={() => setMode("new")}
          >
            New event
          </Button>
        </div>

        {mode === "existing" ? (
          events.length === 0 ? (
            <p className="type-subheadline text-muted-foreground">
              {eventsQuery.isLoading ? "Loading events…" : "No events yet. Create one first."}
            </p>
          ) : (
            <Select value={eventId} onValueChange={setEventId}>
              <SelectTrigger>
                <SelectValue placeholder="Choose event" />
              </SelectTrigger>
              <SelectContent>
                {events.map((ev) => (
                  <SelectItem key={ev.id} value={ev.id}>
                    {ev.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )
        ) : (
          <div className="space-y-2">
            <Label htmlFor="attach-new-event-name">Event name</Label>
            <Input
              id="attach-new-event-name"
              placeholder="e.g. Hyderabad Chess Festival 2026"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
            />
            <p className="type-footnote text-muted-foreground">
              Created as a draft — you can add dates, venue and more on the event page.
            </p>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={(mode === "existing" ? !eventId : !newName.trim()) || busy}
            onClick={handleConfirm}
          >
            {creating ? "Creating…" : mode === "new" ? "Create & attach" : "Attach"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

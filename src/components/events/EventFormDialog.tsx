/**
 * Minimal "New event" modal: an event is only a container for tournaments, so
 * creation asks for the name (required) and an optional date range. Everything
 * else (slug, venue, contact, branding, ...) stays editable on the existing
 * event detail/settings page and is preserved here when editing.
 */
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DateRangeField } from "@/components/ui/date-range-field";
import { minSelectableDate } from "@/lib/dates/date-range";
import type { EventInput } from "@/services/events/events.schema";
import type { EventRecord } from "@/services/events/events.types";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: EventRecord | null;
  onSubmit: (values: EventInput) => void;
  submitting?: boolean;
}

export function EventFormDialog({ open, onOpenChange, initial, onSubmit, submitting }: Props) {
  const [values, setValues] = useState<EventInput>(() => defaults(initial));

  useEffect(() => {
    if (open) setValues(defaults(initial));
  }, [open, initial]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="tournament-create-dialog event-create-dialog"
        overlayClassName="creation-dialog-overlay"
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          if (window.matchMedia("(max-width: 767px)").matches) event.preventDefault();
        }}
      >
        <DialogHeader className="tournament-create-header">
          <DialogTitle className="tournament-create-title">
            {initial ? "Edit event" : "New event"}
          </DialogTitle>
          <DialogDescription className="tournament-create-description">
            Fields marked with an asterisk are required.
          </DialogDescription>
        </DialogHeader>
        <DialogClose asChild>
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="tournament-create-close"
            aria-label="Close"
          >
            <X />
          </Button>
        </DialogClose>
        <form
          className="tournament-create-form flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            // The slug is derived server-side from the name (uniqueness and
            // archived-record rules included): never send an empty placeholder.
            const { slug, ...rest } = values;
            onSubmit({
              ...rest,
              ...(slug && slug.trim() ? { slug: slug.trim() } : {}),
            });
          }}
        >
          <DialogBody className="tournament-create-body">
            <div className="tournament-create-fields">
              <div className="tournament-create-field">
                <Label htmlFor="ename">
                  Event name <span>*</span>
                </Label>
                <Input
                  id="ename"
                  required
                  autoComplete="off"
                  placeholder="e.g. Hyderabad Chess Festival 2026"
                  value={values.name}
                  onChange={(e) => setValues((s) => ({ ...s, name: e.target.value }))}
                />
              </div>
              <div className="tournament-create-field">
                <Label htmlFor="event-dates">Event dates</Label>
                <DateRangeField
                  id="event-dates"
                  start={values.start_date ?? null}
                  end={values.end_date ?? null}
                  minDate={minSelectableDate(values.start_date ?? null)}
                  placeholder="Select start and end date"
                  onChange={({ start, end }) => {
                    setValues((s) => ({ ...s, start_date: start, end_date: end }));
                  }}
                />
              </div>
            </div>
          </DialogBody>
          <DialogFooter className="tournament-create-footer">
            <div className="tournament-create-actions">
              <Button
                type="button"
                variant="secondary"
                className="tournament-create-cancel"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="tournament-create-submit"
                disabled={submitting}
                loading={submitting}
              >
                {initial ? "Save" : "Create"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function defaults(initial?: EventRecord | null): EventInput {
  return {
    name: initial?.name ?? "",
    slug: initial?.slug ?? "",
    description: initial?.description ?? null,
    venue: initial?.venue ?? null,
    venue_address: initial?.venue_address ?? null,
    venue_maps_url: initial?.venue_maps_url ?? null,
    city: initial?.city ?? null,
    country: initial?.country ?? null,
    start_date: initial?.start_date ?? null,
    end_date: initial?.end_date ?? null,
    website: initial?.website ?? null,
    contact_email: initial?.contact_email ?? null,
    status: initial?.status ?? "draft",
  };
}

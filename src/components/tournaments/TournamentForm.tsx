/**
 * Create-tournament dialog.
 *
 * Editing an existing tournament is a full page (`/tournaments/$slug/settings`),
 * not a modal. Both shells render the same `TournamentFormFields`, so there is
 * exactly one implementation of the settings fields, validation and Player
 * Display configuration.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import {
  TournamentFormFields,
  tournamentFormDefaults,
} from "@/components/tournaments/TournamentFormFields";
import type { TournamentInput } from "@/services/tournament/tournaments.schema";
import type { Tournament } from "@/services/tournament/tournaments.functions";
import type { TournamentRegistrationState } from "@/hooks/useTournamentRegistration";

interface Props {
  open: boolean;
  /** Preselected event when the form is opened from an event detail page. */
  lockedEventId?: string | null;
  onOpenChange: (open: boolean) => void;
  initial?: Tournament | null;
  onSubmit: (values: TournamentInput) => Promise<void> | void;
  submitting?: boolean;
  /** Registration configuration for an existing tournament (Phase 2.6). */
  registration?: TournamentRegistrationState;
  /** Called when the organizer jumps to the registration form builder. */
  onOpenRegistrationBuilder?: () => void;
  /**
   * Optional extra content rendered under the standard fields (e.g. the club
   * player selection when creating a tournament from a club). Existing entry
   * points that omit it behave exactly as before.
   */
  extraSection?: React.ReactNode;
  /** Overrides the submit button label (e.g. "Create & add players"). */
  submitLabel?: string;
}

export function TournamentForm({
  open,
  onOpenChange,
  initial,
  onSubmit,
  submitting,
  lockedEventId,
  registration,
  onOpenRegistrationBuilder,
  extraSection,
  submitLabel,
}: Props) {
  const [values, setValues] = useState<TournamentInput>(() =>
    tournamentFormDefaults(initial, lockedEventId),
  );

  useEffect(() => {
    if (open) setValues(tournamentFormDefaults(initial, lockedEventId));
  }, [open, initial, lockedEventId]);

  const set = <K extends keyof TournamentInput>(k: K, v: TournamentInput[K]) =>
    setValues((s) => ({ ...s, [k]: v }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="tournament-create-dialog"
        overlayClassName="creation-dialog-overlay"
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          // Avoid opening the keyboard while the mobile sheet is appearing.
          if (window.matchMedia("(max-width: 767px)").matches) event.preventDefault();
        }}
      >
        <DialogHeader className="tournament-create-header">
          <DialogTitle className="tournament-create-title">
            {initial ? "Edit tournament" : "New tournament"}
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
            if (!values.name.trim()) {
              toast.error("Tournament name is required");
              return;
            }
            if (!values.start_date || !values.end_date) {
              toast.error("Start and end dates are required");
              return;
            }
            if (values.end_date < values.start_date) {
              toast.error("End date must be on or after the start date");
              return;
            }
            // The simplified create form does not collect slug or registration
            // code: drop the empty placeholders so the service derives both
            // (slugify + deriveRegistrationCode, with its uniqueness checks).
            const { slug, registration_code, ...rest } = values;
            void onSubmit({
              ...rest,
              ...(slug && slug.trim() ? { slug: slug.trim() } : {}),
              ...(registration_code && registration_code.trim()
                ? { registration_code: registration_code.trim() }
                : {}),
            });
          }}
        >
          <DialogBody className="tournament-create-body">
            <TournamentFormFields
              values={values}
              set={set}
              initial={initial}
              lockedEventId={lockedEventId}
              registration={registration}
              onOpenRegistrationBuilder={onOpenRegistrationBuilder}
              active={open}
              mode="create"
            />
            {extraSection}
          </DialogBody>
          <DialogFooter className="tournament-create-footer">
            <div className="tournament-create-summary" aria-live="polite">
              <span>
                {values.num_rounds} {values.num_rounds === 1 ? "round" : "rounds"}
              </span>
              <span>
                {
                  { dutch_swiss: "Dutch Swiss", round_robin: "Round Robin", manual: "Manual" }[
                    values.pairing_system
                  ]
                }
              </span>
              <span>{values.mode === "online" ? "Online" : "Offline"}</span>
            </div>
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
                {submitLabel ?? (initial ? "Save changes" : "Create")}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

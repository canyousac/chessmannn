// Registration form workspace — Form details tab.
//
// Money and the rules around a place: the existing per-tournament payment
// settings panel (the only writer of tournament_payment_settings) plus the
// registration rules (capacity, waitlist, approval, duplicates, confirmation)
// held in the shared editor state. Event forms own a single registration fee.

import { createFileRoute, Link } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { ArrowUpRight, ListChecks, Trash2 } from "lucide-react";
import { RegistrationSettingsPanel } from "@/components/registration/builder/RegistrationSettingsPanel";
import { EventFormPaymentSettingsPanel } from "@/components/payment/settings/EventFormPaymentSettingsPanel";
import { EventTournamentFeesPanel } from "@/components/payment/settings/EventTournamentFeesPanel";
import { TournamentPaymentSettingsPanel } from "@/components/payment/settings/TournamentPaymentSettingsPanel";
import { useFormEditorContext } from "@/components/registration/workspace/FormEditorContext";
import { useWorkspaceForm } from "@/components/registration/workspace/useWorkspaceForm";

export const Route = createFileRoute("/_authenticated/registrations/$formId/fee")({
  head: () => ({
    meta: [
      { title: "Registration Form Details — ChessManager" },
      {
        name: "description",
        content: "Manage event and tournament entry fees and registration rules.",
      },
      { property: "og:title", content: "Registration Form Details — ChessManager" },
      { property: "og:description", content: "Manage event entry fees and registration rules." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RegistrationFormFee,
});

function RegistrationFormFee() {
  const { formId } = Route.useParams();
  const { form } = useWorkspaceForm(formId);
  const editor = useFormEditorContext();
  // The fee panel owns its mutation and reports a save handle to the shared
  // editor context; the workspace save bar persists it with registration rules.
  const setFeeSave = editor.setFeeSave;

  if (!form) return null;
  const isEvent = form.target_type === "event";
  const registrationStatus =
    form.display_status === "published"
      ? "Registration open"
      : form.display_status === "closed"
        ? "Registration closed"
        : "Draft";

  return (
    <div className="entry-fee-rules">
      <div className="ef-overview-grid">
        <div className="ef-fee-stack">
          {isEvent ? (
            <>
              <EventFormPaymentSettingsPanel
                formId={form.id}
                eventId={form.target_id}
                onSaveHandleChange={setFeeSave}
              />
              <EventTournamentFeesPanel eventId={form.target_id} />
            </>
          ) : (
            <TournamentPaymentSettingsPanel
              tournamentId={form.target_id}
              onSaveHandleChange={setFeeSave}
            />
          )}
        </div>
        <aside className="ef-registration-summary" aria-label="Registration summary">
          <div className="ef-summary-status">
            <span className="ef-status" data-status={form.display_status}>
              {registrationStatus}
            </span>
            <span>Current status</span>
          </div>
          <div>
            <p className="ef-summary-count">{form.registrations.toLocaleString()}</p>
            <p className="ef-summary-caption">registrations so far</p>
          </div>
          <Link to="/registrations/$formId/entries" params={{ formId }} className="ef-summary-link">
            View entries <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </aside>
      </div>

      <section className="ef-card ef-rules-card" aria-labelledby="registration-rules-title">
        <div className="ef-card-header">
          <span className="ef-icon">
            <ListChecks size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 id="registration-rules-title" className="ef-card-title">
              Registration rules
            </h2>
            <p className="ef-card-description">
              Set when players can register, how places are managed, and what happens next.
            </p>
          </div>
        </div>
        <RegistrationSettingsPanel
          settings={editor.settings}
          entryFee={editor.couponEntryFee}
          onChange={editor.patchSettings}
        />
      </section>

      <section className="ef-card ef-delete-card" aria-labelledby="registration-delete-title">
        <div className="ef-delete-copy">
          <h2 id="registration-delete-title" className="ef-card-title">
            Delete registration
          </h2>
          <p className="ef-card-description">
            Permanently remove this registration form. The existing confirmation and safety checks
            still apply.
          </p>
        </div>
        <Button
          type="button"
          variant="destructive"
          disabled={editor.deleteBusy}
          onClick={editor.onDelete}
        >
          <Trash2 className="size-4" aria-hidden="true" />
          Delete registration
        </Button>
      </section>
    </div>
  );
}

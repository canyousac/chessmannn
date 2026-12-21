import { FloatingSaveBar } from "@/components/ui/floating-save-bar";
import { isArchivedRecord } from "@/lib/archive/filter";
import "@/styles/tournament-details.css";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { toastError } from "@/lib/errors/toast";
import { FeaturedEventsSection } from "@/components/events/FeaturedEventsSection";
import { HomepageVisibilitySection } from "@/components/tournaments/HomepageVisibilitySection";
import {
  TournamentFormFields,
  tournamentFormDefaults,
} from "@/components/tournaments/TournamentFormFields";
import { useTournamentRegistration } from "@/hooks/useTournamentRegistration";
import { updateTournament, type Tournament } from "@/services/tournament/tournaments.functions";
import type { TournamentInput } from "@/services/tournament/tournaments.schema";

export interface TournamentDetailsPanelProps {
  tournament: Tournament;
  onCancel: () => void;
  /** Archive / restore this tournament. The parent event is never touched. */
  onArchive: () => void;
  onRestore: () => void;
  /** Opens the screen's delete confirmation; the screen owns the mutation. */
  onDelete: () => void;
  lifecycleBusy: boolean;
}

export function TournamentDetailsPanel({
  tournament,
  onCancel,
  onArchive,
  onRestore,
  onDelete,
  lifecycleBusy,
}: TournamentDetailsPanelProps) {
  const slug = tournament.slug;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const update = useServerFn(updateTournament);

  const registration = useTournamentRegistration(tournament?.id, tournament?.status);

  const [values, setValues] = useState<TournamentInput | null>(null);
  useEffect(() => {
    if (tournament) setValues(tournamentFormDefaults(tournament));
  }, [tournament]);

  const updateMut = useMutation({
    mutationFn: (patch: Partial<TournamentInput>) => update({ data: { id: tournament.id, patch } }),
    onSuccess: (_data, patch) => {
      qc.invalidateQueries({ queryKey: ["tournaments"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Tournament updated");
      // The slug is part of this page's URL: follow it when it changes.
      const nextSlug = patch.slug?.trim();
      if (nextSlug && nextSlug !== slug) {
        void navigate({
          to: "/tournaments/$slug",
          params: { slug: nextSlug },
          search: { tab: "details" },
        });
      } else {
        qc.invalidateQueries({ queryKey: ["tournament", slug] });
      }
    },
    onError: (e) => toastError(e, "We couldn't save your changes. Please try again."),
  });

  const set = <K extends keyof TournamentInput>(k: K, v: TournamentInput[K]) =>
    setValues((s) => (s ? { ...s, [k]: v } : s));

  const dirty =
    values !== null &&
    JSON.stringify(values) !== JSON.stringify(tournamentFormDefaults(tournament));

  const archived = isArchivedRecord(tournament);

  return (
    <div className="tournament-details w-full pb-24">
      {values ? (
        <form
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            updateMut.mutate(values);
          }}
        >
          <div>
            <TournamentFormFields
              layout="cards"
              values={values}
              set={set}
              initial={tournament}
              registration={registration}
              onOpenRegistrationBuilder={() => {
                // No form yet → the real creation wizard with this tournament
                // preselected. A form exists → the exact existing form in the
                // registration workspace, never the legacy tab.
                if (registration.formId) {
                  void navigate({
                    to: "/registrations/$formId/form",
                    params: { formId: registration.formId },
                  });
                } else {
                  void navigate({
                    to: "/registrations/new",
                    search: { tournamentId: tournament.id },
                  });
                }
              }}
            />
          </div>

          <HomepageVisibilitySection tournamentId={tournament.id} />

          {/* Last card of the section: the two irreversible-ish actions, kept
              out of the header so editing and archiving never compete. */}
          {/* Event sections share the parent event's featured events. */}
          {!tournament.event_id && (
            <FeaturedEventsSection
              source={{ kind: "tournament", id: tournament.id }}
              name={tournament.name}
            />
          )}
          <section className="td-card td-danger" aria-labelledby="td-danger-title">
            <div className="td-card-head">
              <h2 id="td-danger-title">
                Archive or
                <br />
                delete
              </h2>
              {archived ? <span className="td-tag-danger">Archived</span> : null}
            </div>
            <p className="td-danger-note">
              Archiving hides the tournament from your active list. Nothing is deleted and it can be
              restored later.
            </p>
            <p className="td-danger-note td-danger-warn">
              Deleting permanently removes the tournament, its registrations, results and all data
              belonging to them.
            </p>
            <div className="td-danger-actions">
              {archived ? (
                <button
                  type="button"
                  className="td-btn td-danger-soft"
                  onClick={onRestore}
                  disabled={lifecycleBusy}
                >
                  <ArchiveRestore className="size-4" aria-hidden />
                  Restore tournament
                </button>
              ) : (
                <button
                  type="button"
                  className="td-btn td-danger-soft"
                  onClick={onArchive}
                  disabled={lifecycleBusy}
                >
                  <Archive className="size-4" aria-hidden />
                  Archive tournament
                </button>
              )}
              <button
                type="button"
                className="td-btn td-danger-bad"
                onClick={onDelete}
                disabled={lifecycleBusy}
              >
                <Trash2 className="size-4" aria-hidden />
                Delete tournament
              </button>
            </div>
          </section>

          {dirty ? (
            <FloatingSaveBar
              discardLabel="Cancel"
              onDiscard={() => {
                setValues(tournamentFormDefaults(tournament));
                onCancel();
              }}
              saving={updateMut.isPending}
            />
          ) : null}
        </form>
      ) : null}
    </div>
  );
}

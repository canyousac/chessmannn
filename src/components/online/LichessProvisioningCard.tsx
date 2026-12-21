// Online Tournaments, Phase 3 — the organizer's Lichess control.
//
// Three states, in order:
//   Authorization required   → [Authorize]
//   ✓ Authorization complete → [Create on Lichess]
//   ✓ Tournament created     → [Open Lichess Tournament]
//
// The browser never sees a token, a raw provider payload or an exception: the
// server returns a small safe view and human-readable error messages only.
// "Authorization complete" is a server-derived fact (a completed OAuth
// callback for a grant ChessManager requested with `tournament:write`), never
// a local flag — Lichess does not report granted scopes back to us.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CenterSection } from "@/components/registration/center/CenterSection";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PROVISIONING_LABELS, PROVISIONING_MESSAGES } from "@/lib/lichess/provisioning";
import { LICHESS_MESSAGES } from "@/lib/lichess/oauth";
import { startLichessConnection } from "@/services/lichess/lichess.functions";
import {
  createLichessTournament,
  getOnlineProvisioning,
  setOnlineTimeControl,
  unlinkLichessTournament,
} from "@/services/online/onlineProvisioning.functions";

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : PROVISIONING_MESSAGES.failed;
}

export function LichessProvisioningCard({
  tournamentId,
  canManage,
}: {
  tournamentId: string;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const load = useServerFn(getOnlineProvisioning);
  const create = useServerFn(createLichessTournament);
  const unlink = useServerFn(unlinkLichessTournament);
  const authorize = useServerFn(startLichessConnection);
  const setTimeControl = useServerFn(setOnlineTimeControl);

  const query = useQuery({
    queryKey: ["online-provisioning", tournamentId],
    queryFn: () => load({ data: { tournamentId } }),
  });

  const createMut = useMutation({
    mutationFn: () => create({ data: { tournamentId, format: "arena" as const } }),
    onSuccess: (result) => {
      toast.success(result.reused ? PROVISIONING_MESSAGES.reused : PROVISIONING_MESSAGES.created);
      void qc.invalidateQueries({ queryKey: ["online-provisioning", tournamentId] });
    },
    onError: (error) => {
      toast.error(messageOf(error));
      // A rejected authorization changes the server-side state, so re-read it:
      // the card falls back to "Authorization required" on its own.
      void qc.invalidateQueries({ queryKey: ["online-provisioning", tournamentId] });
    },
  });

  const timeControlMut = useMutation({
    mutationFn: (preset: string) => setTimeControl({ data: { tournamentId, preset } }),
    onSuccess: (result) => {
      toast.success(`Time control set to ${result.label}.`);
      void qc.invalidateQueries({ queryKey: ["online-provisioning", tournamentId] });
    },
    onError: (error) => toast.error(messageOf(error)),
  });

  const unlinkMut = useMutation({
    mutationFn: () => unlink({ data: { tournamentId } }),
    onSuccess: () => {
      toast.success(PROVISIONING_MESSAGES.unlinked);
      void qc.invalidateQueries({ queryKey: ["online-provisioning", tournamentId] });
    },
    onError: (error) => {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : PROVISIONING_MESSAGES.unlinkFailed,
      );
      void qc.invalidateQueries({ queryKey: ["online-provisioning", tournamentId] });
    },
  });

  const view = query.data;
  // Role separation (Phase 5 fix): the server decides. A participant who can
  // READ this tournament through their access link never sees the organizer's
  // provisioning state, authorization prompt or create/unlink actions.
  if (!view || !view.online || !view.canManage || !canManage) return null;

  const onAuthorize = async () => {
    try {
      const { authorizeUrl } = await authorize({ data: { purpose: "organizer" as const } });
      window.location.assign(authorizeUrl);
    } catch {
      toast.error(LICHESS_MESSAGES.startFailed);
    }
  };

  const linked = view.status === "linked" && Boolean(view.externalTournamentId);

  return (
    <CenterSection title="Lichess">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {linked ? (
            <>
              <span className="flex items-center gap-2">
                <Badge variant="secondary">{PROVISIONING_LABELS.tournamentCreated}</Badge>
              </span>
              <span className="block type-subheadline text-muted-foreground">
                {view.externalTournamentId}
              </span>
            </>
          ) : view.authorizationComplete ? (
            <>
              <span className="flex items-center gap-2">
                <Badge variant="secondary">{PROVISIONING_LABELS.authorizationComplete}</Badge>
              </span>
              <span className="block type-subheadline text-muted-foreground">
                {view.status === "failed"
                  ? "The last attempt did not complete. Nothing was created on Lichess."
                  : "This online tournament has no Lichess tournament yet."}
              </span>
            </>
          ) : (
            <>
              <span className="block font-medium">{PROVISIONING_LABELS.authorizationRequired}</span>
              <span className="block type-subheadline text-muted-foreground">
                Allow ChessManager to create tournaments on your Lichess account.
              </span>
            </>
          )}
          <span className="block type-subheadline text-muted-foreground">
            Time control{" "}
            <span className="font-medium text-foreground">{view.timeControl.label}</span>
          </span>
          {!view.swissAvailable ? (
            <span className="block type-subheadline text-muted-foreground">
              {view.swissBlockedReason}
            </span>
          ) : null}
        </div>

        {view.canEditTimeControl && view.timeControlOptions.length > 0 ? (
          <div className="flex items-center gap-2">
            <label
              className="type-subheadline text-muted-foreground"
              htmlFor="lichess-time-control"
            >
              Time control
            </label>
            <Select
              value={`${view.timeControl.clockTime}+${view.timeControl.clockIncrement}`}
              disabled={timeControlMut.isPending}
              onValueChange={(next) => timeControlMut.mutate(next)}
            >
              <SelectTrigger id="lichess-time-control" className="w-[180px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {view.timeControlOptions.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        {linked ? (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" asChild>
              <a href={view.externalUrl ?? "#"} target="_blank" rel="noreferrer noopener">
                {PROVISIONING_LABELS.open}
              </a>
            </Button>
            {canManage ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button size="sm" variant="ghost" disabled={unlinkMut.isPending}>
                    {unlinkMut.isPending ? "Unlinking…" : PROVISIONING_LABELS.unlink}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{PROVISIONING_LABELS.unlinkTitle}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {PROVISIONING_LABELS.unlinkConfirm}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{PROVISIONING_LABELS.unlinkCancel}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => unlinkMut.mutate()}>
                      {PROVISIONING_LABELS.unlink}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : null}
          </div>
        ) : canManage ? (
          view.authorizationComplete ? (
            <Button size="sm" disabled={createMut.isPending} onClick={() => createMut.mutate()}>
              {createMut.isPending ? "Creating…" : PROVISIONING_LABELS.create}
            </Button>
          ) : (
            <Button size="sm" onClick={() => void onAuthorize()}>
              {PROVISIONING_LABELS.authorize}
            </Button>
          )
        ) : null}
      </div>
    </CenterSection>
  );
}

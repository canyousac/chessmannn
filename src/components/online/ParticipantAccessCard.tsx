// Online Tournaments, Phase 5 — organizer control for participant ACCESS.
//
// This is deliberately NOT the roster. A roster player is an offline record in
// `tournament_players`; a participant here is an authenticated ChessManager
// account (`profiles.id` / `auth.users.id`) that is granted read access to this
// one tournament plus its lobby. The two are never combined.
//
// Every write goes through the server functions, which authorize the caller
// with the existing tournament operation guard and then write with the service
// role — the browser can never create an access row for itself.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { UserPlus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  grantTournamentParticipantAccess,
  listTournamentParticipantAccess,
  revokeTournamentParticipantAccess,
} from "@/services/online/participantAccess.functions";

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function ParticipantAccessCard({
  tournamentId,
  canManage,
}: {
  tournamentId: string;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const list = useServerFn(listTournamentParticipantAccess);
  const grant = useServerFn(grantTournamentParticipantAccess);
  const revoke = useServerFn(revokeTournamentParticipantAccess);
  const [identity, setIdentity] = useState("");

  const queryKey = ["tournament-participant-access", tournamentId];
  const query = useQuery({
    queryKey,
    queryFn: () => list({ data: { tournamentId } }),
    enabled: canManage,
  });

  const refresh = () => void qc.invalidateQueries({ queryKey });

  const grantMut = useMutation({
    mutationFn: (value: string) => grant({ data: { tournamentId, identity: value } }),
    onSuccess: () => {
      toast.success("Participant access granted.");
      setIdentity("");
      refresh();
    },
    onError: (error) => toast.error(messageOf(error, "We couldn't give this player access.")),
  });

  const revokeMut = useMutation({
    mutationFn: (profileId: string) => revoke({ data: { tournamentId, profileId } }),
    onSuccess: () => {
      toast.success("Participant access removed.");
      refresh();
    },
    onError: (error) => toast.error(messageOf(error, "We couldn't remove this player's access.")),
  });

  // Server truth wins: a participant's list read is refused, so the organizer
  // control disappears even if a local role flag says otherwise.
  if (!canManage || query.isError) return null;

  const entries = query.data ?? [];
  const active = entries.filter((entry) => entry.status === "active");

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div className="space-y-1">
          <h2 className="type-headline">Tournament participants</h2>
          <p className="type-footnote text-text-secondary">
            Give a ChessManager account access to this online tournament and its lobby. This is
            separate from the player roster and grants no academy or staff access.
          </p>
        </div>

        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const value = identity.trim();
            if (!value) {
              toast.error("Enter a ChessManager username or email.");
              return;
            }
            grantMut.mutate(value);
          }}
        >
          <Input
            value={identity}
            onChange={(event) => setIdentity(event.target.value)}
            placeholder="ChessManager username or email"
            aria-label="ChessManager username or email"
            className="h-9 max-w-xs flex-1"
          />
          <Button type="submit" size="sm" disabled={grantMut.isPending}>
            <UserPlus className="mr-1.5 size-4" aria-hidden="true" />
            {grantMut.isPending ? "Adding…" : "Add participant"}
          </Button>
        </form>

        {query.isPending ? (
          <Skeleton className="h-10 w-full" />
        ) : active.length === 0 ? (
          <p className="type-footnote text-muted-foreground">
            No participants have been given access yet.
          </p>
        ) : (
          <ul className="divide-hairline divide-y">
            {active.map((entry) => (
              <li
                key={entry.profileId}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <span className="block truncate font-medium">
                    {entry.displayName ?? entry.username ?? "ChessManager player"}
                  </span>
                  {entry.username ? (
                    <span className="type-footnote text-muted-foreground block truncate">
                      @{entry.username}
                    </span>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge variant="secondary">
                    {entry.source === "registration" ? "Registered" : "Invited"}
                  </Badge>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={revokeMut.isPending}
                    onClick={() => revokeMut.mutate(entry.profileId)}
                  >
                    Remove access
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

// Online Tournaments, Phase 4 — the player's eligibility row.
//
// Deliberately tiny and additive: it does not redesign any tournament screen.
// Two lines and at most one button:
//
//   Lichess account          ✓ Connected
//   Tournament eligibility   Ready
//
// The browser never sees a token or a provider payload — only the small safe
// view the server returns, and plain-language wording.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LICHESS_MESSAGES } from "@/lib/lichess/oauth";
import { ENROLLMENT_MESSAGES } from "@/lib/lichess/enrollment";
import { startLichessConnection } from "@/services/lichess/lichess.functions";
import {
  getMyOnlineEligibility,
  requestTeamEligibility,
} from "@/services/lichess/enrollment.functions";

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : ENROLLMENT_MESSAGES.failed;
}

export function OnlineEligibilityCard({ format = "swiss" }: { format?: "arena" | "swiss" }) {
  const qc = useQueryClient();
  const load = useServerFn(getMyOnlineEligibility);
  const enroll = useServerFn(requestTeamEligibility);
  const authorize = useServerFn(startLichessConnection);

  const query = useQuery({
    queryKey: ["online-eligibility", format],
    queryFn: () => load({ data: { format } }),
  });

  const enrollMut = useMutation({
    mutationFn: () => enroll({ data: undefined }),
    onSuccess: (result) => {
      toast.success(result.message);
      void qc.invalidateQueries({ queryKey: ["online-eligibility"] });
    },
    onError: (error) => {
      toast.error(messageOf(error));
      void qc.invalidateQueries({ queryKey: ["online-eligibility"] });
    },
  });

  const view = query.data;
  if (!view) return null;

  const startAuthorization = async (purpose: "identity" | "team") => {
    try {
      const { authorizeUrl } = await authorize({ data: { purpose } });
      window.location.assign(authorizeUrl);
    } catch {
      toast.error(LICHESS_MESSAGES.startFailed);
    }
  };

  const onAction = () => {
    if (view.action === "connect") return void startAuthorization("identity");
    if (view.action === "authorize") return void startAuthorization("team");
    if (view.action === "join") return void enrollMut.mutate();
  };

  return (
    <div className="space-y-1 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="font-medium">Tournament eligibility</span>
        <div className="flex items-center gap-2">
          {view.state === "eligible" ? (
            <Badge variant="secondary">✓ {view.label}</Badge>
          ) : (
            <span className="type-subheadline text-muted-foreground">{view.label}</span>
          )}
          {view.actionLabel ? (
            <Button size="sm" onClick={onAction} disabled={enrollMut.isPending}>
              {view.actionLabel}
            </Button>
          ) : null}
        </div>
      </div>
      <p className="type-subheadline text-muted-foreground">{view.description}</p>
    </div>
  );
}

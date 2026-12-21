// Online Tournaments, Phase 6 — move propagation measurement panel.
//
// Shown only when the game screen is opened with `?diag=1`. It exists to turn
// "the opponent sees my move two or three seconds later" into numbers taken
// from a real game, because the stretch that is still unexplained — Lichess
// emitting an event, the relay forwarding it, the hosting edge delivering it,
// the board repainting — crosses a network that cannot be reproduced locally.
//
// It displays timings only. No identity, no game id, no token, nothing from a
// provider payload ever reaches this component.

import { Card, CardContent } from "@/components/ui/card";
import {
  summarize,
  type LatencySummary,
  type MoveLatencySample,
  type MoveRequestSample,
} from "@/lib/online/board";
import { describeCalibration } from "@/lib/online/clock-sync";
import type { StreamDiagnostics } from "@/hooks/useLiveGameStream";

function Row({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground truncate">
        {label}
        {hint ? <span className="opacity-60"> {hint}</span> : null}
      </span>
      <span className="font-display shrink-0 tabular-nums">{value}</span>
    </div>
  );
}

function show(summary: LatencySummary): string {
  if (summary.n === 0) return "—";
  return `${summary.p50} / ${summary.p95} / ${summary.max} ms`;
}

/** The same p50 / p95 / max shape for a plain count. */
function showCount(summary: LatencySummary): string {
  if (summary.n === 0) return "—";
  return `${summary.p50} / ${summary.p95} / ${summary.max}`;
}

export function LatencyDiagnostics({
  diagnostics,
  requests,
}: {
  diagnostics: StreamDiagnostics;
  requests: readonly MoveRequestSample[];
}) {
  const samples: readonly MoveLatencySample[] = diagnostics.samples;
  const numbers = (values: readonly (number | null)[]) =>
    summarize(values.filter((v): v is number => v !== null));

  const forward = numbers(samples.map((s) => s.relayForwardMs));
  const relay = numbers(samples.map((s) => s.relayToBrowserMs));
  const parse = summarize(samples.map((s) => s.parseMs));
  const commit = summarize(samples.map((s) => s.commitMs));
  const paint = summarize(samples.map((s) => s.paintMs));
  const browser = summarize(samples.map((s) => s.browserMs));

  const submit = summarize(requests.map((r) => r.submitMs));
  const round = summarize(requests.map((r) => r.roundTripMs));
  const servers = requests.map((r) => r.server).filter((s): s is NonNullable<typeof s> => !!s);
  const inbound = numbers(requests.map((r) => (r.server ? r.server.receivedAt - r.sentAt : null)));
  const auth = summarize(servers.map((s) => s.authMs));
  const authorize = summarize(servers.map((s) => s.authorizeMs));
  const setup = summarize(servers.map((s) => s.setupMs));
  const queue = summarize(servers.map((s) => s.queueMs));
  const lichess = summarize(servers.map((s) => s.lichessMs));
  const serverTotal = summarize(servers.map((s) => s.totalMs));
  const last = servers[servers.length - 1];
  const coldStarts = servers.filter((s) => s.coldStart).length;
  const authCached = servers.filter((s) => s.authCached).length;
  const authLocal = servers.filter((s) => s.authLocal).length;
  const authorizeCached = servers.filter((s) => s.authorizeCached).length;
  const coldMisses = servers.filter((s) => s.authorizeMiss === "cold").length;
  const expiredMisses = servers.filter((s) => s.authorizeMiss === "expired").length;
  const roundTrips = summarize(servers.map((s) => s.dbRoundTrips));
  const dbTime = summarize(servers.map((s) => s.dbMs));
  const instances = new Set(servers.map((s) => s.instanceId));

  return (
    <Card className="border-warning/40">
      <CardContent className="type-footnote space-y-3 p-4">
        <p className="text-foreground font-medium">
          Move latency — p50 / p95 / max
          <span className="text-muted-foreground font-normal"> (diagnostics mode)</span>
        </p>

        <div className="space-y-1">
          <p className="text-muted-foreground font-medium">Your move leaving</p>
          <Row label="T0→T1 click to request" value={show(submit)} />
          <Row label="T1→T2 browser to our server" value={show(inbound)} hint="two clocks" />
          <Row label="T2→T2b sign-in check" value={show(auth)} />
          <Row label="T2b→T2d permission check" value={show(authorize)} />
          <Row label="T2d→T3 request prepared" value={show(setup)} />
          <Row label="T3→T3b waiting for slot" value={show(queue)} />
          <Row label="T3b→T4 Lichess answer" value={show(lichess)} />
          <Row label="T2→T4 our server total" value={show(serverTotal)} />
          <Row label="T1→T4 round trip" value={show(round)} hint="one clock" />
        </div>

        <div className="space-y-1">
          <p className="text-muted-foreground font-medium">Opponent move arriving</p>
          <Row label="T5→T6 relay forwarding" value={show(forward)} hint="one clock" />
          <Row
            label="T6→T7 our server to browser"
            value={show(relay)}
            hint={describeCalibration(diagnostics.calibration)}
          />
          <Row label="T7→T8 parse" value={show(parse)} />
          <Row label="T8→T9 state update" value={show(commit)} />
          <Row label="T9→T10 board repaint" value={show(paint)} />
          <Row label="T7→T10 browser total" value={show(browser)} />
        </div>

        <div className="space-y-1">
          <p className="text-muted-foreground font-medium">Runtime</p>
          <Row label="Region" value={last?.region ?? "—"} />
          <Row label="Cold starts" value={`${coldStarts} of ${servers.length}`} />
          <Row label="Sign-in reused" value={`${authCached} of ${servers.length}`} />
          <Row label="Sign-in without a remote call" value={`${authLocal} of ${servers.length}`} />
          <Row label="Permission reused" value={`${authorizeCached} of ${servers.length}`} />
          <Row
            label="Permission re-read"
            value={`${coldMisses} new server / ${expiredMisses} expired`}
          />
          <Row label="Database round trips" value={showCount(roundTrips)} hint="per move" />
          <Row label="Database time" value={show(dbTime)} />
          <Row label="Server instances used" value={`${instances.size} across ${servers.length}`} />
          <Row
            label="This instance"
            value={last ? `${last.instanceId} #${last.instanceRequest}` : "—"}
          />
        </div>

        <div className="space-y-1">
          <p className="text-muted-foreground font-medium">Stream health</p>
          <Row label="Streams opened" value={String(diagnostics.streamsOpened)} />
          <Row label="Reconnects" value={String(diagnostics.reconnects)} />
          <Row label="Last reconnect" value={diagnostics.lastReconnectReason ?? "—"} />
          <Row label="Events measured" value={String(samples.length)} />
        </div>

        <p className="text-muted-foreground">
          The &ldquo;our server to browser&rdquo; row is an estimate: the two clocks are matched by
          timing a few round trips first, so it is only as accurate as the margin shown beside it.
          The row marked &ldquo;two clocks&rdquo; is uncorrected and should be read as a change
          between moves, not an absolute figure. Every other row is measured on one clock and is
          exact.
        </p>
      </CardContent>
    </Card>
  );
}

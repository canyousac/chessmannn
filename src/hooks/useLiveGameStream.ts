// Online Tournaments, Phase 6 — the browser side of the Board API stream.
//
// One authenticated HTTP stream per game against ChessManager's relay, which
// pipes Lichess' official ND-JSON through. There is NO polling and no Realtime
// channel: every position, clock and result update arrives on this stream.
//
// Reconnect: the stream is reopened with a capped backoff, and `gameFull`
// simply replaces the view, so a reconnect restores the current position and
// clocks without replaying or duplicating a move.
//
// Two stabilizations added after real-world play:
//   * a stall watchdog — a half-open connection never errors and never ends,
//     so without it the board silently freezes while still reading "Live";
//   * an immediate first reconnect — the relay closes healthy streams at the
//     end of a bounded lifetime, and waiting a second for that is a visible
//     stall mid-game.
// A finished game never reconnects, and leaving the screen stops everything.

import { useCallback, useEffect, useRef, useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import {
  appendSample,
  applyBoardEvent,
  countMoves,
  isRelayStamp,
  parseNdjson,
  reconnectDelayMs,
  STREAM_DIAG_PARAM,
  STREAM_STALL_TIMEOUT_MS,
  type ConnectionState,
  type LiveGameView,
  type MoveLatencySample,
} from "@/lib/online/board";
import {
  CLOCK_PROBE_COUNT,
  correctedRelayToBrowserMs,
  estimateClockOffset,
  type ClockCalibration,
  type ClockProbe,
} from "@/lib/online/clock-sync";
import { getServerClock } from "@/services/online/boardGame.functions";

/**
 * Why a stream ended. `handover` is the planned end of the relay's bounded
 * lifetime — the expected, harmless case.
 */
export type StreamEndReason = "handover" | "stalled" | "refused" | "error";

/** Timing marks for diagnosing latency. Never carries identity or tokens. */
export interface StreamDiagnostics {
  connectedAt: number | null;
  lastEventAt: number | null;
  reconnects: number;
  lastReconnectAt: number | null;
  /** Why the last stream ended. Null until one has. */
  lastReconnectReason: StreamEndReason | null;
  /** How many streams this hook has opened. Proves there is exactly one. */
  streamsOpened: number;
  /** Per-move arrival timings. Only collected while diagnostics are on. */
  samples: MoveLatencySample[];
  /** How far the two clocks differ, and how well we know it. */
  calibration: ClockCalibration | null;
}

export interface LiveGameStream {
  view: LiveGameView | null;
  connection: ConnectionState;
  /** Set when the relay refused the stream (Board API verdict word). */
  refusal: string | null;
  diagnostics: StreamDiagnostics;
}

const NO_DIAGNOSTICS: StreamDiagnostics = {
  connectedAt: null,
  lastEventAt: null,
  reconnects: 0,
  lastReconnectAt: null,
  lastReconnectReason: null,
  streamsOpened: 0,
  samples: [],
  calibration: null,
};

/**
 * Asks the server for its clock a few times so the "our server to your
 * browser" figure can be corrected. Diagnostics only, and never on the move
 * path: it runs once, before the stream is measured.
 */
async function calibrateClock(): Promise<ClockCalibration | null> {
  const probes: ClockProbe[] = [];
  for (let i = 0; i < CLOCK_PROBE_COUNT; i += 1) {
    const sentAt = Date.now();
    try {
      const { serverAt } = await getServerClock();
      probes.push({ sentAt, serverAt, receivedAt: Date.now() });
    } catch {
      // A failed probe simply does not count towards the estimate.
    }
  }
  return estimateClockOffset(probes);
}

/**
 * Runs `fn` after the browser has actually painted.
 *
 * Two frames: the first fires before the commit is painted, the second after.
 * That is the honest "the player can now see the move" moment (T10).
 */
function afterPaint(fn: () => void): void {
  if (typeof requestAnimationFrame !== "function") {
    fn();
    return;
  }
  requestAnimationFrame(() => requestAnimationFrame(fn));
}

export function useLiveGameStream(input: {
  tournamentId: string;
  gameId: string | null;
  myLichessId: string;
  enabled: boolean;
  /** Opt-in per-move timing. Off for ordinary play: the hot path stays bare. */
  diagnose?: boolean;
  /** Restarts the same securely resolved stream after an explicit retry. */
  retryKey?: number;
}): LiveGameStream {
  const { tournamentId, gameId, myLichessId, enabled, diagnose = false, retryKey = 0 } = input;
  const [view, setView] = useState<LiveGameView | null>(null);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [refusal, setRefusal] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<StreamDiagnostics>(NO_DIAGNOSTICS);
  const viewRef = useRef<LiveGameView | null>(null);

  /** Returns true when this event genuinely advanced the view. */
  const push = useCallback(
    (event: unknown, id: string): boolean => {
      const next = applyBoardEvent(viewRef.current, event, { gameId: id, myLichessId });
      // Only a genuinely new view re-renders the panel: duplicated or stale
      // events fold to the same object and cost nothing.
      if (next === viewRef.current) return false;
      viewRef.current = next;
      setView(next);
      return true;
    },
    [myLichessId],
  );

  useEffect(() => {
    if (!enabled || !gameId) {
      setConnection("closed");
      return;
    }
    // A new game means a new view; never carry the previous game's position.
    viewRef.current = null;
    setView(null);
    setDiagnostics(NO_DIAGNOSTICS);

    let cancelled = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let interrupted = false;
    let calibration: ClockCalibration | null = null;
    // Exactly one stream at a time: this controller aborts the in-flight one
    // before any reconnect and when the player leaves.
    const controller = new AbortController();

    if (diagnose) {
      void calibrateClock().then((result) => {
        if (cancelled) return;
        calibration = result;
        setDiagnostics((d) => ({ ...d, calibration: result }));
      });
    }

    const run = async () => {
      while (!cancelled) {
        setConnection(attempt === 0 ? "connecting" : "reconnecting");
        // Why this stream ended, so a reconnect is never just a number on the
        // diagnostics panel. "handover" is the planned end of a bounded relay
        // lifetime and is expected; anything else is worth reading.
        let reason: StreamEndReason = "handover";
        try {
          const { data } = await supabase.auth.getSession();
          const token = data.session?.access_token;
          if (!token) throw new Error("no session");

          const query = `tournamentId=${encodeURIComponent(tournamentId)}${
            diagnose ? `&${STREAM_DIAG_PARAM}=1` : ""
          }`;
          const response = await fetch(`/api/board/stream/${gameId}?${query}`, {
            headers: { authorization: `Bearer ${token}`, accept: "application/x-ndjson" },
            signal: controller.signal,
          });
          if (!response.ok || !response.body) {
            const payload = (await response.json().catch(() => null)) as { error?: string } | null;
            if (!cancelled) setRefusal(payload?.error ?? "unknown");
            reason = "refused";
            throw new Error("refused");
          }
          if (cancelled) return;
          setRefusal(null);
          if (interrupted) {
            setConnection("restored");
          } else {
            setConnection("live");
          }
          const connectedAt = Date.now();
          setDiagnostics((d) => ({
            ...d,
            connectedAt,
            lastEventAt: null,
            streamsOpened: d.streamsOpened + 1,
          }));
          attempt = 0;

          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          for (;;) {
            // Watchdog: Lichess keeps the stream warm with blank lines, so a
            // long silence means the connection is hung, not quiet.
            const stalled = new Promise<"stalled">((resolve) => {
              timer = setTimeout(() => resolve("stalled"), STREAM_STALL_TIMEOUT_MS);
            });
            const result = await Promise.race([reader.read(), stalled]);
            if (timer) clearTimeout(timer);
            if (result === "stalled") {
              void reader.cancel().catch(() => undefined);
              reason = "stalled";
              throw new Error("stalled");
            }
            const { value, done } = result;
            if (done) break;
            // T7: the chunk is in the browser.
            const receivedAt = Date.now();
            const { events, rest } = parseNdjson(buffer, decoder.decode(value, { stream: true }));
            buffer = rest;
            // T8: the chunk is parsed.
            const parsedAt = Date.now();
            if (events.length > 0) {
              setDiagnostics((d) => ({ ...d, lastEventAt: receivedAt }));
              let relayAt: number | null = null;
              let relayReadAt: number | null = null;
              let advanced = false;
              for (const event of events) {
                // T5/T6: the relay's own stamp, present only while diagnosing.
                if (isRelayStamp(event)) {
                  relayAt = event.relayAt;
                  relayReadAt = typeof event.readAt === "number" ? event.readAt : null;
                  continue;
                }
                if (push(event, gameId)) advanced = true;
              }
              // T9: React state holds the new position.
              const committedAt = Date.now();
              if (diagnose && advanced) {
                const ply = countMoves(viewRef.current?.moves ?? "");
                afterPaint(() => {
                  // T10: the board the player looks at shows the move.
                  const paintedAt = Date.now();
                  setDiagnostics((d) => ({
                    ...d,
                    samples: appendSample(d.samples, {
                      ply,
                      relayForwardMs:
                        relayAt === null || relayReadAt === null ? null : relayAt - relayReadAt,
                      // Corrected for the difference between the two clocks,
                      // and reported with its margin. Null until calibrated.
                      relayToBrowserMs:
                        relayAt === null
                          ? null
                          : correctedRelayToBrowserMs(relayAt, receivedAt, calibration),
                      parseMs: parsedAt - receivedAt,
                      commitMs: committedAt - parsedAt,
                      paintMs: paintedAt - committedAt,
                      browserMs: paintedAt - receivedAt,
                    }),
                  }));
                });
              }
            }
          }
        } catch {
          if (cancelled) return;
          if (reason === "handover") reason = "error";
        }
        if (cancelled) return;
        // A finished game has nothing left to stream: stop cleanly instead of
        // reconnecting forever.
        if (viewRef.current?.finished) {
          setConnection("closed");
          return;
        }
        // Keep the board on screen: this is a temporary loss, not a dead game.
        setConnection(attempt === 0 ? "disconnected" : "reconnecting");
        interrupted = true;
        const delay = reconnectDelayMs(attempt);
        attempt += 1;
        const at = Date.now();
        setDiagnostics((d) => ({
          ...d,
          reconnects: d.reconnects + 1,
          lastReconnectAt: at,
          lastReconnectReason: reason,
        }));
        await new Promise<void>((resolve) => {
          timer = setTimeout(resolve, delay);
        });
      }
    };

    void run();
    return () => {
      cancelled = true;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [enabled, gameId, tournamentId, diagnose, push, retryKey]);

  return { view, connection, refusal, diagnostics };
}

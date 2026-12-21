// Phase 6 — low-latency architecture audit, guard tests.
//
// These lock in the conclusions of the audit so the hot path cannot silently
// regress: no polling of game state, no Realtime channel for moves, the
// authorization reads issued together rather than one after another, and the
// clock ticking isolated from the board.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

const boardAuthz = read("src/services/online/boardGame.server.ts");
const gameFns = read("src/services/online/boardGame.functions.ts");
const panel = read("src/components/online/LiveGamePanel.tsx");
const streamHook = read("src/hooks/useLiveGameStream.ts");
const clock = read("src/components/online/LiveClock.tsx");
const provider = read("src/services/online/lichessBoardProvider.server.ts");

describe("move hot path — database work", () => {
  it("issues the authorization reads together, not sequentially", () => {
    expect(boardAuthz).toContain("await Promise.all([");
    // No read may depend on an earlier read's result inside the batch.
    expect(boardAuthz).not.toContain('.eq("external_tournament_id", row.external_tournament_id)');
  });

  it("remembers the resolved game context briefly instead of per move", () => {
    expect(boardAuthz).toContain("CONTEXT_TTL_MS");
    expect(boardAuthz).toContain("contexts.set(cacheKey");
  });

  it("still refuses stale participation, detached events and missing board scope", () => {
    expect(boardAuthz).toContain("notParticipant");
    expect(boardAuthz).toContain('facts.integrationStatus !== "linked"');
    expect(boardAuthz).toContain("hasBoardScope(facts.scopes)");
  });

  it("keeps the token server-side and out of every response", () => {
    expect(gameFns).not.toContain("accessToken:");
    expect(boardAuthz).toContain("Decrypted, server-only");
  });
});

describe("transport — no polling, no Realtime for chess", () => {
  it("never polls game state in the browser", () => {
    expect(panel).not.toContain("refetchInterval");
    expect(streamHook).not.toContain("setInterval");
  });

  it("never uses a Supabase channel for moves", () => {
    for (const source of [panel, streamHook, gameFns, boardAuthz]) {
      expect(source).not.toContain("postgres_changes");
      expect(source).not.toContain(".channel(");
      expect(source).not.toContain("broadcast");
    }
  });

  it("keeps exactly one authenticated stream per game", () => {
    expect(streamHook).toContain("new AbortController()");
    expect(streamHook).toContain("/api/board/stream/");
  });
});

describe("request lanes", () => {
  it("serializes per player token, so one player never waits for another", () => {
    expect(provider).toContain("tokenKey(accessToken)");
    expect(provider).toContain("PER PLAYER TOKEN");
  });

  it("does not serialize the long-lived game stream behind short requests", () => {
    const streamFn = provider.slice(provider.indexOf("export async function openBoardStream"));
    expect(streamFn).not.toContain("sequence(");
  });
});

describe("clock presentation", () => {
  it("ticks inside a memoized clock, not on the game page", () => {
    expect(clock).toContain("memo(");
    expect(clock).toContain("setInterval");
    expect(panel).not.toContain("setInterval");
  });

  it("projects from the last authoritative figure Lichess sent", () => {
    expect(clock).toContain("projectedClock(view, now)");
  });
});

// ---------------------------------------------------------------------------
// Continuation: the relay response must never be compressed or buffered, and
// the measurement instrumentation must stay strictly opt-in.
// ---------------------------------------------------------------------------

const relay = read("src/routes/api/board/stream.$gameId.ts");
const boardLib = read("src/lib/online/board.ts");

describe("relay delivery headers", () => {
  it("forbids any intermediary from compressing or transforming the stream", () => {
    // A compressor buffers small lines until it has a worthwhile block, which
    // is exactly how a 200-byte move event turns into seconds of waiting.
    expect(relay).toContain("no-transform");
    expect(relay).toContain('"content-encoding": "identity"');
  });

  it("tells proxies not to buffer", () => {
    expect(relay).toContain('"x-accel-buffering": "no"');
  });

  it("never sets hop-by-hop headers, which a fetch Response may not carry", () => {
    expect(relay).not.toContain('"transfer-encoding"');
    expect(relay).not.toContain("connection:");
  });
});

// The forwarding loop alone, not the whole file: the surrounding route does
// authorize the player, which is correct — it just happens before the stream
// starts, never per move.
const pump = relay.slice(relay.indexOf("const pump = async"), relay.indexOf("void pump();"));

describe("relay hot path", () => {
  it("forwards each chunk immediately, with no queue or batching", () => {
    expect(pump).toContain("controller.enqueue(value)");
    expect(pump).not.toContain("setTimeout");
    expect(pump).not.toContain("setInterval");
    expect(pump).not.toContain("push(");
  });

  it("does no database or authorization work once the stream is established", () => {
    expect(pump).not.toContain("supabase");
    expect(pump).not.toContain("authorize");
    expect(pump).not.toContain("await fetch");
  });

  it("times out the relay only at the handover deadline, never per event", () => {
    const fn = relay.slice(relay.indexOf("function boundedLifetime"));
    expect(fn).toContain("setTimeout(stop, RELAY_MAX_LIFETIME_MS)");
    expect(fn.match(/setTimeout\(/g) ?? []).toHaveLength(1);
  });
});

describe("latency instrumentation", () => {
  it("stamps the relay only when diagnostics are explicitly requested", () => {
    expect(relay).toContain("searchParams.get(STREAM_DIAG_PARAM)");
    expect(relay).toContain("boundedLifetime(opened.body, request.signal, stamp)");
  });

  it("carries the stamp as an event the board ignores, so it cannot alter play", () => {
    expect(boardLib).toContain("RELAY_STAMP_TYPE");
    expect(boardLib).toContain("isRelayStamp");
  });

  it("keeps the browser out of diagnostics unless asked", () => {
    expect(streamHook).toContain("diagnose = false");
    expect(streamHook).toContain("if (diagnose && advanced)");
  });

  it("bounds the samples it keeps, so a long game cannot grow memory", () => {
    expect(boardLib).toContain("LATENCY_SAMPLE_LIMIT");
  });

  it("measures the painted board, not merely the state update", () => {
    expect(streamHook).toContain("requestAnimationFrame");
    expect(streamHook).toContain("paintedAt");
  });
});

describe("no artificial delay in the move path", () => {
  it("has no debounce or throttle around incoming events", () => {
    for (const source of [streamHook, panel, relay]) {
      expect(source).not.toContain("debounce");
      expect(source).not.toContain("throttle");
    }
  });

  it("keeps the only stream timers to the stall watchdog and reconnect backoff", () => {
    expect(streamHook).toContain("STREAM_STALL_TIMEOUT_MS");
    expect(streamHook).toContain("reconnectDelayMs(attempt)");
    // Two calls only: the watchdog race and the backoff wait.
    expect(streamHook.match(/setTimeout\(/g) ?? []).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Production breakdown: the two remaining stretches (the move request and the
// stream delivery) are split into substages, all on server clocks where
// possible, and all still strictly opt-in.
// ---------------------------------------------------------------------------

const authMiddleware = read("src/integrations/supabase/auth-middleware.ts");
const diagPanel = read("src/components/online/LatencyDiagnostics.tsx");

describe("move request breakdown (T1 -> T4)", () => {
  it("times the sign-in check in the middleware and passes it on the context", () => {
    expect(authMiddleware).toContain("const receivedAt = Date.now()");
    expect(authMiddleware).toContain("authMs: Date.now() - receivedAt");
    expect(authMiddleware).toContain("authTiming");
  });

  it("times permission, request setup, queue wait and the Lichess call apart", () => {
    expect(gameFns).toContain("authorizeMs:");
    expect(gameFns).toContain("setupMs:");
    expect(gameFns).toContain("queueMs:");
    expect(gameFns).toContain("lichessMs:");
  });

  it("separates waiting for the player's own request slot from the network call", () => {
    expect(provider).toContain("marks.fetchStartedAt = Date.now()");
    expect(provider).toContain("marks.answeredAt = Date.now()");
  });

  it("reports the runtime region and whether the instance was cold", () => {
    expect(gameFns).toContain("VERCEL_REGION");
    expect(gameFns).toContain("coldStart");
    // Never read at module scope: the hosting runtime forbids work there.
    expect(gameFns).toContain("let bootedAt: number | null = null");
  });

  it("returns timings only when the game screen asked for them", () => {
    expect(gameFns).toContain('if (!data.diag) return { ok: true as const, message: "" };');
  });

  it("never returns a token or a provider payload alongside the timings", () => {
    expect(gameFns).not.toContain("accessToken:");
    expect(gameFns).not.toContain("timings: { token");
  });
});

describe("stream delivery breakdown (T5 -> T7)", () => {
  it("stamps both the upstream read and the moment the chunk is written out", () => {
    expect(pump).toContain("const readAt = Date.now()");
    expect(pump).toContain("relayStampLine(readAt, Date.now())");
  });

  it("keeps the stamp a single line appended after a completed line", () => {
    expect(pump).toContain("value[value.length - 1] === NEWLINE");
  });

  it("splits forwarding from delivery in the browser", () => {
    expect(streamHook).toContain("relayForwardMs");
    expect(streamHook).toContain("relayToBrowserMs");
  });
});

describe("stream health reporting", () => {
  it("records why a stream ended rather than counting reconnects blindly", () => {
    expect(streamHook).toContain("lastReconnectReason");
    expect(streamHook).toContain('reason = "stalled"');
    expect(streamHook).toContain('reason = "refused"');
  });

  it("shows the reason on the diagnostics panel", () => {
    expect(diagPanel).toContain("Last reconnect");
  });
});

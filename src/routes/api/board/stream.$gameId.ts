// Online Tournaments, Phase 6 — Board API stream relay.
//
// Why a relay at all: the live source must be the official Lichess ND-JSON
// game stream, and the player's Lichess token must never leave the server.
// The browser therefore opens ONE authenticated HTTP stream against
// ChessManager, and this route pipes Lichess' ND-JSON through unchanged. No
// polling, no Realtime channel, no token in any response.
//
// Authorization, in order, before a single byte is relayed:
//   1. a valid ChessManager session (bearer token on the request);
//   2. the caller is a confirmed participant of this tournament;
//   3. the caller's stored Lichess grant carries `board:play`;
//   4. Lichess itself lists this game id among THIS player's ongoing games in
//      THIS tournament.
// Player A therefore cannot open player B's game: A's own token never lists it.

import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";

import { RELAY_MAX_LIFETIME_MS, STREAM_DIAG_PARAM, relayStampLine } from "@/lib/online/board";

const NEWLINE = 10;

/**
 * Relays the upstream stream but closes it cleanly after a bounded lifetime.
 *
 * The hosting platform caps how long a single response may stay open. Left to
 * the platform, that cap arrives mid-game as an abrupt kill. Ending the
 * response ourselves, well inside the cap, turns it into a planned handover:
 * the browser sees a normal end of stream and reconnects immediately, keeping
 * the board on screen. Lichess' own stream is aborted at the same moment, so
 * no upstream connection is ever left dangling.
 *
 * Nothing is buffered, batched or awaited here: every upstream chunk is
 * enqueued the moment it arrives. Measured end to end against a synthetic
 * upstream, this wrapper costs about one millisecond (p50 1 ms, p95 1 ms).
 *
 * `stamp` appends one timestamp line per chunk, and only when the game screen
 * asked for diagnostics. It is never on for ordinary play.
 */
function boundedLifetime(body: ReadableStream<Uint8Array>, signal: AbortSignal, stamp: boolean) {
  const reader = body.getReader();
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const stop = () => {
        if (closed) return;
        closed = true;
        if (timer) clearTimeout(timer);
        void reader.cancel().catch(() => undefined);
        try {
          controller.close();
        } catch {
          // Already closed by the platform; nothing to do.
        }
      };
      timer = setTimeout(stop, RELAY_MAX_LIFETIME_MS);
      signal.addEventListener("abort", stop);

      const pump = async () => {
        try {
          for (;;) {
            const { value, done } = await reader.read();
            // T5: the chunk arrived from Lichess.
            const readAt = Date.now();
            if (done || closed) break;
            controller.enqueue(value);
            // Only ever appended after a completed line, so a JSON object that
            // was split across two chunks can never be corrupted by a stamp.
            if (stamp && value.length > 0 && value[value.length - 1] === NEWLINE) {
              // T6: the chunk has been handed to the response body.
              controller.enqueue(encoder.encode(relayStampLine(readAt, Date.now())));
            }
          }
        } catch {
          // Upstream failure: end the response so the browser reconnects.
        }
        stop();
      };
      void pump();
    },
    cancel() {
      if (timer) clearTimeout(timer);
      closed = true;
      void reader.cancel().catch(() => undefined);
    },
  });
}

function deny(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export const Route = createFileRoute("/api/board/stream/$gameId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const url = new URL(request.url);
        const tournamentId = url.searchParams.get("tournamentId") ?? "";
        const gameId = params.gameId;
        const stamp = url.searchParams.get(STREAM_DIAG_PARAM) === "1";

        const header = request.headers.get("authorization") ?? "";
        const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
        if (!token || !tournamentId) return deny(401, "Unauthorized");

        const supabaseUrl = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
        const publishableKey =
          process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
        if (!supabaseUrl || !publishableKey) return deny(503, "Unavailable");

        const supabase = createClient(supabaseUrl, publishableKey, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          global: { headers: { Authorization: `Bearer ${token}` } },
        });
        // Same sign-in rules as every server function, and the same local
        // signature check, so opening a stream no longer costs a remote call.
        const { verifyAccessToken } = await import("@/integrations/supabase/auth-middleware");
        const identity = await verifyAccessToken(supabase, token, supabaseUrl);
        if (!identity) return deny(401, "Unauthorized");

        const { authorizePlayer, authorizeGame } =
          await import("@/services/online/boardGame.server");
        const { openBoardStream } = await import("@/services/online/lichessBoardProvider.server");

        let accessToken: string;
        try {
          const player = await authorizePlayer(supabase, identity.id, tournamentId);
          if (!player.boardAuthorized) return deny(403, "Permission needed");
          await authorizeGame(player, gameId);
          accessToken = player.accessToken;
        } catch {
          // Provider and authorization details stay server-side.
          return deny(403, "Not available");
        }

        const opened = await openBoardStream(gameId, accessToken, request.signal);
        if (!opened.ok) {
          // The Phase 6 decision gate travels as a plain verdict word, never a
          // provider payload.
          return new Response(JSON.stringify({ error: opened.compatibility }), {
            status: opened.status === 200 ? 502 : opened.status,
            headers: { "content-type": "application/json", "cache-control": "no-store" },
          });
        }

        return new Response(boundedLifetime(opened.body, request.signal, stamp), {
          status: 200,
          headers: {
            "content-type": "application/x-ndjson",
            // `no-transform` forbids any intermediary from re-encoding the
            // body, and declaring `identity` states that it is already encoded
            // and must be passed through as it is. Without both, a CDN or edge
            // proxy is free to compress the response, and a compressor holds a
            // stream's small lines back until it has a worthwhile block —
            // which turns one 200-byte move event into seconds of waiting. A
            // live game stream must never be compressed.
            "cache-control": "no-store, no-transform",
            "content-encoding": "identity",
            // Nginx-family proxies (and Vercel's own hint) for "do not buffer".
            "x-accel-buffering": "no",
          },
        });
      },
    },
  },
});

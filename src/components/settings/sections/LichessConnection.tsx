import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { LICHESS_MESSAGES } from "@/lib/lichess/oauth";
import {
  disconnectLichess,
  getMyLichessConnection,
  startLichessConnection,
  type LichessConnectionView,
} from "@/services/lichess/lichess.functions";

/**
 * Online Tournaments, Phase 1 — the player's Lichess account link.
 *
 * The browser never sees a token: it asks the server for an authorization URL,
 * hands the player to Lichess, and reads back only "connected / not connected".
 */
export function LichessConnection() {
  const loadConnection = useServerFn(getMyLichessConnection);
  const startConnection = useServerFn(startLichessConnection);
  const disconnect = useServerFn(disconnectLichess);

  const [connection, setConnection] = useState<LichessConnectionView | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const result = await loadConnection();
        if (mounted) setConnection(result);
      } catch {
        if (mounted)
          setConnection({
            connected: false,
            lichessUsername: null,
            lichessUserId: null,
            connectedAt: null,
          });
      }
    })();
    return () => {
      mounted = false;
    };
  }, [loadConnection]);

  const onConnect = async () => {
    setBusy(true);
    try {
      const { authorizeUrl } = await startConnection({ data: undefined });
      window.location.assign(authorizeUrl);
    } catch {
      toast.error(LICHESS_MESSAGES.startFailed);
      setBusy(false);
    }
  };

  const onDisconnect = async () => {
    setBusy(true);
    try {
      await disconnect({ data: undefined });
      setConnection({
        connected: false,
        lichessUsername: null,
        lichessUserId: null,
        connectedAt: null,
      });
      toast.success(LICHESS_MESSAGES.disconnected);
    } catch {
      toast.error(LICHESS_MESSAGES.disconnectFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <span className="block font-medium">Lichess account</span>
        {connection?.connected ? (
          <span className="flex items-center gap-2 type-subheadline text-muted-foreground">
            <Badge variant="secondary">Connected</Badge>
            <span className="truncate">@{connection.lichessUsername}</span>
          </span>
        ) : (
          <span className="block type-subheadline text-muted-foreground">
            {connection === null ? "Checking…" : "Not connected"}
          </span>
        )}
      </div>
      {connection?.connected ? (
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void onDisconnect()}>
          Disconnect
        </Button>
      ) : (
        <Button size="sm" disabled={busy || connection === null} onClick={() => void onConnect()}>
          Connect Lichess
        </Button>
      )}
    </div>
  );
}

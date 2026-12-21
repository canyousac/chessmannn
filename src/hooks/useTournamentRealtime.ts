import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { buildTournamentChannelPlan, isLiveStatus } from "@/lib/realtime/channel-plan";
import type { TournamentStatus } from "@/services/tournament/tournaments.functions";

interface Options {
  tournamentId: string | undefined;
  status: TournamentStatus | undefined;
  /** Query key invalidated when the tournament changes. */
  queryKey: readonly unknown[];
  enabled?: boolean;
}

/**
 * Subscribes to the minimal set of tables that can change during a live round
 * and invalidates one query key. Bursts of result entry are coalesced so a
 * 60-board round produces one refetch, not sixty.
 */
export function useTournamentRealtime({
  tournamentId,
  status,
  queryKey,
  enabled = true,
}: Options): { connected: boolean } {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  const keyRef = useRef(queryKey);
  keyRef.current = queryKey;

  const live = !!tournamentId && !!status && isLiveStatus(status) && enabled;

  useEffect(() => {
    if (!live || !tournamentId) {
      setConnected(false);
      return;
    }

    const plan = buildTournamentChannelPlan(tournamentId);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const invalidate = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: keyRef.current });
      }, plan.debounceMs);
    };

    const channel = supabase.channel(plan.channelName);
    for (const sub of plan.subscriptions) {
      channel.on(
        "postgres_changes",
        { event: sub.event, schema: sub.schema, table: sub.table, filter: sub.filter },
        invalidate,
      );
    }
    channel.subscribe((state) => setConnected(state === "SUBSCRIBED"));

    return () => {
      if (timer) clearTimeout(timer);
      setConnected(false);
      supabase.removeChannel(channel);
    };
  }, [live, tournamentId, queryClient]);

  return { connected };
}

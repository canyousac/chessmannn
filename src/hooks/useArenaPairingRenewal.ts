// Online Tournaments, Phase 6 correction — the waiting-screen renewal driver.
//
// This is NOT a polling loop over application data. It exists only while a
// player is sitting on the "waiting for your game" screen, it asks exactly one
// question ("renew my pairing intent and tell me what to do next"), and the
// SERVER decides both the cadence and when it ends. There is one timer, one
// in-flight request at a time, and the whole thing is torn down the moment the
// screen unmounts, a game is found, or the server says stop.

import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import {
  PAIRING_RENEWAL_INTERVAL_MS,
  shouldKeepRenewing,
  type PairingStopReason,
  type PairingTick,
} from "@/lib/online/pairing";
import { renewArenaPairing } from "@/services/online/pairing.functions";

export interface ArenaPairingRenewal {
  /** True while the intent is being kept alive. */
  active: boolean;
  /** Set once the server ended the renewal, with the reason it gave. */
  stoppedBecause: PairingStopReason | null;
  /** True once at least one renewal reached Lichess. */
  renewedAtLeastOnce: boolean;
}

export function useArenaPairingRenewal({
  tournamentId,
  enabled,
  onGameFound,
  restartKey,
}: {
  tournamentId: string;
  enabled: boolean;
  onGameFound: () => void;
  /**
   * Changing this starts a fresh renewal cycle.
   *
   * An Arena player waits, plays, and then waits again. Without a key the
   * cycle that stopped with "game found" could never start again, which is
   * exactly why players used to be stranded after their first game.
   */
  restartKey?: string;
}): ArenaPairingRenewal {
  const renew = useServerFn(renewArenaPairing);
  const [stoppedBecause, setStoppedBecause] = useState<PairingStopReason | null>(null);
  const [renewedAtLeastOnce, setRenewedAtLeastOnce] = useState(false);

  // Kept in refs so changing callbacks never restart the timer.
  const renewRef = useRef(renew);
  renewRef.current = renew;
  const onGameFoundRef = useRef(onGameFound);
  onGameFoundRef.current = onGameFound;

  useEffect(() => {
    if (!enabled) return;

    // One timer, one in-flight request. `cancelled` closes both down on
    // unmount so a late response can never schedule another tick.
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      if (cancelled) return;
      let result: PairingTick;
      try {
        result = await renewRef.current({ data: { tournamentId } });
      } catch {
        // A failed tick is not a reason to abandon the player, and not a
        // reason to retry faster than the normal cadence.
        result = {
          status: "waiting",
          nextRenewalInMs: PAIRING_RENEWAL_INTERVAL_MS,
          started: false,
          renewed: false,
        };
      }
      if (cancelled) return;

      if (result.status === "waiting" && result.renewed) setRenewedAtLeastOnce(true);

      if (result.status === "stopped" || !shouldKeepRenewing(result)) {
        if (result.status === "stopped") {
          setStoppedBecause(result.reason);
          if (result.reason === "game_found") onGameFoundRef.current();
        }
        return;
      }

      timer = setTimeout(() => void tick(), result.nextRenewalInMs);
    };

    // Establish presence straight away, then follow the server's cadence.
    setStoppedBecause(null);
    void tick();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [tournamentId, enabled, restartKey]);

  return { active: enabled && stoppedBecause === null, stoppedBecause, renewedAtLeastOnce };
}

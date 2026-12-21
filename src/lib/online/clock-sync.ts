// Phase 6 — honest measurement of "our server wrote it" to "the browser got it".
//
// Browser-safe, pure, no I/O.
//
// THE PROBLEM WITH THE OLD NUMBER
// -------------------------------
// T6 is stamped on the server's clock and T7 on the browser's. Subtracting one
// from the other measures the gap between two unsynchronised clocks as much as
// it measures network time, which is why one real player reported ~640 ms and
// the other reported ~-104 ms for the same stretch. A negative travel time is
// impossible, so the figure was never a latency at all.
//
// THE CORRECTION
// --------------
// Before measuring, the browser asks the server for its clock a few times and
// records, for each round trip, when it asked and when it heard back. For the
// FASTEST round trip the two directions are closest to equal, so the server's
// clock sat closest to the midpoint of that trip. The difference between that
// midpoint and the server's reported time is the offset between the clocks,
// and it is only accurate to about half of that fastest round trip.
//
// The corrected figure is therefore always reported as an ESTIMATE with its
// own margin. It is never presented as exact.

export interface ClockProbe {
  /** Browser clock: the question left. */
  sentAt: number;
  /** Server clock: the moment the server answered. */
  serverAt: number;
  /** Browser clock: the answer arrived. */
  receivedAt: number;
}

export interface ClockCalibration {
  /** Add this to a server timestamp to read it on the browser's clock. */
  offsetMs: number;
  /** Half of the fastest round trip: the margin on every corrected figure. */
  uncertaintyMs: number;
  /** The fastest round trip observed. */
  roundTripMs: number;
  /** How many probes the estimate is based on. */
  probes: number;
}

/** One probe's round trip, on the browser's single clock. */
export function roundTripOf(probe: ClockProbe): number {
  return probe.receivedAt - probe.sentAt;
}

/**
 * The clock offset, from the probe with the shortest round trip.
 *
 * Returns null for an empty or nonsensical sample rather than inventing a
 * number — an uncalibrated diagnostic must say so.
 */
export function estimateClockOffset(probes: readonly ClockProbe[]): ClockCalibration | null {
  const usable = probes.filter(
    (probe) =>
      Number.isFinite(probe.sentAt) &&
      Number.isFinite(probe.serverAt) &&
      Number.isFinite(probe.receivedAt) &&
      roundTripOf(probe) >= 0,
  );
  if (usable.length === 0) return null;
  const best = usable.reduce((a, b) => (roundTripOf(b) < roundTripOf(a) ? b : a));
  const roundTripMs = roundTripOf(best);
  const midpoint = best.sentAt + roundTripMs / 2;
  return {
    offsetMs: Math.round(midpoint - best.serverAt),
    uncertaintyMs: Math.round(roundTripMs / 2),
    roundTripMs,
    probes: usable.length,
  };
}

/**
 * T6 -> T7 with the clock difference removed.
 *
 * Still an estimate: it can only be as good as the calibration margin, and a
 * value smaller than that margin means "indistinguishable from immediate", not
 * "negative". It is clamped at zero for exactly that reason.
 */
export function correctedRelayToBrowserMs(
  relayAt: number,
  receivedAt: number,
  calibration: ClockCalibration | null,
): number | null {
  if (!calibration) return null;
  return Math.max(0, Math.round(receivedAt - (relayAt + calibration.offsetMs)));
}

/** How the panel labels a corrected figure, margin included. */
export function describeCalibration(calibration: ClockCalibration | null): string {
  if (!calibration) return "not calibrated";
  return `estimated ±${calibration.uncertaintyMs} ms`;
}

/** How many probes one calibration takes. Small: it runs before the game. */
export const CLOCK_PROBE_COUNT = 5;

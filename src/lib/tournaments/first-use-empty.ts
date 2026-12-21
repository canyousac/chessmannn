/** The "get started" view shows only when there is truly nothing to list. */
export function isFirstUseEmpty(input: {
  loading: boolean;
  error: boolean;
  narrowed: boolean;
  tournamentCount: number;
  eventCount: number;
}): boolean {
  return (
    !input.loading &&
    !input.error &&
    !input.narrowed &&
    input.tournamentCount === 0 &&
    input.eventCount === 0
  );
}

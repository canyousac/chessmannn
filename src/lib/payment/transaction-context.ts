// Resolve display context without changing the payment's accounting scope.
export interface TransactionRegistrationContext {
  tournament_id: string | null;
  event_id: string | null;
  registration_forms: { tournament_id: string | null; event_id: string | null } | null;
}

export function transactionContextIds(
  paymentTournamentId: string | null,
  registration: TransactionRegistrationContext | undefined,
) {
  return {
    tournamentId:
      paymentTournamentId ??
      registration?.tournament_id ??
      registration?.registration_forms?.tournament_id ??
      null,
    eventId: registration?.event_id ?? registration?.registration_forms?.event_id ?? null,
  };
}

export function transactionContextName(eventName: string | null, tournamentName: string | null) {
  return [eventName, tournamentName].filter(Boolean).join(" · ") || null;
}

// Registration Center — is this tournament payment-first? (UI read only.)
//
// Reuses the existing `getTournamentPaymentSettings` server function and the
// existing payment engine. No new backend surface.

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { getTournamentPaymentSettings } from "@/services/payment/organizationPayment.functions";
import { listPaymentInbox } from "@/services/payment/paymentVerification.functions";
import {
  isPaymentFirstTournament,
  type TournamentPaymentSettingsLike,
} from "@/components/registration/inbox/reviewRouting";

export function usePaymentFirst(tournamentId: string | undefined): boolean {
  const settingsFn = useServerFn(getTournamentPaymentSettings);
  const query = useQuery({
    queryKey: ["tournament-payment-settings", tournamentId],
    queryFn: () => settingsFn({ data: { tournamentId: tournamentId as string } }),
    enabled: Boolean(tournamentId),
  });
  return isPaymentFirstTournament(
    (query.data as TournamentPaymentSettingsLike | null | undefined) ?? null,
  );
}

/**
 * How many payments are waiting for an organizer decision. Reuses the existing
 * payment inbox aggregate (one row fetched, counts come from the RPC).
 */
export function usePaymentQueueCount(tournamentId: string | undefined): number {
  const listFn = useServerFn(listPaymentInbox);
  const query = useQuery({
    queryKey: ["payment-queue-count", tournamentId],
    queryFn: () =>
      listFn({
        data: { tournament_id: tournamentId as string, tab: "pending", page: 1, pageSize: 1 },
      }),
    enabled: Boolean(tournamentId),
  });
  return query.data?.counts.pending ?? 0;
}

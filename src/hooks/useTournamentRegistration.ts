// Phase 2.6 — single source of registration state for the tournament UI.
//
// Reuses the existing Phase 2.2–2.5 server functions; adds no new backend
// surface. Every tournament-level registration control (header menu, workflow
// tab, Edit tournament panel) reads from this hook so they never disagree.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toastError } from "@/lib/errors/toast";
import { useServerFn } from "@tanstack/react-start";
import { useMemo } from "react";
import { toast } from "sonner";

import {
  closeRegistrationForm,
  getRegistrationForm,
  listRegistrations,
  reopenRegistrationForm,
} from "@/services/registration/registrationForms.functions";
import { resolveCapacity } from "@/lib/registration/capacity";
import {
  resolveRegistrationAvailability,
  type RegistrationAvailabilityState,
} from "@/lib/registration/availability";
import type { RegistrationFormStatus } from "@/services/registration/registration.types";

export interface TournamentRegistrationState {
  isLoading: boolean;
  /** True once a form row exists for this tournament. */
  hasForm: boolean;
  formId: string | null;
  formName: string | null;
  status: RegistrationFormStatus;
  version: number | null;
  capacity: number | null;
  publicToken: string | null;
  /** Registration is "enabled" while the form is published and accepting entries. */
  enabled: boolean;
  /** Shared availability engine — identical to what the public page resolves. */
  availabilityState: RegistrationAvailabilityState;
  availabilityReason: string | null;
  counts: {
    total: number;
    pending: number;
    approved: number;
    waitlisted: number;
    rejected: number;
  };
  toggling: boolean;
  setEnabled: (next: boolean) => void;
}

export function useTournamentRegistration(
  tournamentId: string | undefined,
  tournamentStatus?: string | null,
): TournamentRegistrationState {
  const qc = useQueryClient();
  const getForm = useServerFn(getRegistrationForm);
  const listSubs = useServerFn(listRegistrations);
  const closeForm = useServerFn(closeRegistrationForm);
  const reopenForm = useServerFn(reopenRegistrationForm);

  const formQuery = useQuery({
    queryKey: ["registration-form", tournamentId],
    queryFn: () => getForm({ data: { tournament_id: tournamentId! } }),
    enabled: Boolean(tournamentId),
  });

  const submissionsQuery = useQuery({
    queryKey: ["registrations", tournamentId],
    queryFn: () => listSubs({ data: { tournament_id: tournamentId! } }),
    enabled: Boolean(tournamentId),
  });

  const form = formQuery.data?.form ?? null;

  const counts = useMemo(() => {
    const rows = submissionsQuery.data ?? [];
    const by = (status: string) => rows.filter((row) => row.status === status).length;
    return {
      total: rows.length,
      pending: by("pending") + by("payment_pending"),
      approved: by("approved") + by("checked_in"),
      waitlisted: by("waitlisted"),
      rejected: by("rejected"),
    };
  }, [submissionsQuery.data]);

  const availability = useMemo(
    () =>
      resolveRegistrationAvailability({
        formStatus: form?.status ?? "draft",
        opensAt: form?.opens_at ?? null,
        closesAt: form?.closes_at ?? null,
        tournamentStatus: tournamentStatus ?? null,
        capacity: resolveCapacity({
          capacity: form?.capacity ?? null,
          approved: counts.approved,
          pending: counts.pending,
          waitlisted: counts.waitlisted,
          waitlistEnabled: form?.waitlist_enabled ?? true,
        }),
      }),
    [form, counts, tournamentStatus],
  );

  const statusMut = useMutation({
    mutationFn: (next: boolean) => {
      if (!form) throw new Error("Build and save the registration form first");
      return next
        ? reopenForm({ data: { form_id: form.id } })
        : closeForm({ data: { form_id: form.id } });
    },
    onSuccess: (_row, next) => {
      qc.invalidateQueries({ queryKey: ["registration-form", tournamentId] });
      toast.success(next ? "Registration reopened" : "Registration closed");
    },
    onError: (error) => toastError(error, "We couldn't save your changes. Please try again."),
  });

  return {
    isLoading: formQuery.isLoading,
    hasForm: Boolean(form),
    formId: form?.id ?? null,
    formName: form?.name ?? null,
    status: form?.status ?? "draft",
    version: form?.version ?? null,
    capacity: form?.capacity ?? null,
    publicToken: form?.public_token ?? null,
    enabled: form?.status === "published",
    availabilityState: availability.state,
    availabilityReason: availability.reason,
    counts,
    toggling: statusMut.isPending,
    setEnabled: (next: boolean) => statusMut.mutate(next),
  };
}

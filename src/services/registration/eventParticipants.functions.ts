// Event-level participant read path for events that have NO tournaments.
//
// An event can collect registrations without any tournament: the public
// submission RPC writes one parent registration per participant with
// `event_id` set and `tournament_id` NULL. This function is the organizer's
// read of exactly those rows — org-scoped through the authenticated (RLS)
// client, no derived data, no new workflow.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";
import type { RegistrationStatus } from "./registration.types";

export interface EventParticipant {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  rating: number | null;
  federation: string | null;
  status: RegistrationStatus;
  registration_number: string | null;
  payment_status: string | null;
  submitted_at: string;
}

const schema = z.object({ event_id: z.string().uuid() });

interface RawRow {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  rating: number | null;
  federation: string | null;
  status: RegistrationStatus;
  registration_number: string | null;
  submitted_at: string;
  registration_payments?: { status: string }[] | { status: string } | null;
}

export const listEventParticipants = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => schema.parse(data))
  .handler(async ({ data, context }): Promise<EventParticipant[]> => {
    const org = await getCurrentOrganization(context);

    const { data: rows, error } = await context.supabase
      .from("registrations")
      .select(
        "id, full_name, email, phone, rating, federation, status, registration_number, submitted_at, registration_payments(status)",
      )
      .eq("organization_id", org.id)
      .eq("event_id", data.event_id)
      // Event-level participants only: parent rows never carry a tournament.
      .is("tournament_id", null)
      .is("parent_registration_id", null)
      .order("submitted_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);

    return ((rows ?? []) as unknown as RawRow[]).map((row) => {
      const payment = Array.isArray(row.registration_payments)
        ? row.registration_payments[0]
        : row.registration_payments;
      return {
        id: row.id,
        full_name: row.full_name,
        email: row.email,
        phone: row.phone,
        rating: row.rating,
        federation: row.federation,
        status: row.status,
        registration_number: row.registration_number,
        payment_status: payment?.status ?? null,
        submitted_at: row.submitted_at,
      };
    });
  });

// Registration photo uploads.
//
// Participants have no registration yet when they pick a photo, so the server
// issues a one-off signed upload slot under the published form's own
// `<organization>/photos/<form>/` prefix. The submission paths later reject any
// photo answer outside that prefix. Organizers read photos through short-lived
// signed URLs issued with their own session, so storage policies keep each
// organization's photos private to its members.

import { createServerFn } from "@tanstack/react-start";
import { getRequestIP } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizeFields } from "@/lib/registration/fieldRegistry";
import {
  PHOTO_BUCKET,
  PHOTO_CONTENT_TYPES,
  PHOTO_MAX_BYTES,
  isPhotoField,
  isRegistrationPhotoObjectPath,
  photoObjectPath,
} from "@/lib/registration/photo";
import { SlidingWindowRateLimiter } from "@/lib/registration/rate-limit";
import type { RegistrationFieldType, RegistrationJson } from "./registration.types";

const uploadSchema = z.object({
  formId: z.string().uuid(),
  contentType: z.enum(PHOTO_CONTENT_TYPES as [string, ...string[]]),
  size: z.number().int().positive().max(PHOTO_MAX_BYTES),
});

const viewSchema = z.object({ path: z.string().min(1).max(256) });

/** Per-worker first line of defence against upload-slot farming. */
const uploadLimiter = new SlidingWindowRateLimiter({ limit: 20, windowMs: 10 * 60_000 });

export interface RegistrationPhotoUploadSlot {
  bucket: string;
  path: string;
  token: string;
}

export const createRegistrationPhotoUpload = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => uploadSchema.parse(data))
  .handler(async ({ data }): Promise<RegistrationPhotoUploadSlot> => {
    let ip = "unknown";
    try {
      ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    } catch {
      ip = "unknown";
    }
    if (!uploadLimiter.check(`${data.formId}:${ip}`).allowed) {
      throw new Error("Too many photo uploads. Please wait a few minutes and try again.");
    }

    const { getSupabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = getSupabaseAdmin();
    const { data: form, error } = await admin
      .from("registration_forms")
      .select("id, organization_id, status")
      .eq("id", data.formId)
      .maybeSingle();
    if (error) throw new Error("Could not prepare the photo upload.");
    const row = form as { id: string; organization_id: string; status: string } | null;
    if (!row || row.status !== "published") {
      throw new Error("This registration form is not accepting photos.");
    }

    const { data: fieldRows, error: fieldError } = await admin
      .from("registration_form_fields")
      .select("field_key, label, field_type, is_required, config")
      .eq("form_id", row.id)
      .eq("field_type", "file");
    if (fieldError) throw new Error("Could not prepare the photo upload.");
    const fields = normalizeFields(
      (
        (fieldRows ?? []) as {
          field_key: string;
          label: string;
          field_type: RegistrationFieldType;
          is_required: boolean;
          config: Record<string, RegistrationJson>;
        }[]
      ).map((field) => ({
        key: field.field_key,
        label: field.label,
        type: field.field_type,
        required: field.is_required,
        config: field.config as never,
      })),
    );
    if (!fields.some((field) => isPhotoField(field))) {
      throw new Error("This registration form does not ask for a photo.");
    }

    const path = photoObjectPath({
      organizationId: row.organization_id,
      formId: row.id,
      contentType: data.contentType,
      id: crypto.randomUUID(),
    });
    const { data: slot, error: slotError } = await admin.storage
      .from(PHOTO_BUCKET)
      .createSignedUploadUrl(path);
    if (slotError || !slot) throw new Error("Could not prepare the photo upload.");
    return { bucket: PHOTO_BUCKET, path, token: slot.token };
  });

/** Organizer-only: a short-lived URL for a registration photo of their organization. */
export const getRegistrationPhotoUrl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => viewSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ url: string | null }> => {
    if (!isRegistrationPhotoObjectPath(data.path)) return { url: null };
    const { data: signed } = await context.supabase.storage
      .from(PHOTO_BUCKET)
      .createSignedUrl(data.path, 10 * 60);
    return { url: signed?.signedUrl ?? null };
  });

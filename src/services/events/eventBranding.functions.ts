// Public read of the registration-page branding for an event slug.
//
// Branding is owned by the registration form (see
// `@/services/registration/formBranding.functions`); the event document is a
// legacy fallback. Reads never throw: without branding the public page renders
// the built-in design.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { emptyBranding, type EventRegistrationBranding } from "@/lib/events/registration-branding";

const slugSchema = z.object({
  slug: z.string().min(1).max(200),
  formId: z.guid().nullable().optional(),
});

/** Anonymous read for the public registration page. Never throws. */
export const getPublicEventBranding = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => slugSchema.parse(data))
  .handler(async ({ data }): Promise<EventRegistrationBranding> => {
    try {
      const { resolvePublicEventFormBranding } =
        await import("@/services/events/publicBranding.server");
      return await resolvePublicEventFormBranding(data.slug, data.formId ?? null);
    } catch {
      return emptyBranding;
    }
  });

// Server-rendered social sharing metadata for the public event registration
// page. Crawlers (WhatsApp, X, LinkedIn, Telegram, Discord) do not run our
// JavaScript, so the head tags must be resolved during SSR — this function is
// called from the route loader.
//
// Only values that are already public on the page are returned: event name,
// description, location, the organizer's banner and the organization logo.

import { createServerFn } from "@tanstack/react-start";

import { buildEventSocialMeta, type EventSocialMeta } from "@/lib/events/social-meta";
import { eventSocialSlugSchema } from "./eventSocialMeta.schema";
import { loadEventSocialInput, loadFormSocialInput } from "./eventSocialMeta.server";
import { z } from "zod";
import { publicRegistrationPath } from "@/lib/registration/public-link";

export type { EventSocialMeta };

/** Anonymous read. Never throws: a failure degrades to the branded fallback. */
export const getPublicEventSocialMeta = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => eventSocialSlugSchema.parse(data))
  .handler(async ({ data }): Promise<EventSocialMeta> => {
    try {
      const input = await loadEventSocialInput(data.slug);
      return buildEventSocialMeta(input);
    } catch {
      return buildEventSocialMeta({ slug: data.slug });
    }
  });

/** Share preview for a tournament registration form. Never throws. */
export const getPublicFormSocialMeta = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z.object({ token: z.string().trim().min(8).max(128) }).parse(data),
  )
  .handler(async ({ data }): Promise<EventSocialMeta> => {
    try {
      return buildEventSocialMeta(await loadFormSocialInput(data.token));
    } catch {
      return buildEventSocialMeta({ slug: data.token, path: publicRegistrationPath(data.token) });
    }
  });

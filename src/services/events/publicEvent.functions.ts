import { createServerFn } from "@tanstack/react-start";
import { publicEventSlugSchema } from "./events.schema";
import type { PublicEventResult } from "./events.types";

export { PublicEventNotFound } from "./loadPublicEvent.server";

/**
 * Public event page snapshot (ADR-0017). One read for the event plus one for
 * its published sections — section standings/pairings stay on the existing
 * `/t/{slug}` surfaces, which are untouched.
 */
export const getPublicEventSnapshot = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => publicEventSlugSchema.parse(data))
  .handler(async ({ data }): Promise<PublicEventResult> => {
    const { loadPublicEventBySlug } = await import("./loadPublicEvent.server");
    return loadPublicEventBySlug(data.slug);
  });

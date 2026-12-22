import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  resolvePublicListingRegistration,
  type PublicListingRegistration,
} from "./publicListingRegistration.server";

export type { PublicListingRegistration };

const inputSchema = z.object({
  listing_type: z.enum(["event", "tournament"]),
  slug: z.string().trim().min(1).max(160),
});

export const getPublicListingRegistration = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => inputSchema.parse(data))
  .handler(({ data }): Promise<PublicListingRegistration> =>
    resolvePublicListingRegistration(data.listing_type, data.slug),
  );

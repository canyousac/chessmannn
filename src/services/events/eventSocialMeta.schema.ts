import { z } from "zod";

export const eventSocialSlugSchema = z.object({ slug: z.string().min(1).max(200) });

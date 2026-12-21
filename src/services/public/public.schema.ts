import { z } from "zod";

export const publicSlugSchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Invalid tournament slug"),
});
export type PublicSlugQuery = z.infer<typeof publicSlugSchema>;

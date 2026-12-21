// Shared validation for the registration-page branding document.
//
// Identical shape to the original event branding schema, so stored documents
// stay compatible in both directions.

import { z } from "zod";

import { sanitizeWhatsappUrl } from "@/lib/events/event-details";

const isWhatsappUrl = (value: string) => sanitizeWhatsappUrl(value) !== null;

export const brandingDocumentSchema = z.object({
  hero: z.object({
    desktop: z.string().max(2000).nullable(),
    tablet: z.string().max(2000).nullable(),
    mobile: z.string().max(2000).nullable(),
  }),
  text: z.object({
    title: z.string().max(200),
    subtitle: z.string().max(200),
    description: z.string().max(2000),
    visible: z.boolean(),
  }),
  cardIcons: z.record(z.string(), z.string().max(60)),
  gallery: z.array(z.string().max(2000)).max(50).optional(),
  social: z
    .object({
      image: z.string().max(2000).nullable(),
      title: z.string().max(200),
      description: z.string().max(2000),
      cta: z.string().max(60),
    })
    .optional(),
  details: z
    .object({
      start_time: z.string().max(20),
      duration: z.string().max(60),
      age_limit: z.string().max(60),
      languages: z.string().max(120),
      location: z.string().max(200),
      location_details: z.string().max(1000),
      maps_url: z.string().max(1000).optional(),
      about_long: z.string().max(8000),
      terms: z.string().max(20000).optional(),
      whatsapp_url: z
        .string()
        .max(500)
        .refine((value) => value.trim() === "" || isWhatsappUrl(value), {
          message: "Enter a valid WhatsApp group or community link",
        })
        .optional(),
    })
    .optional(),
  host: z
    .object({
      logo: z.string().max(2000).nullable(),
      name: z.string().max(120),
      tagline: z.string().max(200),
      instagram: z.string().max(500).optional(),
      website: z.string().max(500).optional(),
      phone: z.string().max(40).optional(),
      email: z.string().max(254).optional(),
      verified: z.boolean(),
    })
    .optional(),
});

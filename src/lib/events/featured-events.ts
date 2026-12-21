import { z } from "zod";

export const featuredSourceSchema = z.object({
  kind: z.enum(["event", "tournament"]),
  id: z.guid(),
});
export type FeaturedSource = z.infer<typeof featuredSourceSchema>;

export const createFeaturedSchema = z.object({
  source: featuredSourceSchema,
  kind: z.enum(["event", "tournament"]),
  name: z.string().trim().min(2, "Enter a name (at least 2 characters).").max(60),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
});

export const featureExistingSchema = z.object({
  source: featuredSourceSchema,
  kind: z.enum(["event", "tournament"]),
  target_id: z.guid(),
});

export interface FeaturedEvent {
  id: string;
  kind: "event" | "tournament";
  target_id: string;
  name: string;
  slug: string;
  date: string | null;
  status: string;
  available: boolean;
  registration_path?: string | null;
  banner_url?: string | null;
}

export interface FeaturedRegistrationForm {
  event_id: string | null;
  tournament_id: string | null;
  public_token: string;
  status: string;
  registration_branding?: unknown;
}

/** Only published definitions produce registration links; availability stays in the form. */
export function featuredRegistrationPath(
  item: FeaturedEvent,
  forms: FeaturedRegistrationForm[],
): string | null {
  const published = forms.filter((form) => form.status === "published");
  if (item.kind === "event") {
    return published.some((form) => form.event_id === item.target_id)
      ? `/register/event/${encodeURIComponent(item.slug)}`
      : null;
  }
  const form = published.find((entry) => entry.tournament_id === item.target_id);
  return form ? `/register/${encodeURIComponent(form.public_token)}` : null;
}

export function featuredPublicSource(
  pathname: string,
): { kind: "event" | "tournament" | "event-registration" | "registration"; key: string } | null {
  const parts = pathname.split("/").filter(Boolean);
  if ((parts[0] === "event" || parts[0] === "t") && parts[1])
    return { kind: parts[0] === "event" ? "event" : "tournament", key: parts[1] };
  if (parts[0] === "register" && parts[1] === "event" && parts[2])
    return { kind: "event-registration", key: parts[2] };
  if (parts[0] === "register" && parts[1]) return { kind: "registration", key: parts[1] };
  return null;
}

export function featuredHref(item: FeaturedEvent) {
  return `/${item.kind === "event" ? "event" : "t"}/${encodeURIComponent(item.slug)}`;
}

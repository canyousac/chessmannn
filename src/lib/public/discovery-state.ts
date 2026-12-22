import type { HomepageTournament } from "@/services/public/homepageTournaments.functions";

export type ListingKind = "event" | "tournament";
export type RegistrationKey = "open" | "closed" | "unavailable";

export function listingKind(item: HomepageTournament): ListingKind {
  return item.target_type === "event" ? "event" : "tournament";
}

export function listingStatus(item: HomepageTournament) {
  // The discovery RPC returns `target_status`; older rows used `tournament_status`.
  return item.target_status ?? item.tournament_status ?? "";
}

export function isLiveListing(item: HomepageTournament) {
  return listingStatus(item) === "running";
}

export function getRegistrationState(item: HomepageTournament): {
  key: RegistrationKey;
  label: string;
} {
  if (item.registration_available) return { key: "open", label: "Registration open" };
  if (
    ["registration", "running", "finished", "archived", "cancelled", "canceled"].includes(
      listingStatus(item),
    )
  ) {
    return { key: "closed", label: "Registration closed" };
  }
  return { key: "unavailable", label: "Registration not available" };
}

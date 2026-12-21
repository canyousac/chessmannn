import { CORNER_ART, type CornerArtEntry } from "./corner-art-manifest";

export const CORNER_ART_CATEGORIES = [
  { id: "all", label: "All Designs", count: CORNER_ART.length },
  ...["existing", "nature"].map((id) => ({
    id,
    label: id === "existing" ? "Existing Designs" : "Nature Designs",
    count: CORNER_ART.filter((art) => art.collection === id).length,
  })),
  ...Array.from(new Set(CORNER_ART.map((art) => art.category))).map((id) => ({
    id,
    label: CORNER_ART.find((art) => art.category === id)?.categoryLabel ?? id,
    count: CORNER_ART.filter((art) => art.category === id).length,
  })),
];

export function filterCornerArt(category: string, search: string): readonly CornerArtEntry[] {
  const query = search.trim().toLowerCase();
  return CORNER_ART.filter(
    (art) =>
      (category === "all" || art.collection === category || art.category === category) &&
      (!query || `${art.displayName} ${art.filename}`.toLowerCase().includes(query)),
  );
}

export function validArtOverrides(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const ids = new Set(CORNER_ART.map((art) => art.id));
  return Object.fromEntries(
    Object.entries(raw).filter(([, value]) => typeof value === "string" && ids.has(value)),
  );
}

/** Shared per-tournament colour palette for event sections (players bar, names, public field bars). */
const SECTION_COLORS = [
  "oklch(0.648 0.191 257)",
  "oklch(0.572 0.216 292)",
  "oklch(0.78 0.15 80)",
  "oklch(0.66 0.2 304)",
  "oklch(0.66 0.18 20)",
];

export function sectionColor(i: number): string {
  return SECTION_COLORS[
    ((i % SECTION_COLORS.length) + SECTION_COLORS.length) % SECTION_COLORS.length
  ];
}

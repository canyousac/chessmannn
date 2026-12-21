/**
 * Global table tokens. The public tournament Results table is the visual
 * reference; every data table (shadcn Table primitives and hand-rolled
 * <table>s) composes these so a table-wide change happens in one place.
 * Pages own columns, cell content, actions and behaviour — never these values.
 */
export const tableFrameClass = "overflow-hidden rounded-lg border border-border bg-card";
export const tableScrollClass = "w-full overflow-x-auto";
export const tableClass = "w-full border-collapse text-sm [font-variant-numeric:tabular-nums]";
export const tableHeadRowClass = "border-b border-border hover:bg-transparent";
export const tableHeadCellClass =
  "whitespace-nowrap px-4 py-2.5 text-left align-middle text-[13px] font-semibold text-muted-foreground";
export const tableRowClass =
  "border-t border-border/60 transition-colors duration-100 hover:bg-muted/40 data-[state=selected]:bg-muted/60";
export const tableCellClass = "px-4 py-2.5 align-middle";
export const tableStateCellClass = "px-4 py-6 text-center text-sm text-muted-foreground";

/** Column alignment: text/player left, numbers right, round results centered, actions right. */
export const tableAlign = {
  text: "text-left",
  numeric: "text-right tabular-nums",
  result: "text-center tabular-nums",
  actions: "text-right",
} as const;

/** Player identity: [avatar] name / secondary identifier. */
export const playerNameClass = "font-semibold text-foreground";
export const playerSecondaryClass = "block text-xs tabular-nums text-muted-foreground";

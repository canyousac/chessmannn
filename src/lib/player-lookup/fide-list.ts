// Parser for FIDE's official combined rating list (TXT, fixed width), from
// https://ratings.fide.com/download_lists.phtml. Column offsets are derived
// from the header line so small layout changes do not silently shift fields.

export interface FideListRow {
  fide_id: number;
  name: string;
  federation: string | null;
  sex: string | null;
  title: string | null;
  std_rating: number | null;
  rapid_rating: number | null;
  blitz_rating: number | null;
  birth_year: number | null;
}

const COLUMNS = {
  id: "ID Number",
  name: "Name",
  fed: "Fed",
  sex: "Sex",
  tit: "Tit",
  wtit: "WTit",
  std: "SRtng",
  rpd: "RRtng",
  blz: "BRtng",
  bday: "B-day",
} as const;

export type FideColumnLayout = Record<keyof typeof COLUMNS, [number, number]>;

export function parseFideHeader(header: string): FideColumnLayout {
  const starts: { key: keyof typeof COLUMNS; start: number }[] = [];
  for (const [key, label] of Object.entries(COLUMNS) as [keyof typeof COLUMNS, string][]) {
    // Match whole column labels (e.g. "Tit" must not match inside "WTit").
    const re = new RegExp(`(^|\\s)${label.replace(/[-]/g, "\\-")}(?=\\s|$)`);
    const m = re.exec(header);
    if (!m) throw new Error(`FIDE list header is missing column "${label}".`);
    starts.push({ key, start: m.index + m[1]!.length });
  }
  // A column ends where the next known-or-unknown column begins: use the next
  // label start among all header tokens.
  const tokenStarts = [...header.matchAll(/\S+/g)].map((m) => m.index!);
  const layout = {} as FideColumnLayout;
  for (const { key, start } of starts) {
    const next = tokenStarts.find((s) => s > start && !isInsideLabel(header, start, s));
    layout[key] = [start, next ?? header.length + 200];
  }
  return layout;
}

function isInsideLabel(header: string, start: number, pos: number): boolean {
  // "ID Number" contains a space; treat its second word as part of the label.
  return header.slice(start, pos) === "ID ";
}

function cell(line: string, [a, b]: [number, number]): string {
  return line.slice(a, b).trim();
}

function intOrNull(v: string): number | null {
  if (!/^\d+$/.test(v)) return null;
  const n = Number(v);
  return n > 0 ? n : null;
}

export function parseFideLine(line: string, layout: FideColumnLayout): FideListRow | null {
  const id = intOrNull(cell(line, layout.id));
  const name = cell(line, layout.name);
  if (id == null || !name) return null;
  const title = cell(line, layout.tit) || cell(line, layout.wtit) || null;
  const birth = intOrNull(cell(line, layout.bday));
  return {
    fide_id: id,
    name,
    federation: cell(line, layout.fed) || null,
    sex: cell(line, layout.sex) || null,
    title,
    std_rating: intOrNull(cell(line, layout.std)),
    rapid_rating: intOrNull(cell(line, layout.rpd)),
    blitz_rating: intOrNull(cell(line, layout.blz)),
    birth_year: birth != null && birth >= 1900 && birth <= 2100 ? birth : null,
  };
}

export function fideProfileUrl(id: string | number): string {
  return `https://ratings.fide.com/profile/${id}`;
}

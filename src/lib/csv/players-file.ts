// Bulk player import file reader. Excel sheets are converted to CSV text so the
// existing, tested CSV parser (`importPlayersCsv`) stays the single source of
// truth for row validation.

import { importPlayersCsv, type ParsedImport } from "@/lib/csv/players-csv";

export const IMPORT_ACCEPT =
  ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const IMPORT_TEMPLATE_CSV = [
  "name,rating,type,external_id,gender,dob,phone,email,federation,club",
  "Magnus Carlsen,2830,fide,1503014,M,1990-11-30,,,NOR,Offerspill",
  "Local Player,1200,generic,,F,2010-04-02,,,,City Club",
].join("\n");

function isExcel(file: File): boolean {
  return /\.xlsx$/i.test(file.name);
}

/** Reads a CSV or Excel roster file into validated rows plus per-line errors. */
export async function readPlayersFile(file: File): Promise<ParsedImport> {
  if (isExcel(file)) {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const first = wb.SheetNames[0];
    if (!first) return { valid: [], errors: [{ line: 0, message: "Workbook has no sheets" }] };
    const csv = XLSX.utils.sheet_to_csv(wb.Sheets[first]);
    return importPlayersCsv(csv);
  }
  return importPlayersCsv(await file.text());
}

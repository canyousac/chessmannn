import { playerDetailsFilename, type PlayerDetailsSheet } from "./player-details";

/** Prepare first; the eventual download remains synchronous for mobile browsers. */
export async function preparePlayerDetailsDownload(sheet: PlayerDetailsSheet): Promise<() => void> {
  const XLSX = await import("xlsx");
  const worksheet = XLSX.utils.aoa_to_sheet([sheet.headers, ...sheet.rows]);
  worksheet["!cols"] = sheet.headers.map((header, index) => ({
    wch: Math.min(
      45,
      Math.max(
        16,
        header.length + 2,
        ...sheet.rows.map((row) => String(row[index] ?? "").length + 2),
      ),
    ),
  }));
  worksheet["!autofilter"] = { ref: worksheet["!ref"] ?? "A1" };
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Players");
  // aoa_to_sheet stores user strings as strings, never executable formulas.
  const bytes = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
  const blob = new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const filename = playerDetailsFilename(sheet.name);
  return () => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };
}

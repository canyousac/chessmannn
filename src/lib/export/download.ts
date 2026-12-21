/**
 * Browser-only side effect. Kept isolated from the pure export builders so
 * export logic stays testable and UI-independent.
 */
import type { ExportFile } from "./tournament-export";

export function downloadExportFile(file: ExportFile): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([file.content], { type: `${file.mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

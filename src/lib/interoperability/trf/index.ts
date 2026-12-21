/**
 * FIDE TRF provider. Plain TRF for federation submission; Gambit `XX*`
 * extension lines make an export/import round trip lossless for our own data.
 */

import type {
  CanonicalTournament,
  ExportOptions,
  ExportOutcome,
  ImportOutcome,
  TournamentFormatProvider,
  ValidationReport,
} from "../common/types";
import { validateCanonical } from "../common/canonical";
import { countEntities, exportReport, importReport, validationReport } from "../common/reports";
import { serializeTrf } from "./serialize";
import { parseTrf } from "./parse";

export const trfProvider: TournamentFormatProvider = {
  format: "trf",
  label: "FIDE TRF",
  extension: "trf",
  mime: "text/plain",
  capabilities: { import: true, export: true },

  export(document: CanonicalTournament, options: ExportOptions = {}): ExportOutcome {
    const stem = options.filenameStem ?? document.tournament.slug ?? "tournament";
    const { content, issues } = serializeTrf(document);
    const files = [{ filename: `${stem}.trf`, mime: "text/plain", content }];
    return {
      files,
      report: exportReport(
        "trf",
        [...issues, ...validateCanonical(document)],
        countEntities(document),
        files,
      ),
    };
  },

  import(text: string): ImportOutcome {
    const bytes = text.length;
    const { document, issues } = parseTrf(text);
    if (!document) return { document: null, report: importReport("trf", issues, bytes) };
    const all = [...issues, ...validateCanonical(document)];
    const report = importReport("trf", all, bytes, countEntities(document));
    return { document: report.ok ? document : document, report };
  },

  validate(text: string): ValidationReport {
    const { document, issues } = parseTrf(text);
    if (!document) return validationReport("trf", issues);
    return validationReport(
      "trf",
      [...issues, ...validateCanonical(document)],
      countEntities(document),
    );
  },
};

export { serializeTrf } from "./serialize";
export { parseTrf, toResultCode } from "./parse";

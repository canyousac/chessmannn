// Bulk player import for a tournament roster: upload CSV/Excel, preview,
// review validation errors and duplicates, then confirm. Parsing and row
// validation are reused from the existing CSV import implementation.

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { downloadCsv } from "@/components/registration/hardening/downloadCsv";
import { IMPORT_ACCEPT, IMPORT_TEMPLATE_CSV, readPlayersFile } from "@/lib/csv/players-file";
import type { ParsedImport } from "@/lib/csv/players-csv";
import type { PlayerImportRow } from "@/services/player/players.schema";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Lower-cased names already on this tournament's roster. */
  existingNames: Set<string>;
  submitting?: boolean;
  onConfirm: (rows: PlayerImportRow[]) => void;
}

export function ImportPlayersDialog({
  open,
  onOpenChange,
  existingNames,
  submitting,
  onConfirm,
}: Props) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const [includeDuplicates, setIncludeDuplicates] = useState(false);

  const duplicates = (parsed?.valid ?? []).filter((r) =>
    existingNames.has(r.name.trim().toLowerCase()),
  );
  const fresh = (parsed?.valid ?? []).filter(
    (r) => !existingNames.has(r.name.trim().toLowerCase()),
  );
  const rowsToImport = includeDuplicates ? (parsed?.valid ?? []) : fresh;

  const pick = async (file: File) => {
    setFileName(file.name);
    try {
      setParsed(await readPlayersFile(file));
    } catch {
      setParsed(null);
      toast.error("Could not read that file. Use a .csv or .xlsx roster.");
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setParsed(null);
          setFileName(null);
          setIncludeDuplicates(false);
        }
        onOpenChange(o);
      }}
      title="Import players"
      className="flex max-h-[85vh] w-[min(900px,calc(100vw-2rem))] max-w-none flex-col"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="space-y-2">
          <label
            htmlFor="import-players-file"
            className="block type-subheadline font-medium text-foreground"
          >
            Roster file
          </label>
          <input
            id="import-players-file"
            type="file"
            accept={IMPORT_ACCEPT}
            className="border-hairline bg-surface-1 w-full rounded-lg border px-3 py-2 type-subheadline"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void pick(f);
            }}
          />
          <p className="text-muted-foreground type-caption-1">
            Accepted formats: .csv, .xlsx · Required column: name · Optional: rating, type,
            external_id, gender, dob, phone, email, federation, club
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="press h-8 px-3 type-footnote"
            onClick={() => downloadCsv(IMPORT_TEMPLATE_CSV, "players-template.csv")}
          >
            Download template
          </Button>
        </div>

        {parsed ? (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
            <p className="type-subheadline">
              <span className="font-medium">{fileName}</span> — {parsed.valid.length} valid row(s),{" "}
              {parsed.errors.length} error(s), {duplicates.length} already on the roster.
            </p>

            {parsed.errors.length > 0 ? (
              <div className="border-destructive/40 bg-destructive/10 rounded-lg border p-3 type-caption-1">
                <p className="mb-1 font-medium">Rows that will be skipped</p>
                <ul className="space-y-0.5">
                  {parsed.errors.slice(0, 8).map((err) => (
                    <li key={`${err.line}-${err.message}`}>
                      Line {err.line}: {err.message}
                    </li>
                  ))}
                  {parsed.errors.length > 8 ? <li>…and {parsed.errors.length - 8} more</li> : null}
                </ul>
              </div>
            ) : null}

            {duplicates.length > 0 ? (
              <label className="flex items-center gap-2 type-subheadline">
                <input
                  type="checkbox"
                  checked={includeDuplicates}
                  onChange={(e) => setIncludeDuplicates(e.target.checked)}
                />
                Import {duplicates.length} name(s) that already exist on this roster
              </label>
            ) : null}

            {parsed.valid.length > 0 ? (
              <div className="border-hairline overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead className="w-24 text-right">Rating</TableHead>
                      <TableHead className="w-24">Type</TableHead>
                      <TableHead className="w-32">Club</TableHead>
                      <TableHead className="w-28">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {parsed.valid.slice(0, 50).map((r, i) => {
                      const dup = existingNames.has(r.name.trim().toLowerCase());
                      return (
                        <TableRow key={`${r.name}-${i}`}>
                          <TableCell className="truncate">{r.name}</TableCell>
                          <TableCell className="text-right tabular-nums">{r.rating}</TableCell>
                          <TableCell>{r.player_type}</TableCell>
                          <TableCell className="truncate">{r.club_name ?? "—"}</TableCell>
                          <TableCell className="text-muted-foreground type-caption-1">
                            {dup ? (includeDuplicates ? "Duplicate" : "Skipped") : "New"}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            ) : null}
            {parsed.valid.length > 50 ? (
              <p className="text-muted-foreground type-caption-1">
                Showing the first 50 of {parsed.valid.length} rows.
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={rowsToImport.length === 0 || submitting}
            onClick={() => onConfirm(rowsToImport)}
          >
            {submitting ? "Importing…" : `Import ${rowsToImport.length} player(s)`}
          </Button>
        </div>
      </div>
    </ResponsiveDialog>
  );
}

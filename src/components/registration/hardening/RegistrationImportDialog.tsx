// Phase 2.6 — CSV registration import (organizer).
//
// Upload → preview → validate → import. Every decision shown here comes from
// the pure engine in `@/lib/registration/import-csv`; this component parses
// nothing and validates nothing itself. The server re-parses the same file on
// commit, so the preview is advisory only and rows cannot be smuggled in.

import { useMutation } from "@tanstack/react-query";
import { toastError } from "@/lib/errors/toast";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  IMPORT_ROW_STATUS_LABELS,
  MAX_IMPORT_ROWS,
  importReportCsv,
  type ImportPreview,
} from "@/lib/registration/import-csv";
import { MAX_CSV_BYTES } from "@/services/registration/registrationHardening.schema";
import {
  importRegistrations,
  previewRegistrationImport,
  type ImportCommitResult,
} from "@/services/registration/registrationHardening.functions";

import { downloadCsv } from "./downloadCsv";

export interface RegistrationImportDialogProps {
  tournamentId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void | Promise<void>;
}

export function RegistrationImportDialog({
  tournamentId,
  open,
  onOpenChange,
  onImported,
}: RegistrationImportDialogProps) {
  const previewFn = useServerFn(previewRegistrationImport);
  const commitFn = useServerFn(importRegistrations);
  const inputRef = useRef<HTMLInputElement>(null);

  const [fileName, setFileName] = useState<string | null>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [result, setResult] = useState<ImportCommitResult | null>(null);

  const reset = () => {
    setFileName(null);
    setCsv(null);
    setPreview(null);
    setIncludeDuplicates(false);
    setResult(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const previewMutation = useMutation({
    mutationFn: (text: string) => previewFn({ data: { tournament_id: tournamentId, csv: text } }),
    onSuccess: (data) => setPreview(data.preview),
    onError: (error: unknown) => toastError(error, "The file could not be read."),
  });

  const commitMutation = useMutation({
    mutationFn: (text: string) =>
      commitFn({
        data: {
          tournament_id: tournamentId,
          csv: text,
          include_duplicates: includeDuplicates,
        },
      }),
    onSuccess: async (data) => {
      setResult(data);
      setPreview(data.preview);
      toast.success(
        `${data.imported} imported` +
          (data.waitlisted > 0 ? ` · ${data.waitlisted} waitlisted` : "") +
          (data.skipped > 0 ? ` · ${data.skipped} skipped` : ""),
      );
      await onImported();
    },
    onError: (error: unknown) => toastError(error, "The import could not be completed."),
  });

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_CSV_BYTES) {
      toast.error("The file is larger than 2 MB. Split it and import in batches.");
      return;
    }
    const text = await file.text();
    setFileName(file.name);
    setCsv(text);
    setPreview(null);
    setResult(null);
    previewMutation.mutate(text);
  };

  const summary = preview?.summary ?? null;
  const importable =
    (summary?.valid ?? 0) + (includeDuplicates ? (summary?.duplicateExisting ?? 0) : 0);
  const pending = previewMutation.isPending || commitMutation.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="w-[min(900px,calc(100vw-2rem))] max-w-none">
        <DialogHeader>
          <DialogTitle>Import registrations from CSV</DialogTitle>
          <DialogDescription>
            The first row must contain column headings. Up to {MAX_IMPORT_ROWS.toLocaleString()}{" "}
            rows per file. Nothing is saved until you confirm the import.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="registration-import-file">CSV file</Label>
            <Input
              id="registration-import-file"
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              className="min-h-11"
              disabled={pending}
              onChange={(event) => void pickFile(event.target.files?.[0])}
            />
            {fileName !== null ? (
              <p className="text-muted-foreground type-subheadline">{fileName}</p>
            ) : null}
          </div>

          {previewMutation.isPending ? (
            <p className="type-subheadline" aria-live="polite">
              Checking the file…
            </p>
          ) : null}

          {preview?.fatal !== null && preview?.fatal !== undefined ? (
            <Alert variant="destructive">
              <AlertTitle>This file cannot be imported</AlertTitle>
              <AlertDescription>{preview.fatal}</AlertDescription>
            </Alert>
          ) : null}

          {preview !== null && summary !== null && preview.fatal === null ? (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2" aria-live="polite">
                <Badge variant="secondary">{summary.total} rows</Badge>
                <Badge variant="secondary">{summary.valid} ready</Badge>
                {summary.invalid > 0 ? (
                  <Badge variant="destructive">{summary.invalid} with errors</Badge>
                ) : null}
                {summary.duplicateInFile > 0 ? (
                  <Badge variant="outline">{summary.duplicateInFile} duplicated in file</Badge>
                ) : null}
                {summary.duplicateExisting > 0 ? (
                  <Badge variant="outline">{summary.duplicateExisting} already registered</Badge>
                ) : null}
              </div>

              {preview.missingRequired.length > 0 ? (
                <Alert variant="destructive">
                  <AlertTitle>Required columns are missing</AlertTitle>
                  <AlertDescription>{preview.missingRequired.join(", ")}</AlertDescription>
                </Alert>
              ) : null}

              {preview.unmappedHeaders.length > 0 ? (
                <Alert>
                  <AlertTitle>Ignored columns</AlertTitle>
                  <AlertDescription>
                    These headings do not match a field on this form and will be ignored:{" "}
                    {preview.unmappedHeaders.join(", ")}
                  </AlertDescription>
                </Alert>
              ) : null}

              <div className="max-h-72 overflow-auto rounded-lg border">
                <Table>
                  <caption className="sr-only">
                    Import preview, one row per line in the file
                  </caption>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">Line</TableHead>
                      <TableHead scope="col">Name</TableHead>
                      <TableHead scope="col">Email</TableHead>
                      <TableHead scope="col">Status</TableHead>
                      <TableHead scope="col">Notes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.rows.slice(0, 200).map((row) => (
                      <TableRow key={row.line}>
                        <TableCell className="tabular-nums">{row.line}</TableCell>
                        <TableCell>{row.projection.fullName || "—"}</TableCell>
                        <TableCell>{row.projection.email ?? "—"}</TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              row.status === "valid"
                                ? "secondary"
                                : row.status === "invalid"
                                  ? "destructive"
                                  : "outline"
                            }
                          >
                            {IMPORT_ROW_STATUS_LABELS[row.status]}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-muted-foreground type-subheadline">
                          {row.issues.length > 0
                            ? row.issues
                                .map((issue) =>
                                  issue.column === null
                                    ? issue.message
                                    : `${issue.column}: ${issue.message}`,
                                )
                                .join(" · ")
                            : (row.duplicate?.reason ?? "—")}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {preview.rows.length > 200 ? (
                <p className="text-muted-foreground type-subheadline">
                  Showing the first 200 rows. The import report covers every row.
                </p>
              ) : null}

              {summary.duplicateExisting > 0 ? (
                <div className="flex items-start gap-2">
                  <Checkbox
                    id="registration-import-duplicates"
                    checked={includeDuplicates}
                    disabled={pending}
                    onCheckedChange={(checked) => setIncludeDuplicates(checked === true)}
                  />
                  <Label
                    htmlFor="registration-import-duplicates"
                    className="type-subheadline font-normal leading-snug"
                  >
                    Import rows that match an existing registration anyway. They arrive flagged as
                    possible duplicates for review.
                  </Label>
                </div>
              ) : null}
            </div>
          ) : null}

          {result !== null ? (
            <Alert>
              <AlertTitle>Import finished</AlertTitle>
              <AlertDescription>
                {result.imported} imported, {result.waitlisted} waitlisted, {result.skipped}{" "}
                skipped.
              </AlertDescription>
            </Alert>
          ) : null}
        </DialogBody>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={preview === null}
            onClick={() => {
              if (preview !== null) {
                downloadCsv(importReportCsv(preview), "registration-import-report.csv");
              }
            }}
          >
            Download import report
          </Button>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              onClick={() => {
                reset();
                onOpenChange(false);
              }}
            >
              Close
            </Button>
            <Button
              type="button"
              className="min-h-11"
              disabled={
                pending ||
                csv === null ||
                preview === null ||
                preview.fatal !== null ||
                preview.missingRequired.length > 0 ||
                importable === 0 ||
                result !== null
              }
              onClick={() => {
                if (csv !== null) commitMutation.mutate(csv);
              }}
            >
              {commitMutation.isPending ? "Importing…" : `Import ${importable} registrations`}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

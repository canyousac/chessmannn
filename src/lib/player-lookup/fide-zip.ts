// Streaming parser for the FIDE rating list ZIP. Runs in the admin's browser:
// the 318 MB text file is never fully held in memory — fflate inflates it in
// chunks, lines are parsed as they arrive, and parsed rows are handed to the
// caller in batches for upload. Also runs under Node for tests (Blob.stream).

import { Unzip, UnzipInflate } from "fflate";
import { parseFideHeader, parseFideLine, type FideListRow } from "./fide-list";
import { FIDE_IMPORT_BATCH_SIZE, FIDE_IMPORT_MAX_TXT_BYTES } from "./fide-import";

export interface FideZipParseResult {
  rowsSent: number;
  /** Malformed lines (no valid ID or name). */
  rowsRejected: number;
  /** Valid rows excluded by `filter` (e.g. non-Indian players); never uploaded. */
  rowsFiltered: number;
}

export interface FideZipParseOptions {
  /** Test hook: override the decompressed-size cap (ZIP-bomb protection). */
  maxTxtBytes?: number;
  batchSize?: number;
  /** Maximum concurrent onBatch calls (default 4). */
  maxInFlight?: number;
  onBytesRead?: (bytesRead: number) => void;
  /** Rows returning false are counted in rowsFiltered and never passed to onBatch. */
  filter?: (row: FideListRow) => boolean;
}

/**
 * Decompresses and parses `file` (the FIDE list ZIP), invoking `onBatch` with
 * up to `batchSize` parsed rows at a time and awaiting it before continuing.
 * Throws on invalid archives, a missing/misnamed TXT entry, a bad header, or
 * when the decompressed size exceeds the cap.
 */
export async function parseFideZip(
  file: Blob,
  onBatch: (rows: FideListRow[]) => Promise<void>,
  options: FideZipParseOptions = {},
): Promise<FideZipParseResult> {
  const maxTxtBytes = options.maxTxtBytes ?? FIDE_IMPORT_MAX_TXT_BYTES;
  const batchSize = options.batchSize ?? FIDE_IMPORT_BATCH_SIZE;

  let failure: Error | null = null;
  let txtEntries = 0;
  let decompressed = 0;
  let rowsSent = 0;
  let rowsRejected = 0;
  let rowsFiltered = 0;
  const filter = options.filter;
  let headerParsed = false;
  let layout: ReturnType<typeof parseFideHeader> | null = null;
  let carry = "";
  let batch: FideListRow[] = [];
  // Uploads still in flight; settled promises remove themselves.
  const inFlight = new Set<Promise<void>>();
  const maxInFlight = options.maxInFlight ?? 4;
  const decoder = new TextDecoder();

  const fail = (message: string) => {
    if (!failure) failure = new Error(message);
  };

  const handleLine = (line: string) => {
    if (failure) return;
    const trimmed = line.trim();
    if (!trimmed) return;
    if (!headerParsed) {
      try {
        layout = parseFideHeader(trimmed);
        headerParsed = true;
      } catch (error) {
        fail(
          error instanceof Error
            ? `This does not look like the FIDE rating list: ${error.message}`
            : "This does not look like the FIDE rating list.",
        );
      }
      return;
    }
    const row = parseFideLine(trimmed, layout!);
    if (!row) {
      rowsRejected += 1;
      return;
    }
    if (filter && !filter(row)) {
      rowsFiltered += 1;
      return;
    }
    batch.push(row);
    if (batch.length >= batchSize) {
      const ready = batch;
      batch = [];
      const upload: Promise<void> = onBatch(ready)
        .then(
          () => {
            rowsSent += ready.length;
          },
          (error: unknown) => {
            // A failed upload must fail the whole import, never be swallowed.
            fail(error instanceof Error ? error.message : "Uploading a batch failed.");
          },
        )
        .finally(() => {
          inFlight.delete(upload);
        });
      inFlight.add(upload);
    }
  };

  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.onfile = (entry) => {
    if (failure) return;
    if (!entry.name.toLowerCase().endsWith(".txt")) {
      // The official ZIP contains exactly one TXT; anything else is ignored.
      return;
    }
    txtEntries += 1;
    if (txtEntries > 1) {
      fail("The archive contains more than one TXT file; expected the single FIDE rating list.");
      return;
    }
    entry.ondata = (err, chunk, final) => {
      if (failure) return;
      if (err) {
        fail(`Could not decompress the archive: ${err.message}`);
        return;
      }
      decompressed += chunk.length;
      if (decompressed > maxTxtBytes) {
        fail("The decompressed file is far larger than the FIDE rating list; import aborted.");
        return;
      }
      carry += decoder.decode(chunk, { stream: !final });
      let newline = carry.indexOf("\n");
      while (newline >= 0) {
        handleLine(carry.slice(0, newline));
        carry = carry.slice(newline + 1);
        newline = carry.indexOf("\n");
      }
      if (final) {
        if (carry.trim()) handleLine(carry);
        carry = "";
      }
    };
    entry.start();
  };

  const reader = file.stream().getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (failure) break;
      options.onBytesRead?.(value.length);
      try {
        unzip.push(value, false);
      } catch (error) {
        fail(
          error instanceof Error ? `Invalid ZIP archive: ${error.message}` : "Invalid ZIP archive.",
        );
        break;
      }
      // Bound in-flight uploads so a slow network cannot pile up batches.
      while (inFlight.size >= maxInFlight && !failure) await Promise.race(inFlight);
    }
    if (!failure) {
      try {
        unzip.push(new Uint8Array(0), true);
      } catch (error) {
        fail(
          error instanceof Error ? `Invalid ZIP archive: ${error.message}` : "Invalid ZIP archive.",
        );
      }
    }
  } finally {
    reader.releaseLock();
  }

  await Promise.allSettled([...inFlight]);
  // `failure` may be set asynchronously by a rejected batch upload.
  const failed = failure as Error | null;
  if (failed) throw failed;
  if (txtEntries === 0) {
    throw new Error("No TXT file found in the archive; expected the FIDE rating list TXT.");
  }
  if (!headerParsed) {
    throw new Error("The TXT file is empty or its header row is missing.");
  }
  if (batch.length > 0) {
    await onBatch(batch);
    rowsSent += batch.length;
    batch = [];
  }
  return { rowsSent, rowsRejected, rowsFiltered };
}

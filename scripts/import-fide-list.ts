#!/usr/bin/env bun
// Loads FIDE's official combined rating list into public.fide_rating_list.
//
// 1. Download "Combined list STD, BLZ, RPD — TXT format" from
//    https://ratings.fide.com/download_lists.phtml (players_list.zip).
// 2. Run (server credentials only; never commit them):
//    SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//      bun scripts/import-fide-list.ts ./players_list.zip 2026-10-01
//
// Accepts the .zip (needs the `unzip` CLI) or the extracted .txt. Re-running
// upserts by FIDE ID, so monthly refreshes are idempotent.

import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import {
  parseFideHeader,
  parseFideLine,
  type FideListRow,
} from "../src/lib/player-lookup/fide-list";

const BATCH = 2000;

async function main() {
  const [file, period] = process.argv.slice(2);
  if (!file || !period || !/^\d{4}-\d{2}-\d{2}$/.test(period)) {
    console.error("Usage: bun scripts/import-fide-list.ts <players_list.zip|.txt> <YYYY-MM-DD>");
    process.exit(1);
  }
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.");
    process.exit(1);
  }
  const supabase = createClient(url, key, { auth: { persistSession: false } });

  let input: Readable;
  if (file.endsWith(".zip")) {
    input = spawn("unzip", ["-p", file], { stdio: ["ignore", "pipe", "inherit"] }).stdout;
  } else {
    input = createReadStream(file);
  }
  const rl = createInterface({ input, crlfDelay: Infinity });

  let layout: ReturnType<typeof parseFideHeader> | null = null;
  let batch: (FideListRow & { list_period: string })[] = [];
  let total = 0;
  const flush = async () => {
    if (batch.length === 0) return;
    const { error } = await supabase
      .from("fide_rating_list")
      .upsert(batch, { onConflict: "fide_id" });
    if (error) throw new Error(`Upsert failed after ${total} rows: ${error.message}`);
    total += batch.length;
    batch = [];
    process.stdout.write(`\rImported ${total} players`);
  };

  for await (const line of rl) {
    if (!layout) {
      layout = parseFideHeader(line);
      continue;
    }
    const row = parseFideLine(line, layout);
    if (row) batch.push({ ...row, list_period: period });
    if (batch.length >= BATCH) await flush();
  }
  await flush();
  console.log(`\nDone: ${total} players (list period ${period}).`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

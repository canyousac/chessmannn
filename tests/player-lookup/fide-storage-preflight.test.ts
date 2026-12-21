import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import {
  DB_QUOTA_BYTES,
  canActivateWithinQuota,
  estimateFideImportStorage,
  estimateFideRows,
  readZipTxtSize,
  safeLimitBytes,
} from "@/lib/player-lookup/fide-import";

const MB = 1024 * 1024;
const report = (databaseBytes: number) => ({
  databaseBytes,
  liveBytes: 0,
  stagingBytes: 0,
  liveRows: 0,
});

describe("FIDE storage preflight", () => {
  it("uses the 500 MB Free quota with a 450 MB safe limit", () => {
    expect(DB_QUOTA_BYTES).toBe(500 * MB);
    expect(safeLimitBytes()).toBe(450 * MB);
  });

  it("blocks a full ~2M-player list on a 41 MB Free database", () => {
    const est = estimateFideImportStorage(report(41 * MB), 2_000_000);
    expect(est.verdict).toBe("over_quota");
    expect(est.peakBytes!).toBeGreaterThan(500 * MB);
  });

  it("allows a small list that stays under the safe limit", () => {
    expect(estimateFideImportStorage(report(41 * MB), 200_000).verdict).toBe("ok");
  });

  it("reports unknown (needs confirmation) when size cannot be measured", () => {
    expect(estimateFideImportStorage(null, 200_000).verdict).toBe("unknown");
  });

  it("refuses activation that would cross the safe limit", () => {
    expect(canActivateWithinQuota(300 * MB, 1_000_000)).not.toBeNull();
    expect(canActivateWithinQuota(60 * MB, 200_000)).toBeNull();
  });

  it("estimates rows from the TXT size, else from the ZIP size", () => {
    expect(estimateFideRows({ txtBytes: 160_000, zipBytes: 1 })).toBe(1000);
    expect(estimateFideRows({ txtBytes: null, zipBytes: 160_000 })).toBe(7600);
  });

  it("reads the TXT uncompressed size from the ZIP directory", async () => {
    const text = "x".repeat(12345);
    const zip = zipSync({ "players_list_foa.txt": strToU8(text) });
    expect(await readZipTxtSize(new Blob([zip]))).toBe(12345);
  });
});

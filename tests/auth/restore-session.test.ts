import { afterEach, describe, expect, it, vi } from "vitest";
import { restoreSession } from "@/lib/auth/restore-session";

afterEach(() => vi.restoreAllMocks());
describe("session restoration", () => {
  it("recovers a temporary read without discarding the session", async () => {
    const session = { session: { user: { id: "test-user" } } };
    const read = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ data: session, error: null });
    const wait = vi.fn().mockResolvedValue(undefined);
    expect(await restoreSession(read, wait)).toEqual(session);
    expect(read).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledTimes(1);
  });
  it("surfaces exhausted restoration rather than treating it as signed out", async () => {
    const error = new TypeError("Failed to fetch");
    const read = vi.fn().mockResolvedValue({ data: { session: null }, error });
    await expect(restoreSession(read, async () => {})).rejects.toBe(error);
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("does not retry permission failure", async () => {
    const error = { status: 403 };
    const read = vi.fn().mockResolvedValue({ data: { session: null }, error });
    await expect(restoreSession(read, async () => {})).rejects.toBe(error);
    expect(read).toHaveBeenCalledTimes(1);
  });
  it("returns an actually missing session without manufacturing a session", async () => {
    const read = vi.fn().mockResolvedValue({ data: { session: null }, error: null });
    expect(await restoreSession(read)).toEqual({ session: null });
    expect(read).toHaveBeenCalledTimes(1);
  });
});

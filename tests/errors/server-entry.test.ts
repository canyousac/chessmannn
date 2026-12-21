import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});
it("does not cache a rejected server bootstrap forever", async () => {
  vi.resetModules();
  vi.doMock("@/lib/env-alias", () => ({}));
  vi.doMock("@/lib/error-capture", () => ({ consumeLastCapturedError: () => undefined }));
  vi.doMock("@/lib/error-page", () => ({ renderErrorPage: () => "Retry" }));
  let attempts = 0;
  vi.doMock("@tanstack/react-start/server-entry", () => {
    attempts++;
    throw new Error("bootstrap failed");
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { default: server } = await import("@/server");
  expect((await server.fetch(new Request("https://example.test/"), {}, {})).status).toBe(500);
  expect((await server.fetch(new Request("https://example.test/"), {}, {})).status).toBe(500);
  expect(attempts).toBe(2);
});

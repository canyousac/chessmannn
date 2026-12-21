// Phase 5 — canonical application origin resolution for Cashfree URLs.
//
// APP_BASE_URL is an optional override: when unset, the origin comes from the
// trusted incoming server request (forwarded host/proto), never from anything
// the browser can supply. No network, no Supabase, no real credential.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requestHeaders = new Map<string, string>();
let requestUrl: string | null = null;

vi.mock("@tanstack/react-start/server", () => ({
  getRequestHeader: (name: string) => requestHeaders.get(name.toLowerCase()),
  getRequestUrl: () => {
    if (!requestUrl) throw new Error("no request context");
    return new URL(requestUrl);
  },
}));

import { resolveAppBaseUrl, resolveRequestOrigin } from "@/lib/notifications/app-base-url.server";
import {
  buildCashfreeNotifyUrl,
  buildCashfreeReturnUrl,
} from "@/services/payment/cashfreeGateway.server";
import { CASHFREE_WEBHOOK_PATH } from "@/lib/payment/cashfree/webhook";

const ENV_KEYS = [
  "APP_BASE_URL",
  "VITE_APP_BASE_URL",
  "VERCEL_PROJECT_PRODUCTION_URL",
  "VERCEL_URL",
];
const saved: Record<string, string | undefined> = {};

function setRequest(headers: Record<string, string>, url: string | null = null) {
  requestHeaders.clear();
  for (const [k, v] of Object.entries(headers)) requestHeaders.set(k.toLowerCase(), v);
  requestUrl = url;
}

beforeEach(() => {
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  setRequest({});
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  setRequest({});
});

describe("application origin resolution", () => {
  it("uses the explicit APP_BASE_URL when configured", () => {
    process.env["APP_BASE_URL"] = "https://chessmanager.in/";
    setRequest({ host: "someone-else.example", "x-forwarded-proto": "https" });
    expect(resolveAppBaseUrl()).toBe("https://chessmanager.in");
  });

  it("derives the origin from the trusted request when APP_BASE_URL is unset", () => {
    setRequest({
      "x-forwarded-host": "prod-perfection-bot.vercel.app",
      "x-forwarded-proto": "https",
    });
    expect(resolveAppBaseUrl()).toBe("https://prod-perfection-bot.vercel.app");
  });

  it("works for the current Lovable deployment host without configuration", () => {
    setRequest({ host: "id-preview--abc.lovable.app", "x-forwarded-proto": "https" });
    expect(resolveAppBaseUrl()).toBe("https://id-preview--abc.lovable.app");
  });

  it("falls back to the request URL when forwarded headers are absent", () => {
    setRequest({}, "https://chess.example.org/status/tok");
    expect(resolveRequestOrigin()).toBe("https://chess.example.org");
  });

  it("rejects an http origin instead of degrading the scheme", () => {
    setRequest({ host: "localhost:8080", "x-forwarded-proto": "http" });
    expect(resolveRequestOrigin()).toBeNull();
    expect(resolveAppBaseUrl()).toBeNull();
  });

  it("ignores browser-supplied origins (referer, query, origin header)", () => {
    setRequest({
      referer: "https://attacker.example/x",
      origin: "https://attacker.example",
      "x-original-url": "https://attacker.example",
    });
    expect(resolveRequestOrigin()).toBeNull();
  });

  it("rejects a structurally invalid or multi-value host", () => {
    setRequest({ host: "evil host/../", "x-forwarded-proto": "https" });
    expect(resolveRequestOrigin()).toBeNull();
    setRequest({
      "x-forwarded-host": "good.example, attacker.example",
      "x-forwarded-proto": "https",
    });
    expect(resolveRequestOrigin()).toBe("https://good.example");
  });

  it("returns null when there is no request context at all", () => {
    setRequest({});
    expect(resolveRequestOrigin()).toBeNull();
  });
});

describe("Cashfree URLs from the resolved origin", () => {
  it("builds return and notify URLs from the same request-derived origin", () => {
    setRequest({
      "x-forwarded-host": "prod-perfection-bot.vercel.app",
      "x-forwarded-proto": "https",
    });
    expect(buildCashfreeReturnUrl("tok_abc")).toBe(
      "https://prod-perfection-bot.vercel.app/status/tok_abc?payment=cashfree",
    );
    expect(buildCashfreeNotifyUrl()).toBe(
      `https://prod-perfection-bot.vercel.app${CASHFREE_WEBHOOK_PATH}`,
    );
  });

  it("prefers the explicit override for both URLs", () => {
    process.env["APP_BASE_URL"] = "https://chessmanager.in";
    setRequest({ host: "attacker.example", "x-forwarded-proto": "https" });
    expect(buildCashfreeReturnUrl("tok_abc")).toBe(
      "https://chessmanager.in/status/tok_abc?payment=cashfree",
    );
    expect(buildCashfreeNotifyUrl()).toBe(`https://chessmanager.in${CASHFREE_WEBHOOK_PATH}`);
  });

  it("fails closed when the origin cannot be determined safely", () => {
    setRequest({ host: "localhost:8080", "x-forwarded-proto": "http" });
    expect(() => buildCashfreeReturnUrl("tok_abc")).toThrow(/return URL/i);
    expect(buildCashfreeNotifyUrl()).toBeNull();
  });

  it("keeps Cashfree credentials out of client code", () => {
    const source = readFileSync("src/lib/notifications/app-base-url.server.ts", "utf8");
    expect(source).not.toMatch(/CASHFREE_(APP_ID|SECRET_KEY|WEBHOOK_SECRET)/);
    expect(source).not.toMatch(/prod-perfection-bot\.vercel\.app/);
  });
});

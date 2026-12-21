import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  GENERIC_AUTH_ERROR,
  USERNAME_TAKEN_ERROR,
  isEmailIdentifier,
  isValidUsername,
  normalizeUsername,
  usernameError,
} from "@/lib/auth/username";
import { greetingForHour, localGreeting } from "@/lib/auth/greeting";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const authPage = read("src/routes/auth.tsx");
const authFns = read("src/services/auth/auth.functions.ts");
const authServer = read("src/services/auth/auth.server.ts");
const migration = read("db/migrations/20260859000000_profile_username.sql");

describe("identifier classification (A, B, F)", () => {
  it("detects email identifiers deterministically", () => {
    expect(isEmailIdentifier("john@example.com")).toBe(true);
    expect(isEmailIdentifier(" john@example.com ")).toBe(true);
    expect(isEmailIdentifier("johnsmith")).toBe(false);
    expect(isEmailIdentifier("john@example")).toBe(false);
  });

  it("routes emails straight to the password grant and usernames through resolution", () => {
    expect(authFns).toContain("isEmailIdentifier(data.identifier)");
    expect(authFns).toContain("emailForUsername(normalizeUsername(data.identifier))");
    // Email login path is unchanged for accounts that have no username.
    expect(authFns).toContain("signInWithPassword");
  });
});

describe("username normalization + validation (C, E)", () => {
  it("is case-insensitive", () => {
    expect(normalizeUsername("Siva123")).toBe("siva123");
    expect(normalizeUsername("  SIVA123 ")).toBe(normalizeUsername("siva123"));
  });

  it("accepts valid usernames", () => {
    for (const value of ["siva", "siva123", "chess_player", "vishalacademy"]) {
      expect(isValidUsername(value)).toBe(true);
      expect(usernameError(value)).toBeNull();
    }
  });

  it("rejects invalid usernames", () => {
    for (const value of ["si", "siva player", "siva@123", "siva-player", "", "a".repeat(31)]) {
      expect(isValidUsername(value)).toBe(false);
      expect(usernameError(value)).toBeTruthy();
    }
  });
});

describe("account enumeration safety (G, H, I, J)", () => {
  it("uses one generic error for every sign-in failure", () => {
    expect(GENERIC_AUTH_ERROR).toBe("Invalid username/email or password.");
    const failures = authFns.match(/throw serverError\(GENERIC_AUTH_ERROR/g) ?? [];
    expect(failures.length).toBeGreaterThanOrEqual(3);
    expect(authFns).not.toMatch(/no such (user|username)/i);
  });

  it("never returns an email address to the browser", () => {
    expect(authFns).toContain("accessToken: result.session.access_token");
    expect(authFns).not.toMatch(/return\s*{[^}]*email/);
    // The client only ever sends an identifier; it never asks for an email.
    expect(authPage).not.toMatch(/email_for_username/);
  });

  it("keeps username -> email resolution service-role only", () => {
    expect(migration).toContain(
      "revoke all on function public.email_for_username(text) from anon, authenticated;",
    );
    expect(migration).toContain(
      "grant execute on function public.email_for_username(text) to service_role;",
    );
  });

  it("keeps the service-role client out of browser code", () => {
    expect(authServer).toContain('await import("@/integrations/supabase/client.server")');
    expect(authPage).not.toContain("client.server");
    expect(authPage).not.toContain("SERVICE_ROLE");
  });
});

describe("uniqueness + race conditions (D, L)", () => {
  it("enforces uniqueness in the database, case-insensitively", () => {
    expect(migration).toContain("create unique index if not exists profiles_username_lower_key");
    expect(migration).toContain("on public.profiles (lower(username))");
  });

  it("maps a unique-violation to the taken message", () => {
    expect(USERNAME_TAKEN_ERROR).toBe("Username is already taken.");
    expect(authFns).toContain('error.code === "23505"');
    expect(authFns).toContain("USERNAME_TAKEN_ERROR");
  });

  it("enforces the format in the database as well as the UI", () => {
    expect(migration).toContain("profiles_username_format");
    expect(migration).toContain("^[a-z0-9_]{3,30}$");
  });
});

describe("additive, backwards-compatible schema (F, 13)", () => {
  it("adds a nullable username column and touches nothing else", () => {
    expect(migration).toContain("add column if not exists username text");
    expect(migration).not.toMatch(/drop table/);
    expect(migration).not.toMatch(/registration_payments|registrations|tournaments/);
    expect(migration).not.toMatch(/not null.*username/i);
  });

  it("lets a caller only claim their own username", () => {
    expect(migration).toContain("_uid uuid := auth.uid()");
    expect(migration).toContain(
      "grant execute on function public.set_my_username(text) to authenticated",
    );
  });
});

describe("signup wiring (K)", () => {
  it("collects a username, validates it, then claims it after signup", () => {
    expect(authPage).toContain('autoComplete="username"');
    expect(authPage).toContain('autoComplete="email"');
    expect(authPage).toContain('"current-password" : "new-password"');
    expect(authPage).toContain("supabase.auth.signUp");
    expect(authPage.indexOf("supabase.auth.signUp")).toBeLessThan(
      authPage.indexOf("await claim({ data: { username } })"),
    );
  });

  it("validates on blur/submit instead of on every keystroke", () => {
    expect(authPage).toContain("onBlur={() => void onUsernameBlur()}");
    expect(authPage).not.toMatch(/onChange=\{[^}]*checkUsername/);
  });
});

describe("time-based greeting (M)", () => {
  it("maps local hours to greetings", () => {
    expect(greetingForHour(8)).toBe("Good morning 👋");
    expect(greetingForHour(13)).toBe("Good afternoon 👋");
    expect(greetingForHour(19)).toBe("Good evening 👋");
    expect(greetingForHour(23)).toBe("Welcome 👋");
    expect(greetingForHour(3)).toBe("Welcome 👋");
  });

  it("uses local browser time, not server time", () => {
    const d = new Date();
    d.setHours(9, 0, 0, 0);
    expect(localGreeting(d)).toBe("Good morning 👋");
    expect(authPage).toContain("localGreeting()");
    expect(authPage).not.toMatch(/toUTCString|getUTCHours/);
  });
});

describe("layout (N, O, P, Q)", () => {
  it("uses a split-screen layout with the brand side and the form side", () => {
    expect(authPage).toContain("lg:grid-cols-");
    expect(authPage).toContain("ChessManagerLogo");
    expect(authPage).toContain("chessmanager-hero-illustration.svg");
    expect(authPage.indexOf("<aside")).toBeLessThan(authPage.indexOf("<section"));
  });

  it("keeps the form first on narrow screens", () => {
    expect(authPage).toMatch(/order-1[^"]*lg:order-2/);
    expect(authPage).toMatch(/order-2[^"]*lg:order-1/);
  });

  it("switches heading and CTA between sign in and sign up", () => {
    expect(authPage).toContain('"Welcome back" : "Create your account"');
    expect(authPage).toContain("Don't have an account?");
    expect(authPage).toContain("Already have an account?");
  });

  it("keeps the existing ChessManager wordmark untouched", () => {
    const brand = read("src/components/brand/ChessManagerBrand.tsx");
    expect(brand).toMatch(/>\s*CHESS\s*</);
    expect(brand).toMatch(/>\s*MANAGER\s*</);
  });

  it("shows the form immediately with only button loading state", () => {
    expect(authPage).toContain("disabled={loading}");
    expect(authPage).not.toMatch(/Skeleton/);
  });
});

describe("preserved auth behavior (9)", () => {
  it("keeps redirect handling and Supabase session management", () => {
    expect(authPage).toContain('redirect ?? "/workspace/tournaments"');
    expect(authPage).toContain("supabase.auth.setSession");
    expect(authPage).not.toMatch(/console\.log\([^)]*password/);
  });
});

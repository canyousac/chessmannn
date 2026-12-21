// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanRecoveryUrl,
  hasRecoveryClaims,
  recoveryEmailError,
  RESET_PASSWORD_URL,
} from "@/lib/auth/password-recovery";
import { validatePasswordChange } from "@/services/academy/orbiter-credentials";

const mocks = vi.hoisted(() => ({
  reset: vi.fn(),
  update: vi.fn(),
  getUser: vi.fn(),
  claims: vi.fn(),
  initialize: vi.fn(),
  exchange: vi.fn(),
  signOut: vi.fn(),
  evidence: vi.fn(),
  clear: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ to, children, ...props }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      resetPasswordForEmail: mocks.reset,
      updateUser: mocks.update,
      getUser: mocks.getUser,
      getClaims: mocks.claims,
      initialize: mocks.initialize,
      exchangeCodeForSession: mocks.exchange,
      signOut: mocks.signOut,
    },
  },
}));
vi.mock("@/lib/auth/recovery-session", () => ({
  readRecoveryEvidence: mocks.evidence,
  clearRecoveryEvidence: mocks.clear,
}));
import { Route as ForgotRoute } from "@/routes/forgot-password";
import { Route as ResetRoute } from "@/routes/reset-password";
const ForgotPage = ForgotRoute.options.component as ComponentType;
const ResetPage = ResetRoute.options.component as ComponentType;

beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState({}, "", "/reset-password");
  mocks.initialize.mockResolvedValue({ error: null });
  mocks.evidence.mockReturnValue({
    userId: "user-a",
    sessionId: "session-a",
    expiresAt: Date.now() + 100000,
  });
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-a" } }, error: null });
  mocks.claims.mockResolvedValue({
    data: { claims: { sub: "user-a", session_id: "session-a", amr: [{ method: "otp" }] } },
    error: null,
  });
  mocks.reset.mockResolvedValue({ error: null });
  mocks.update.mockResolvedValue({ error: null });
  mocks.signOut.mockResolvedValue({ error: null });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("password recovery rules", () => {
  it("uses the exact production reset destination", () => {
    expect(RESET_PASSWORD_URL).toBe("https://chessmanager.in/reset-password");
  });
  it("validates email format", () => {
    expect(recoveryEmailError("invalid")).not.toBeNull();
    expect(recoveryEmailError(" player@example.com ")).toBeNull();
  });
  it("preserves the existing eight-character password minimum", () => {
    expect(validatePasswordChange("1234567", "1234567").ok).toBe(false);
    expect(validatePasswordChange("12345678", "12345678").ok).toBe(true);
  });
  it("rejects mismatched passwords", () => {
    expect(validatePasswordChange("12345678", "87654321").ok).toBe(false);
  });
  it("requires verified identity, matching session and unexpired SDK evidence", () => {
    const evidence = { userId: "a", sessionId: "s", expiresAt: 2000 };
    const claims = { sub: "a", session_id: "s", amr: [{ method: "otp" }] };
    expect(hasRecoveryClaims(claims, "a", evidence, 1000)).toBe(true);
    expect(hasRecoveryClaims(claims, "a", null, 1000)).toBe(false);
    expect(hasRecoveryClaims(claims, "a", evidence, 2000)).toBe(false);
    expect(hasRecoveryClaims({ ...claims, session_id: "other" }, "a", evidence, 1000)).toBe(false);
    expect(hasRecoveryClaims(claims, "other", evidence, 1000)).toBe(false);
    expect(
      hasRecoveryClaims({ ...claims, amr: [{ method: "password" }] }, "a", evidence, 1000),
    ).toBe(false);
  });
  it("removes sensitive callback values but keeps unrelated search", () => {
    expect(
      cleanRecoveryUrl(
        "https://chessmanager.in/reset-password?code=secret&error_code=bad&keep=1#access_token=secret",
      ),
    ).toBe("/reset-password?keep=1");
  });
});

describe("forgot password", () => {
  it("blocks invalid email without requesting recovery", () => {
    render(<ForgotPage />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "bad" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(mocks.reset).not.toHaveBeenCalled();
  });
  it.each([null, { status: 400, code: "user_not_found" }])(
    "has the same confirmation for known and unknown accounts (%j)",
    async (error) => {
      mocks.reset.mockResolvedValue({ error });
      render(<ForgotPage />);
      fireEvent.change(screen.getByLabelText("Email address"), {
        target: { value: "player@example.com" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
      await screen.findByRole("status");
      expect(mocks.reset).toHaveBeenCalledWith("player@example.com", {
        redirectTo: "https://chessmanager.in/reset-password",
      });
      expect(screen.getByRole("status").textContent).toBe(
        "If an account exists for that email address, you’ll receive a password reset link. Check your inbox and spam folder.",
      );
    },
  );
  it("prevents simultaneous submissions and enforces resend delay", async () => {
    let finish: ((value: { error: null }) => void) | undefined;
    mocks.reset.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(<ForgotPage />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "player@example.com" },
    });
    fireEvent.submit(
      screen.getByRole("button", { name: "Send reset link" }).closest("form") as HTMLFormElement,
    );
    fireEvent.submit(
      screen.getByRole("button", { name: "Sending…" }).closest("form") as HTMLFormElement,
    );
    expect(mocks.reset).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish?.({ error: null });
    });
    expect(
      (screen.getByRole("button", { name: "Try again in 60s" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
  it("respects provider rate limits without confirming delivery", async () => {
    mocks.reset.mockResolvedValue({ error: { status: 429 } });
    render(<ForgotPage />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "player@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    await screen.findByRole("alert");
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("reset password", () => {
  it("does not exchange an already automatically processed PKCE code twice", async () => {
    window.history.replaceState({}, "", "/reset-password?code=already-processed");
    render(<ResetPage />);
    await screen.findByLabelText("New password");
    expect(mocks.exchange).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
  });
  it("allows a PKCE fallback only after the SDK records recovery evidence", async () => {
    mocks.evidence.mockReturnValue(null);
    mocks.exchange.mockImplementation(async () => {
      mocks.evidence.mockReturnValue({
        userId: "user-a",
        sessionId: "session-a",
        expiresAt: Date.now() + 100000,
      });
      return { error: null };
    });
    window.history.replaceState({}, "", "/reset-password?code=recovery-code");
    render(<ResetPage />);
    await screen.findByLabelText("New password");
    expect(mocks.exchange).toHaveBeenCalledTimes(1);
  });
  it("blocks simultaneous password updates", async () => {
    mocks.update.mockReturnValue(new Promise(() => {}));
    render(<ResetPage />);
    await screen.findByLabelText("New password");
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "new-password" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "new-password" },
    });
    const form = screen
      .getByRole("button", { name: "Update password" })
      .closest("form") as HTMLFormElement;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
  });
  it("restores a verified recovery session on refresh and updates only password", async () => {
    render(<ResetPage />);
    await screen.findByLabelText("New password");
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "new-secure-password" },
    });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "new-secure-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith({ password: "new-secure-password" }),
    );
    await screen.findByRole("status");
    expect(mocks.clear).toHaveBeenCalled();
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
  it("rejects a URL recovery flag and ordinary signed-in session without SDK evidence", async () => {
    mocks.evidence.mockReturnValue(null);
    window.history.replaceState({}, "", "/reset-password#type=recovery");
    render(<ResetPage />);
    await screen.findByRole("alert");
    expect(screen.queryByLabelText("New password")).toBeNull();
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("rejects an expired or already-used callback even if another session exists", async () => {
    window.history.replaceState(
      {},
      "",
      "/reset-password#error=access_denied&error_code=otp_expired",
    );
    render(<ResetPage />);
    await screen.findByRole("alert");
    expect(mocks.update).not.toHaveBeenCalled();
    expect(window.location.hash).toBe("");
  });
  it("rejects a session that fails Auth verification", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { status: 401 } });
    render(<ResetPage />);
    await screen.findByRole("alert");
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("does not update for password mismatch", async () => {
    render(<ResetPage />);
    await screen.findByLabelText("New password");
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "new-password" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "different-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("revalidates immediately before update and rejects expired evidence", async () => {
    render(<ResetPage />);
    await screen.findByLabelText("New password");
    mocks.evidence.mockReturnValue(null);
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "new-password" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "new-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));
    await screen.findByRole("alert");
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("handles failed PKCE exchange without accepting an ordinary session", async () => {
    mocks.evidence.mockReturnValue(null);
    mocks.exchange.mockResolvedValue({ error: { status: 400 } });
    window.history.replaceState({}, "", "/reset-password?code=invalid");
    render(<ResetPage />);
    await screen.findByRole("alert");
    expect(mocks.exchange).toHaveBeenCalledWith("invalid");
    expect(window.location.search).toBe("");
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

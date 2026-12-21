// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  signIn: vi.fn(),
  setSession: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useRouter: () => ({ navigate: mocks.navigate }),
  useSearch: () => ({}),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/services/auth/auth.functions", () => ({
  signInWithIdentifier: mocks.signIn,
  checkUsernameAvailable: vi.fn(),
  claimUsername: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
      setSession: mocks.setSession,
    },
  },
}));
vi.mock("@/lib/errors/toast", () => ({ toastError: mocks.toastError }));

import { Route } from "@/routes/auth";

const AuthPage = Route.options.component as ComponentType;

function submitSignIn() {
  render(<AuthPage />);
  fireEvent.change(screen.getByLabelText("Username or email"), {
    target: { value: "organizer" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "test-password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in", exact: true }));
}

describe("sign-in pending state", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.signIn.mockResolvedValue({ accessToken: "test-access", refreshToken: "test-refresh" });
    mocks.setSession.mockResolvedValue({ data: { user: null, session: null }, error: null });
  });

  afterEach(cleanup);

  it("stays disabled after credentials succeed, throughout navigation and until unmount", async () => {
    let finishNavigation: (() => void) | undefined;
    mocks.navigate.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishNavigation = resolve;
        }),
    );
    submitSignIn();
    await waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({ to: "/workspace/tournaments" }),
    );
    expect(
      (screen.getByRole("button", { name: "Please wait…" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await act(async () => {
      finishNavigation?.();
    });
    expect(
      (screen.getByRole("button", { name: "Please wait…" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(mocks.signIn).toHaveBeenCalledTimes(1);
  });

  it("allows retry when credentials fail", async () => {
    mocks.signIn.mockRejectedValue(new Error("Invalid credentials"));
    submitSignIn();
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
    expect(
      (screen.getByRole("button", { name: "Sign in", exact: true }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("allows retry when navigation fails", async () => {
    mocks.navigate.mockRejectedValue(new Error("Navigation failed"));
    submitSignIn();
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
    expect(
      (screen.getByRole("button", { name: "Sign in", exact: true }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});

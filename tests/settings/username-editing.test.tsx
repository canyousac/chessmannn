// @vitest-environment jsdom
// Username editing in the global Profile settings section.
//
// The DOM here is real. Only the RPC boundary is faked: `claimUsername` and
// `checkUsernameAvailable` stand in for the existing server functions, which
// themselves call `set_my_username()` / `username_available()`. Nothing in the
// component writes `profiles.username` directly.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { USERNAME_TAKEN_ERROR, normalizeUsername } from "@/lib/auth/username";

const claimMock = vi.fn();
const availableMock = vi.fn();

vi.mock("@/services/auth/auth.functions", () => ({
  claimUsername: (...args: unknown[]) => claimMock(...args),
  checkUsernameAvailable: (...args: unknown[]) => availableMock(...args),
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from "sonner";
import { UsernameSetting } from "@/components/settings/sections/UsernameSetting";

const toastSuccess = toast.success as unknown as ReturnType<typeof vi.fn>;

afterEach(cleanup);

beforeEach(() => {
  claimMock.mockReset();
  availableMock.mockReset();
  toastSuccess.mockReset();
  claimMock.mockImplementation(async ({ data }: { data: { username: string } }) => ({
    username: data.username,
  }));
  availableMock.mockResolvedValue({ available: true, error: null });
});

/** Renders the row with the parent state wiring the real Profile card uses. */
function renderRow(initial: string | null = "msiva5717") {
  const onUsernameChange = vi.fn();
  function Harness() {
    const [username, setUsername] = useState<string | null>(initial);
    return (
      <UsernameSetting
        username={username}
        onUsernameChange={(next) => {
          setUsername(next);
          onUsernameChange(next);
        }}
      />
    );
  }
  render(<Harness />);
  return { onUsernameChange };
}

const edit = () => fireEvent.click(screen.getByRole("button", { name: "Edit" }));
const input = () => screen.getByLabelText("Username") as HTMLInputElement;
const saveButton = () => screen.getByRole("button", { name: /Save|Saving/ });

describe("A–C: display and edit mode", () => {
  it("A. renders the current username read-only with an Edit button", () => {
    renderRow();
    expect(screen.getByText("msiva5717")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(screen.queryByLabelText("Username")).toBeNull();
  });

  it("B. Edit enters edit mode, prefills and focuses the input", () => {
    renderRow();
    edit();
    expect(input().value).toBe("msiva5717");
    expect(document.activeElement).toBe(input());
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(saveButton()).toBeTruthy();
  });

  it("C. Cancel restores the saved username and makes no request", () => {
    renderRow();
    edit();
    fireEvent.change(input(), { target: { value: "somethingelse" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("msiva5717")).toBeTruthy();
    expect(claimMock).not.toHaveBeenCalled();
    expect(availableMock).not.toHaveBeenCalled();
    edit();
    expect(input().value).toBe("msiva5717");
  });
});

describe("D–H: saving", () => {
  it("D+K. saves a valid username and updates the profile UI without reload", async () => {
    const { onUsernameChange } = renderRow();
    edit();
    fireEvent.change(input(), { target: { value: "sivachess" } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(onUsernameChange).toHaveBeenCalledWith("sivachess"));
    expect(claimMock).toHaveBeenCalledWith({ data: { username: "sivachess" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy());
    expect(screen.getByText("sivachess")).toBeTruthy();
    expect(toastSuccess).toHaveBeenCalledWith("Username updated.");
  });

  it("E. normalizes (trim + lowercase) before saving", async () => {
    renderRow();
    edit();
    fireEvent.change(input(), { target: { value: "  SivaChess  " } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(claimMock).toHaveBeenCalledWith({
        data: { username: normalizeUsername("SivaChess") },
      }),
    );
  });

  it("F. rejects an invalid username locally and never calls the server", async () => {
    renderRow();
    edit();
    fireEvent.change(input(), { target: { value: "ab" } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.getByText(/3–30 characters/)).toBeTruthy());
    expect(claimMock).not.toHaveBeenCalled();

    fireEvent.change(input(), { target: { value: "bad name!" } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(screen.getByText("Username can only contain letters, numbers and underscores.")),
    );
    expect(claimMock).not.toHaveBeenCalled();
  });

  it("G+O. a taken username is rejected with a neutral message and input is preserved", async () => {
    claimMock.mockRejectedValue(new Error(USERNAME_TAKEN_ERROR));
    renderRow();
    edit();
    fireEvent.change(input(), { target: { value: "takenname" } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.getByText("That username is already taken.")).toBeTruthy());
    // Stays in edit mode with the typed value intact.
    expect(input().value).toBe("takenname");
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("G2. an unexpected failure shows the generic message, not the database error", async () => {
    claimMock.mockRejectedValue(new Error('duplicate relation "profiles_pkey" violates something'));
    renderRow();
    edit();
    fireEvent.change(input(), { target: { value: "newhandle" } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(screen.getByText("Couldn't update username. Please try again.")).toBeTruthy(),
    );
    expect(screen.queryByText(/profiles_pkey/)).toBeNull();
  });

  it("H. saving the same username is a no-op: Save is disabled and nothing is written", () => {
    renderRow();
    edit();
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input(), { target: { value: "MSIVA5717" } });
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(saveButton());
    expect(claimMock).not.toHaveBeenCalled();
  });

  it("I. cannot be submitted twice while saving", async () => {
    let release: (v: { username: string }) => void = () => {};
    claimMock.mockImplementation(() => new Promise<{ username: string }>((r) => (release = r)));
    renderRow();
    edit();
    fireEvent.change(input(), { target: { value: "sivachess" } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.getByRole("button", { name: "Saving…" })).toBeTruthy());
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(saveButton());
    await act(async () => {
      release({ username: "sivachess" });
    });
    expect(claimMock).toHaveBeenCalledTimes(1);
  });
});

describe("availability probing", () => {
  it("checks availability on blur, not on every keystroke", async () => {
    renderRow();
    edit();
    fireEvent.change(input(), { target: { value: "s" } });
    fireEvent.change(input(), { target: { value: "siv" } });
    fireEvent.change(input(), { target: { value: "sivachess" } });
    expect(availableMock).not.toHaveBeenCalled();
    fireEvent.blur(input());
    await waitFor(() => expect(availableMock).toHaveBeenCalledTimes(1));
    expect(availableMock).toHaveBeenCalledWith({ data: { username: "sivachess" } });
  });

  it("surfaces an unavailable username on blur", async () => {
    availableMock.mockResolvedValue({ available: false, error: USERNAME_TAKEN_ERROR });
    renderRow();
    edit();
    fireEvent.change(input(), { target: { value: "takenname" } });
    fireEvent.blur(input());
    await waitFor(() => expect(screen.getByText(USERNAME_TAKEN_ERROR)).toBeTruthy());
  });

  it("J. still calls the authoritative save even when the blur check said available", async () => {
    renderRow();
    edit();
    fireEvent.change(input(), { target: { value: "sivachess" } });
    fireEvent.blur(input());
    await waitFor(() => expect(availableMock).toHaveBeenCalled());
    // The server wins the race: it rejects even though the probe was positive.
    claimMock.mockRejectedValue(new Error(USERNAME_TAKEN_ERROR));
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.getByText("That username is already taken.")).toBeTruthy());
    expect(claimMock).toHaveBeenCalledTimes(1);
  });

  it("does not probe availability for the unchanged username", async () => {
    renderRow();
    edit();
    fireEvent.blur(input());
    await Promise.resolve();
    expect(availableMock).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Source-level invariants: write path, auth, and untouched subsystems.
// ---------------------------------------------------------------------------

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const COMPONENT = read("src/components/settings/sections/UsernameSetting.tsx");
const PROFILE = read("src/components/settings/sections/ProfileSettings.tsx");
const AUTH_FNS = read("src/services/auth/auth.functions.ts");
const MIGRATION = read("db/migrations/20260859000000_profile_username.sql");

describe("J+P: the database stays authoritative and sessions are untouched", () => {
  it("writes only through claimUsername -> set_my_username()", () => {
    expect(COMPONENT).toContain('from "@/services/auth/auth.functions"');
    expect(COMPONENT).toContain("claimUsername");
    expect(COMPONENT).not.toMatch(/from\(["']profiles["']\)/);
    expect(COMPONENT).not.toContain("update(");
    expect(AUTH_FNS).toContain('rpc("set_my_username"');
    expect(AUTH_FNS).toContain("requireSupabaseAuth");
  });

  it("reuses the existing validation helpers instead of redefining rules", () => {
    expect(COMPONENT).toContain('from "@/lib/auth/username"');
    expect(COMPONENT).toContain("normalizeUsername");
    expect(COMPONENT).toContain("usernameError");
    expect(COMPONENT).not.toMatch(/\/\^\[a-z0-9_\]/);
  });

  it("P+L+M+N. does not touch sessions, passwords or the login flow", () => {
    for (const forbidden of [
      "signOut",
      "signInWithPassword",
      "signInWithIdentifier",
      "setSession",
      "refreshSession",
      "password",
      "location.reload",
    ]) {
      expect(COMPONENT).not.toContain(forbidden);
    }
    // Login resolves the username live from profiles, so the new handle works
    // and the old one stops resolving as soon as the row is updated.
    expect(AUTH_FNS).toContain("emailForUsername");
    expect(MIGRATION).toContain("lower(p.username) = lower(trim(coalesce(_username, '')))");
    // Email login is a separate branch and is untouched.
    expect(AUTH_FNS).toContain("isEmailIdentifier(data.identifier)");
  });

  it("needs no new migration: set_my_username() already upserts", () => {
    expect(MIGRATION).toContain("on conflict (id) do update set username = _norm");
    expect(MIGRATION).toContain("_uid uuid := auth.uid()");
    expect(MIGRATION).toContain(
      "grant execute on function public.set_my_username(text) to authenticated",
    );
  });

  it("Q. notifications are completely unaffected", () => {
    expect(COMPONENT.toLowerCase()).not.toContain("notification");
    expect(PROFILE.toLowerCase()).not.toContain("notification");
  });
});

describe("10. lives in the global Settings component", () => {
  it("ProfileSettings owns the single username editor", () => {
    expect(PROFILE).toContain("<UsernameSetting");
    expect(PROFILE).not.toContain('SettingsRow label="Username"');
  });

  it("is route-agnostic — no router or /settings coupling", () => {
    expect(COMPONENT).not.toContain("createFileRoute");
    expect(COMPONENT).not.toContain("useNavigate");
    expect(COMPONENT).not.toContain("/settings");
  });
});

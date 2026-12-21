// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import { GoogleAuthButton } from "@/components/auth/GoogleAuthButton";
import {
  googleErrorMessage,
  GOOGLE_CANCELLED_ERROR,
  GOOGLE_GENERIC_ERROR,
} from "@/lib/auth/google";

describe("Continue with Google", () => {
  it("renders an accessible button with the Google mark", () => {
    render(<GoogleAuthButton onClick={() => {}} />);
    const button = screen.getByRole("button", { name: "Continue with Google" });
    expect(button.querySelector("svg")).toBeTruthy();
    expect(button.textContent).toContain("Continue with Google");
  });

  it("disables itself and shows progress while OAuth starts", () => {
    const onClick = vi.fn();
    const { container } = render(<GoogleAuthButton onClick={onClick} loading />);
    const button = container.querySelector("button")!;
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("maps provider errors to safe messages", () => {
    expect(googleErrorMessage("access_denied")).toBe(GOOGLE_CANCELLED_ERROR);
    expect(googleErrorMessage("server_error")).toBe(GOOGLE_GENERIC_ERROR);
    expect(googleErrorMessage(null)).toBe(GOOGLE_GENERIC_ERROR);
  });
});

describe("OAuth redirect target", () => {
  it("preserves the originating origin and port", async () => {
    const { googleRedirectUrl } = await import("@/lib/auth/google");
    expect(googleRedirectUrl(undefined, "http://localhost:3000")).toBe(
      "http://localhost:3000/auth",
    );
    expect(googleRedirectUrl("/dashboard", "https://vishal.chessmanager.in")).toBe(
      "https://vishal.chessmanager.in/auth?redirect=%2Fdashboard",
    );
    expect(googleRedirectUrl("/x", "https://dep-abc.vercel.app")).toBe(
      "https://dep-abc.vercel.app/auth?redirect=%2Fx",
    );
  });

  it("ignores off-origin redirect values", async () => {
    const { googleRedirectUrl } = await import("@/lib/auth/google");
    expect(googleRedirectUrl("https://evil.example", "https://a.chessmanager.in")).toBe(
      "https://a.chessmanager.in/auth",
    );
    expect(googleRedirectUrl("//evil.example", "https://a.chessmanager.in")).toBe(
      "https://a.chessmanager.in/auth",
    );
  });
});

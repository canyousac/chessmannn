// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen, fireEvent } from "@testing-library/react";

import { PasswordInput } from "@/components/ui/password-input";

const styles = readFileSync("src/styles.css", "utf8");

describe("dark mode icon visibility", () => {
  it("declares a color-scheme for both themes so native pickers follow the theme", () => {
    expect(styles).toMatch(/:root \{[\s\S]*?color-scheme: light;/);
    expect(styles).toMatch(/\.dark \{[\s\S]*?color-scheme: dark;/);
  });

  it("tints the native calendar indicator in dark mode only", () => {
    expect(styles).toContain(".dark input::-webkit-calendar-picker-indicator");
  });

  it("renders a theme-token coloured password toggle that works", () => {
    render(<PasswordInput id="pw" defaultValue="secret" />);
    const toggle = screen.getByRole("button", { name: "Show password" });
    expect(toggle.className).toContain("text-muted-foreground");
    expect(toggle.className).toContain("hover:text-foreground");
    expect(screen.getByDisplayValue("secret").getAttribute("type")).toBe("password");
    fireEvent.click(toggle);
    expect(screen.getByDisplayValue("secret").getAttribute("type")).toBe("text");
    expect(screen.getByRole("button", { name: "Hide password" })).toBeTruthy();
  });
});

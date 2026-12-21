// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { act, render } from "@testing-library/react";

import { useTheme, __resetThemeStoreForTests } from "@/hooks/useTheme";

type Handler = (e: MediaQueryListEvent) => void;

let systemDark = true;
const handlers = new Set<Handler>();

function installMatchMedia() {
  handlers.clear();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) =>
      ({
        media: query,
        get matches() {
          return systemDark;
        },
        addEventListener: (_: string, h: Handler) => handlers.add(h),
        removeEventListener: (_: string, h: Handler) => handlers.delete(h),
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
        onchange: null,
      }) as unknown as MediaQueryList,
  });
}

function setSystemDark(dark: boolean) {
  systemDark = dark;
  act(() => {
    for (const h of [...handlers]) h({ matches: dark } as MediaQueryListEvent);
  });
}

function Probe() {
  useTheme();
  return null;
}

const isDark = () => document.documentElement.classList.contains("dark");

describe("system theme synchronization", () => {
  beforeEach(() => {
    __resetThemeStoreForTests();
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
    systemDark = true;
    installMatchMedia();
  });

  it("follows OS dark → light while mounted, without navigation or reopening Settings", () => {
    render(<Probe />);
    expect(isDark()).toBe(true);

    setSystemDark(false);
    expect(isDark()).toBe(false);

    setSystemDark(true);
    expect(isDark()).toBe(true);
  });

  it("stays on the explicitly selected theme regardless of OS changes", () => {
    window.localStorage.setItem("blitzing.theme", "light");
    render(<Probe />);
    expect(isDark()).toBe(false);
    setSystemDark(true);
    expect(isDark()).toBe(false);

    __resetThemeStoreForTests();
    window.localStorage.setItem("blitzing.theme", "dark");
    systemDark = false;
    render(<Probe />);
    expect(isDark()).toBe(true);
    setSystemDark(true);
    expect(isDark()).toBe(true);
  });

  it("removes the media listener when the last consumer unmounts", () => {
    const a = render(<Probe />);
    const b = render(<Probe />);
    expect(handlers.size).toBe(1);
    a.unmount();
    expect(handlers.size).toBe(1);
    b.unmount();
    expect(handlers.size).toBe(0);
  });
});

import { useCallback, useSyncExternalStore } from "react";

export type ThemePreference = "light" | "dark" | "system";

const THEME_KEY = "blitzing.theme";

let current: ThemePreference = "system";
let initialized = false;
const listeners = new Set<() => void>();
let mediaQuery: MediaQueryList | null = null;

function isPreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

function readStored(): ThemePreference {
  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    if (isPreference(raw)) return raw;
  } catch {
    /* ignore */
  }
  return "system";
}

function applyTheme(theme: ThemePreference) {
  const dark = theme === "dark" || (theme === "system" && (mediaQuery?.matches ?? false));
  document.documentElement.classList.toggle("dark", dark);
  // Explicit `light` lets CSS that falls back to prefers-color-scheme honour the app setting.
  document.documentElement.classList.toggle("light", !dark);
}

function emit() {
  for (const listener of listeners) listener();
}

/**
 * Single module-level subscription to `prefers-color-scheme`: the listener is
 * registered once (not per component / per render) so every mounted consumer
 * reacts to OS theme changes immediately, with no navigation or remount.
 */
function handleSystemChange() {
  if (current === "system") applyTheme("system");
}

function initialize() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
  mediaQuery.addEventListener("change", handleSystemChange);
  current = readStored();
  applyTheme(current);
}

function subscribe(listener: () => void) {
  initialize();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    // Last consumer unmounted: drop the media listener so nothing leaks.
    if (listeners.size === 0 && mediaQuery) {
      mediaQuery.removeEventListener("change", handleSystemChange);
      mediaQuery = null;
      initialized = false;
    }
  };
}

/** Exposed for tests: resets the module store between cases. */
export function __resetThemeStoreForTests() {
  if (mediaQuery) mediaQuery.removeEventListener("change", handleSystemChange);
  mediaQuery = null;
  initialized = false;
  current = "system";
  listeners.clear();
}

/** Theme preference persisted in localStorage; `dark` class drives the tokens. */
export function useTheme() {
  const theme = useSyncExternalStore(
    subscribe,
    () => current,
    () => "system" as ThemePreference,
  );

  const setTheme = useCallback((next: ThemePreference) => {
    current = next;
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      /* ignore */
    }
    applyTheme(next);
    emit();
  }, []);

  return { theme, setTheme };
}

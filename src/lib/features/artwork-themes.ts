// "Try New Features" → Artwork Themes. Device-local opt-in for card theme /
// artwork choosing and the card → detail morph. Presentation only: saved
// appearance choices are kept and come back when the feature is re-enabled.
// The feature ships OFF: only an explicit stored "on" enables it.
import { useEffect, useState } from "react";

export const ARTWORK_THEMES_KEY = "cm:feature:artwork_themes";
const EVENT = "cm:feature-change";

export function isArtworkThemesEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(ARTWORK_THEMES_KEY) === "on";
  } catch {
    return false;
  }
}

/** Mirrors the flag onto <html> so CSS can hide the artwork controls. */
export function applyArtworkThemesFlag(enabled = isArtworkThemesEnabled()) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.artworkThemes = enabled ? "on" : "off";
}

export function setArtworkThemesEnabled(enabled: boolean) {
  try {
    window.localStorage.setItem(ARTWORK_THEMES_KEY, enabled ? "on" : "off");
  } catch {
    /* storage unavailable: still apply for this visit */
  }
  applyArtworkThemesFlag(enabled);
  window.dispatchEvent(new Event(EVENT));
}

export function useArtworkThemesEnabled(): [boolean, (v: boolean) => void] {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    const sync = () => {
      const on = isArtworkThemesEnabled();
      applyArtworkThemesFlag(on);
      setEnabled(on);
    };
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return [enabled, setArtworkThemesEnabled];
}

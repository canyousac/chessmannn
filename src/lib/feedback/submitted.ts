// Remembers, per browser, which feedback forms this participant already
// submitted, so the form is not offered again after a refresh or in a new
// tab. Purely a UX guard: the submit RPC still dedupes server-side.

import { useSyncExternalStore } from "react";

const KEY_PREFIX = "cm-feedback-submitted:";
const CHANGE_EVENT = "cm-feedback-submitted-change";

function storageKey(token: string): string {
  return `${KEY_PREFIX}${token}`;
}

export function hasSubmittedFeedback(token: string): boolean {
  try {
    return window.localStorage.getItem(storageKey(token)) !== null;
  } catch {
    return false;
  }
}

export function markFeedbackSubmitted(token: string): void {
  try {
    window.localStorage.setItem(storageKey(token), new Date().toISOString());
  } catch {
    // Storage unavailable (private mode quota): nothing to remember.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/** Hydration-safe: false during SSR/hydration, then the stored value. Updates across tabs. */
export function useFeedbackSubmitted(token: string | null | undefined): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (token ? hasSubmittedFeedback(token) : false),
    () => false,
  );
}

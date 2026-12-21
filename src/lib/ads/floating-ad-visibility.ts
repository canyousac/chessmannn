// Shared visibility of the floating sponsored card, so the Square AI launcher
// can step aside while a card is on screen. Frontend-only, no persistence.
import { useSyncExternalStore } from "react";

let visibleCount = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Marks one floating card visible; returns the release function. */
export function registerFloatingAdVisible(): () => void {
  visibleCount += 1;
  emit();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    visibleCount -= 1;
    emit();
  };
}

export function isFloatingAdVisible(): boolean {
  return visibleCount > 0;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useFloatingAdVisible(): boolean {
  return useSyncExternalStore(subscribe, isFloatingAdVisible, () => false);
}

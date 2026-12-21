// Unsaved organizer edits kept for the browser tab session.
//
// Display Details edits live in component state, which is dropped when the
// organizer opens another page. These helpers keep a copy in sessionStorage
// until it is saved or reset, so returning to the page restores the edits.
// Nothing here is sent to the server.

const PREFIX = "cm:unsaved:";

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function readUnsavedDraft<T>(key: string): T | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeUnsavedDraft(key: string, value: unknown): void {
  try {
    storage()?.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: edits still live in memory for this visit.
  }
}

export function clearUnsavedDraft(key: string): void {
  try {
    storage()?.removeItem(PREFIX + key);
  } catch {
    // ignore
  }
}

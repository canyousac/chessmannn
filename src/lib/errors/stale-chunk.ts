/**
 * Stale-chunk recovery. An already-open tab keeps the module graph it loaded
 * with; after a redeploy, a dev-server restart or an HMR invalidation, the
 * lazily imported piece of a route is gone, its `import()` rejects, and the
 * screen blanks with nothing to click.
 *
 * The rejection arrives in three shapes depending on where it happens: Vite's
 * preload helper fires `vite:preloadError`, a hard load failure arrives as a
 * window `error` event, and a route chunk rejected inside the router arrives as
 * a promise rejection or as an error handed to the root error boundary. All
 * three are matched here so one reload picks up the current graph. The cooldown
 * means a genuinely broken build reloads once and then stops rather than
 * looping.
 */
import { entryBuildId, reportDeploymentEvent } from "./deployment-diagnostics";

const RELOAD_GUARD_KEY = "cm.chunk-recovery.entries";
const RECOVERY_PENDING_KEY = "cm.chunk-recovery.pending";
let unsavedInput = false;
/** The document whose recovery refresh has started (cleared by the refresh itself). */
let reloadStartedFor: Location | null = null;
let attached = false;

export function hasRecoveryProtectedInput(): boolean {
  return unsavedInput;
}

// Chrome: "Failed to fetch dynamically imported module" and, when the CDN
// answers a vanished chunk with HTML, "Failed to load module script".
// Firefox: "error loading dynamically imported module". Safari: "Importing a
// module script failed" / "error importing module script". Plain network
// failures ("Failed to fetch") are deliberately NOT matched.
const STALE_CHUNK =
  /dynamically imported module|Importing a module script failed|error importing module script|Failed to load module script|Unable to preload CSS|vite:preloadError/i;

/** True for the messages browsers and Vite use when a lazy route chunk is gone. */
export function isStaleChunkError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === "object" && (error as { name?: unknown }).name === "ChunkLoadError") {
    return true;
  }
  const message =
    typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : String(error);
  return STALE_CHUNK.test(message);
}

/**
 * Reloads once per entry build in this tab. Returns whether a reload was started, so a
 * caller that also renders a fallback can tell the two apart.
 */
export function recoverFromStaleChunk(): boolean {
  if (typeof window === "undefined") return false;
  // One failure often arrives twice (preload event, then the root error
  // boundary). While this document's refresh is already under way, report it
  // as in progress so the boundary keeps the loading screen instead of
  // flashing the error card until the browser finishes navigating.
  if (reloadStartedFor !== null && reloadStartedFor === window.location) return true;
  reportDeploymentEvent("asset_failure");
  if (unsavedInput || navigator.onLine === false) {
    reportDeploymentEvent("recovery_blocked", unsavedInput ? "unsaved_input" : "offline");
    return false;
  }
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(RELOAD_GUARD_KEY) ?? "[]");
    // Fail closed if browser storage is corrupt or inaccessible.
    if (!Array.isArray(stored) || stored.some((item) => typeof item !== "string")) {
      reportDeploymentEvent("recovery_blocked", "storage_unavailable");
      return false;
    }
    if (stored.includes(entryBuildId)) {
      reportDeploymentEvent("recovery_blocked", "already_attempted");
      return false;
    }
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, JSON.stringify([...stored, entryBuildId]));
    window.sessionStorage.setItem(RECOVERY_PENDING_KEY, "1");
  } catch {
    reportDeploymentEvent("recovery_blocked", "storage_unavailable");
    return false;
  }
  reportDeploymentEvent("recovery_reload");
  reloadStartedFor = window.location;
  window.location.reload();
  return true;
}

/**
 * Installs the listeners for the shapes that never reach a React boundary.
 * Safe to call from a module that is also evaluated during SSR.
 */
export function attachStaleChunkRecovery(): () => void {
  if (typeof window === "undefined" || attached) return () => {};
  attached = true;
  const onInput = (event: Event) => {
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable)
    )
      unsavedInput = true;
  };
  const onPreload = (event: Event) => {
    // Do not swallow a real failure when recovery cannot run.
    if (recoverFromStaleChunk()) event.preventDefault();
  };
  const onError = (event: ErrorEvent) => {
    if (STALE_CHUNK.test(event.message)) recoverFromStaleChunk();
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    if (isStaleChunkError(event.reason)) recoverFromStaleChunk();
  };
  try {
    if (window.sessionStorage.getItem(RECOVERY_PENDING_KEY)) {
      reportDeploymentEvent("recovery_entry_loaded");
      window.sessionStorage.removeItem(RECOVERY_PENDING_KEY);
    }
  } catch {
    /* Storage failure disables automatic reload in the guard. */
  }
  document.addEventListener("input", onInput, true);
  document.addEventListener("change", onInput, true);
  window.addEventListener("vite:preloadError", onPreload);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    attached = false;
    unsavedInput = false;
    document.removeEventListener("input", onInput, true);
    document.removeEventListener("change", onInput, true);
    window.removeEventListener("vite:preloadError", onPreload);
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}

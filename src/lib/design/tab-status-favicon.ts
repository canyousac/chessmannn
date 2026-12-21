/**
 * Browser-tab status indicator: the ChessManager favicon plus a small status dot.
 *
 * Consumes an already-resolved display status (tournament or event); it never
 * calculates status itself. Canvas needs literal colours, so the palette mirrors
 * the semantic status tokens used by the in-page dot.
 */
import type { TournamentDisplayStatus } from "@/lib/tournaments/display-status";
import type { PublicEventDisplayStatus } from "@/services/events/event-helpers";

export type TabDisplayStatus = TournamentDisplayStatus | PublicEventDisplayStatus;

export interface TabDotSpec {
  color: string;
  hollow: boolean;
}

export const TAB_DOT_SPECS: Record<TabDisplayStatus, TabDotSpec> = {
  running: { color: "#22c55e", hollow: false },
  published: { color: "#f59e0b", hollow: false },
  closed: { color: "#9ca3af", hollow: false },
  offline: { color: "#9ca3af", hollow: true },
  archived: { color: "#6b7280", hollow: false },
};

export const STATUS_FAVICON_ATTR = "data-status-favicon";
const BASE_FAVICON = "/favicon-32x32.png";

/** Draw the base favicon with a bottom-right status dot; null if canvas is unavailable. */
export async function renderStatusFavicon(status: TabDisplayStatus): Promise<string | null> {
  if (typeof document === "undefined") return null;
  const spec = TAB_DOT_SPECS[status];
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return null;
  try {
    const img = new Image();
    img.src = BASE_FAVICON;
    await img.decode();
    // The mark is tall and narrow; shift it left so the corner dot sits in the
    // free space beside it instead of covering the logo.
    ctx.drawImage(img, -5, 0, size, size);
    // Tab strips follow the OS colour scheme; recolour the mark so it stays visible.
    const dark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = dark ? "#ffffff" : "#000000";
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = "source-over";
  } catch {
    // Base icon unavailable: still show the dot rather than nothing.
  }
  const r = 6;
  const cx = size - r - 1;
  const cy = size - r - 1;
  // Cut-out ring so the dot reads on any tab background.
  ctx.globalCompositeOperation = "destination-out";
  ctx.beginPath();
  ctx.arc(cx, cy, r + 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = "source-over";
  ctx.beginPath();
  ctx.arc(cx, cy, spec.hollow ? r - 1.5 : r, 0, Math.PI * 2);
  if (spec.hollow) {
    ctx.lineWidth = 3;
    ctx.strokeStyle = spec.color;
    ctx.stroke();
  } else {
    ctx.fillStyle = spec.color;
    ctx.fill();
  }
  try {
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

/** Marks static icon links paused while a status icon is shown (value = original rel). */
export const PAUSED_FAVICON_ATTR = "data-paused-favicon-rel";

/**
 * Chromium-based browsers pick the best size match among icon links and ignore
 * document order, so the static `sizes="32x32"`/`sizes="any"` icons beat a
 * dynamic one. Pause them (rel swap, nodes stay in place for React) while a
 * status icon is active.
 */
function pauseStaticFavicons() {
  document.head
    .querySelectorAll<HTMLLinkElement>(`link[rel~="icon"]:not([${STATUS_FAVICON_ATTR}])`)
    .forEach((el) => {
      el.setAttribute(PAUSED_FAVICON_ATTR, el.getAttribute("rel") ?? "icon");
      el.setAttribute("rel", "x-paused-icon");
    });
}

function restoreStaticFavicons() {
  document.head.querySelectorAll<HTMLLinkElement>(`link[${PAUSED_FAVICON_ATTR}]`).forEach((el) => {
    el.setAttribute("rel", el.getAttribute(PAUSED_FAVICON_ATTR) ?? "icon");
    el.removeAttribute(PAUSED_FAVICON_ATTR);
  });
}

/** Remove any status favicon so the static ChessManager icons apply again. */
export function clearStatusFavicon() {
  if (typeof document === "undefined") return;
  document.head.querySelectorAll(`link[${STATUS_FAVICON_ATTR}]`).forEach((el) => el.remove());
  restoreStaticFavicons();
}

/** Show the status favicon; static icon links are paused (not removed) until cleared. */
export function applyStatusFavicon(status: TabDisplayStatus, href: string) {
  document.head.querySelectorAll(`link[${STATUS_FAVICON_ATTR}]`).forEach((el) => el.remove());
  pauseStaticFavicons();
  const link = document.createElement("link");
  link.rel = "icon";
  link.type = "image/png";
  link.setAttribute("sizes", "32x32");
  link.href = href;
  link.setAttribute(STATUS_FAVICON_ATTR, status);
  document.head.appendChild(link);
}

/**
 * Browsers evaluate an SVG favicon's colour-scheme media query once and cache
 * it, so a live light/dark switch would only show after reload. Re-point the
 * static SVG link (cache-busted) whenever the scheme changes.
 */
export function watchFaviconColorScheme(onChange?: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const handler = () => {
    document.head.querySelectorAll<HTMLLinkElement>(`link[href*="/favicon.svg"]`).forEach((el) => {
      const clone = el.cloneNode() as HTMLLinkElement;
      clone.href = `/favicon.svg?scheme=${mq.matches ? "dark" : "light"}`;
      el.replaceWith(clone);
    });
    onChange?.();
  };
  mq.addEventListener?.("change", handler);
  return () => mq.removeEventListener?.("change", handler);
}

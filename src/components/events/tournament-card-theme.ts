/**
 * Browser-only helpers for the tournament card colour picker: per-card colour
 * overrides saved on this device, and corner artwork recoloured to match.
 */
import { useCallback, useEffect, useState } from "react";

import { cornerArtUrl, recolorSvg, svgDataUrl } from "@/lib/events/corner-art";
import type { CornerArtEntry } from "@/lib/events/corner-art-manifest";
import { validArtOverrides } from "@/lib/events/corner-art-selection";
import { assignCardThemes, type CardThemeInput } from "@/lib/events/card-themes";

const STORAGE_KEY = "tp-colors";
const HEX_RE = /^#[0-9a-f]{6}$/i;

/** One presentation resolver for the event cards and their tournament header. */
export function useTournamentCardThemes(cards: readonly CardThemeInput[], prefix = "tp") {
  const { overrides, setColor } = useCardColorOverrides(`${prefix}-colors`);
  const { artOverrides, setArt } = useCardArtOverrides(`${prefix}-art`);
  const { overrides: artColors, setColor: setArtColor } = useCardColorOverrides(
    `${prefix}-art-colors`,
  );
  const { variations, shuffleArt } = useCardArtVariations(`${prefix}-art-variations`);
  const inputs = cards.map((card) => ({
    ...card,
    art: artOverrides[card.id] ?? (variations[card.id] ? null : card.art),
  }));
  const defaults = assignCardThemes(inputs, overrides);
  const themes = assignCardThemes(
    inputs.map((card, index) => ({
      ...card,
      artVariation: variations[card.id]?.[defaults[index].color] ?? 0,
    })),
    overrides,
  );
  const changeColor = (id: string, next: string | null) => {
    const index = cards.findIndex((card) => card.id === id);
    if (index < 0) return;
    const color = next ?? defaults[index].defaultColor;
    if (color.toLowerCase() === defaults[index].color) return;
    shuffleArt(id, color);
    setArt(id, null);
    setArtColor(id, null);
    setColor(id, next);
  };
  return { themes, artColors, changeColor, setArt, setArtColor };
}

/** Per-card, per-colour visits preserve shuffled artwork across reloads. */
export function useCardArtVariations(storageKey = "tp-art-variations") {
  const [variations, setVariations] = useState<Record<string, Record<string, number>>>({});
  useEffect(() => {
    try {
      const raw: unknown = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
      const clean: Record<string, Record<string, number>> = {};
      for (const [id, visits] of Object.entries(raw)) {
        if (!visits || typeof visits !== "object" || Array.isArray(visits)) continue;
        clean[id] = {};
        for (const [color, count] of Object.entries(visits)) {
          if (
            HEX_RE.test(color) &&
            typeof count === "number" &&
            Number.isSafeInteger(count) &&
            count >= 0
          ) {
            clean[id][color.toLowerCase()] = count;
          }
        }
      }
      setVariations(clean);
    } catch {
      /* Ignore unavailable storage. */
    }
  }, [storageKey]);
  const shuffleArt = useCallback(
    (id: string, color: string) => {
      const hex = color.toLowerCase();
      setVariations((previous) => {
        const next = {
          ...previous,
          [id]: { ...previous[id], [hex]: (previous[id]?.[hex] ?? 0) + 1 },
        };
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          /* Ignore unavailable storage. */
        }
        return next;
      });
    },
    [storageKey],
  );
  return { variations, shuffleArt };
}

/** Artwork follows the existing device-local theme preference boundary. */
export function useCardArtOverrides(storageKey = "tp-art") {
  const [artOverrides, setOverrides] = useState<Record<string, string>>({});
  useEffect(() => {
    try {
      setOverrides(validArtOverrides(JSON.parse(window.localStorage.getItem(storageKey) || "{}")));
    } catch {
      /* Ignore unavailable storage. */
    }
  }, [storageKey]);
  const setArt = useCallback(
    (id: string, art: string | null) => {
      setOverrides((previous) => {
        const next = { ...previous };
        if (art) next[id] = art;
        else delete next[id];
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          /* Ignore unavailable storage. */
        }
        return next;
      });
    },
    [storageKey],
  );
  return { artOverrides, setArt };
}

/** Per-tournament card colours chosen in the card menu (device-local). */
export function useCardColorOverrides(storageKey = STORAGE_KEY) {
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  useEffect(() => {
    try {
      const raw: unknown = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
      if (!raw || typeof raw !== "object") return;
      const clean: Record<string, string> = {};
      for (const [id, c] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof c === "string" && HEX_RE.test(c)) clean[id] = c.toLowerCase();
      }
      setOverrides(clean);
    } catch {
      /* ignore unreadable storage */
    }
  }, [storageKey]);
  const setColor = useCallback(
    (id: string, color: string | null) => {
      setOverrides((prev) => {
        const next = { ...prev };
        if (color) next[id] = color.toLowerCase();
        else delete next[id];
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [storageKey],
  );
  return { overrides, setColor };
}

const svgCache = new Map<string, Promise<string>>();
const recolorCache = new Map<string, string>();

function loadSvg(name: string): Promise<string> {
  let p = svgCache.get(name);
  if (!p) {
    p = fetch(cornerArtUrl(name)).then((r) => {
      if (!r.ok) throw new Error(`corner art ${name}: ${r.status}`);
      return r.text();
    });
    p.catch(() => svgCache.delete(name));
    svgCache.set(name, p);
  }
  return p;
}

/**
 * Image source for an artwork shown on a card coloured `colorHex`: the original
 * file when the colour is the artwork's own, otherwise a recoloured copy. Null
 * while the recoloured copy is being prepared, so the wrong colour never flashes.
 */
export function useCornerArtSrc(art: CornerArtEntry, colorHex: string): string | null {
  const original = cornerArtUrl(art.name);
  const target = colorHex.toLowerCase();
  const needsRecolor = target !== art.base.toLowerCase();
  const key = `${art.name}|${target}`;
  const [ready, setReady] = useState<{ key: string; src: string } | null>(() => {
    const hit = recolorCache.get(key);
    return hit ? { key, src: hit } : null;
  });

  useEffect(() => {
    if (!needsRecolor) return;
    const hit = recolorCache.get(key);
    if (hit) {
      setReady({ key, src: hit });
      return;
    }
    let live = true;
    loadSvg(art.name)
      .then((svg) => {
        const src = svgDataUrl(recolorSvg(svg, art.base, target));
        recolorCache.set(key, src);
        if (live) setReady({ key, src });
      })
      .catch(() => {
        if (live) setReady({ key, src: original });
      });
    return () => {
      live = false;
    };
  }, [key, needsRecolor, art.name, art.base, target, original]);

  if (!needsRecolor) return original;
  return ready?.key === key ? ready.src : null;
}

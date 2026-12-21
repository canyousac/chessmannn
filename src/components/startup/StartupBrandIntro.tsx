import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";

import { BrandIntro } from "@/components/brand/BrandIntro";
import { useAppReady } from "@/hooks/useAppReady";
import { shouldSkipStartupBrandIntro } from "@/lib/startupPaths";
import { cn } from "@/lib/utils";

/** Icon-in (500ms) + wordmark reveal (660ms delay + 460ms) ≈ 1.2s. */
const INTRO_MS = 1200;
/** Brief hold on the finished lockup before fading out. */
const HOLD_MS = 180;
/** Must match the transition duration below. */
const FADE_MS = 420;

/**
 * The single startup brand intro. Mounted once at the router root, so
 * client-side navigation never replays it. Plays the ChessManager brand intro
 * once, holds the finished lockup, then fades away as soon as the app is ready.
 */
export function StartupBrandIntro() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [skip] = useState(() => shouldSkipStartupBrandIntro(pathname));
  if (skip) return null;
  return <StartupBrandIntroOverlay />;
}

function StartupBrandIntroOverlay() {
  const appReady = useAppReady();
  const [introDone, setIntroDone] = useState(false);
  const [fading, setFading] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setIntroDone(true), INTRO_MS + HOLD_MS);
    return () => window.clearTimeout(timer);
  }, []);

  // Start fading once the intro has played and the app is ready.
  useEffect(() => {
    if (!introDone || !appReady || fading) return;
    setFading(true);
  }, [introDone, appReady, fading]);

  // After the fade completes, unmount. Kept separate from the effect above:
  // setFading(true) re-runs effects that depend on `fading`, so a combined
  // effect would clear its own setDone timer and the intro would never
  // unmount (leaving the body scroll locked forever).
  useEffect(() => {
    if (!fading) return;
    const timer = window.setTimeout(() => setDone(true), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [fading]);

  useEffect(() => {
    if (done) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [done]);

  if (done) return null;

  return (
    <div
      aria-hidden="true"
      role="presentation"
      inert={true}
      data-testid="startup-brand-intro"
      className={cn(
        "pointer-events-none fixed inset-0 z-[100] flex items-center justify-center bg-background transition-opacity ease-out",
        fading ? "opacity-0" : "opacity-100",
      )}
      style={{ transitionDuration: `${FADE_MS}ms`, height: "100dvh" }}
    >
      <BrandIntro className="h-16 sm:h-20" />
    </div>
  );
}

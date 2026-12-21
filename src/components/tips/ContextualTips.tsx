// Reusable contextual tips: a compact floating card fixed bottom-right.
// No overlay or backdrop — the page stays visible and interactive.
// Content comes only from src/lib/tips/tips.ts; hosts supply real actions.

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Lightbulb, Pause, Play, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CreateEventWalkthrough } from "@/components/tips/demos/CreateEventWalkthrough";
import { readTourSession } from "@/lib/onboarding/tour-flow";
import { supabase } from "@/integrations/supabase/client";
import {
  isTipsDismissed,
  setTipsDismissed,
  tipsFor,
  type TipContext,
  type TipMedia,
  type TipScreen,
} from "@/lib/tips/tips";

export interface ContextualTipsProps {
  screen: TipScreen;
  context: TipContext;
  /** Real host actions keyed by TipDef.action.actionId. */
  actions?: Record<string, () => void>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Accounts younger than this auto-open tips; older accounts reopen them manually. */
const NEW_ACCOUNT_TIPS_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Opens once per screen until dismissed; never during the onboarding tour.
 * Auto-open is for newly registered users only — existing accounts use the
 * TipsButton to reopen tips on demand.
 */
export function useContextualTipsAutoOpen(screen: TipScreen, enabled: boolean) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled || isTipsDismissed(screen) || readTourSession()) return;
    let cancelled = false;
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        const createdAt = data.session?.user.created_at;
        const isNewAccount = createdAt
          ? Date.now() - Date.parse(createdAt) < NEW_ACCOUNT_TIPS_WINDOW_MS
          : false;
        if (!cancelled && isNewAccount) setOpen(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [enabled, screen]);
  return [open, setOpen] as const;
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

// Scale the complete demonstration to fit, never crop its interface.
function TipMediaThumb({ media, playing }: { media: TipMedia; playing: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [scale, setScale] = useState(0.38);
  useEffect(() => {
    const element = container.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setScale(Math.min(entry.contentRect.width / 420, entry.contentRect.height / 300));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (playing) void element.play().catch(() => {});
    else element.pause();
  }, [playing, media]);
  return (
    <div
      ref={container}
      className="relative flex w-[36%] shrink-0 items-center justify-center overflow-hidden rounded-l-2xl bg-muted min-[360px]:w-[42%]"
    >
      {media.type === "walkthrough" ? (
        <div
          className="relative shrink-0 overflow-hidden"
          style={{ width: 420 * scale, height: 300 * scale }}
        >
          <div
            className="absolute left-0 top-0 origin-top-left"
            style={{ transform: `scale(${scale})` }}
          >
            <CreateEventWalkthrough playing={playing} kind={media.id} />
          </div>
        </div>
      ) : media.type === "video" ? (
        <video
          ref={video}
          src={media.src}
          poster={media.poster}
          aria-label={media.label}
          muted
          loop
          playsInline
          className="h-full w-full object-contain"
        />
      ) : media.type === "gif" || media.type === "image" ? (
        <img src={media.src} alt={media.label} className="h-full w-full object-contain" />
      ) : (
        <p className="p-3 text-center text-xs text-muted-foreground">Demonstration coming soon</p>
      )}
    </div>
  );
}

const iconBtn =
  "grid h-5 w-5 sm:h-5 sm:w-5 shrink-0 p-0 tracking-normal [&_svg]:size-3 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40";

export function ContextualTips({ screen, context, open, onOpenChange }: ContextualTipsProps) {
  const tips = tipsFor(screen, context);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const safeIndex = Math.min(index, Math.max(0, tips.length - 1));
  const tip = tips[safeIndex];
  const total = tips.length;

  useEffect(() => {
    if (open) setPlaying(!prefersReducedMotion());
  }, [open]);

  if (!open || !tip) return null;
  const hasMedia = tip.media.type !== "placeholder";

  const close = () => {
    setTipsDismissed(screen, true);
    onOpenChange(false);
  };

  return (
    <section
      role="complementary"
      aria-label="Tip"
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
        if (e.key === "ArrowRight" && safeIndex < total - 1) setIndex(safeIndex + 1);
        if (e.key === "ArrowLeft" && safeIndex > 0) setIndex(safeIndex - 1);
      }}
      className={cn(
        "fixed z-40 flex min-h-[200px] rounded-2xl bg-popover text-popover-foreground shadow-lg",
        "bottom-[calc(3.5rem+env(safe-area-inset-bottom)+12px)] right-[max(12px,env(safe-area-inset-right))] w-[calc(100vw-24px)] max-w-[660px]",
        "sm:right-[max(20px,env(safe-area-inset-right))] sm:h-[200px] sm:w-[calc(100vw-40px)] md:bottom-[max(20px,env(safe-area-inset-bottom))]",
        "animate-in fade-in slide-in-from-bottom-2 duration-200 motion-reduce:animate-none",
      )}
    >
      {hasMedia ? <TipMediaThumb key={tip.id} media={tip.media} playing={playing} /> : null}

      <div className="flex min-w-0 flex-1 flex-col px-2.5 py-3">
        <div className="flex items-center gap-1">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-background px-1.5 py-0.5 text-xs font-medium">
            <Lightbulb className="size-3" aria-hidden="true" />
            Tip
          </span>
          {total > 1 ? (
            <span className="text-[10px] whitespace-nowrap tabular-nums text-muted-foreground">
              {safeIndex + 1} of {total}
            </span>
          ) : null}
          <div className="ml-auto flex items-center">
            {total > 1 ? (
              <Button
                variant="ghost"
                size="icon"
                type="button"
                title="Previous tip"
                aria-label="Previous tip"
                className={iconBtn}
                disabled={safeIndex === 0}
                onClick={() => setIndex(safeIndex - 1)}
              >
                <ChevronLeft className="size-4" />
              </Button>
            ) : null}
            {hasMedia && (tip.media.type === "walkthrough" || tip.media.type === "video") ? (
              <Button
                variant="ghost"
                size="icon"
                type="button"
                title={playing ? "Pause demonstration" : "Play demonstration"}
                aria-label={playing ? "Pause demonstration" : "Play demonstration"}
                className={iconBtn}
                onClick={() => setPlaying((p) => !p)}
              >
                {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
              </Button>
            ) : null}
            {total > 1 ? (
              <Button
                variant="ghost"
                size="icon"
                type="button"
                title="Next tip"
                aria-label="Next tip"
                className={iconBtn}
                disabled={safeIndex >= total - 1}
                onClick={() => setIndex(safeIndex + 1)}
              >
                <ChevronRight className="size-4" />
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="icon"
              type="button"
              title="Close tip"
              aria-label="Close tip"
              className={iconBtn}
              onClick={close}
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>

        <h2 className="mt-2.5 text-[0.875rem] font-semibold leading-snug">{tip.title}</h2>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{tip.description}</p>

        <div className="mt-auto flex items-center justify-between gap-2 pt-2">
          {total > 1 ? (
            <div className="flex gap-1" aria-hidden="true">
              {tips.map((t, i) => (
                <span
                  key={t.id}
                  className={cn(
                    "h-1.5 rounded-full",
                    i === safeIndex ? "w-3.5 bg-primary" : "w-1.5 bg-border",
                  )}
                />
              ))}
            </div>
          ) : (
            <span />
          )}
        </div>
      </div>
    </section>
  );
}

/** Small header control that reopens a screen's tips. */
export function TipsButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Show tips"
      className="h-9 w-9 rounded-lg"
      onClick={onClick}
    >
      <Lightbulb className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
}

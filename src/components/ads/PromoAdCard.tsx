// Floating promotional card for public spectator pages only. Modelled on the
// ContextualTips card: fixed, no backdrop, page stays interactive.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  chooseAdCorner,
  isSafeDestinationUrl,
  type AdCorner,
  type AdSlot,
  type Box,
  type PromoAd,
} from "@/lib/ads/ads";
import { registerFloatingAdVisible } from "@/lib/ads/floating-ad-visibility";
import { getPublicAd } from "@/services/ads/ads.functions";

import "@/styles/sponsored-ads.css";

const DISMISS_PREFIX = "cm-promo-dismissed:";

export function isAdDismissed(id: string): boolean {
  try {
    return window.sessionStorage.getItem(DISMISS_PREFIX + id) === "1";
  } catch {
    return false;
  }
}

function dismissAd(id: string) {
  try {
    window.sessionStorage.setItem(DISMISS_PREFIX + id, "1");
  } catch {
    /* storage unavailable: closing still hides it for this view */
  }
}

/** Loads eligible ads for the page's slots and renders the first usable one. */
export function PublicPromoAd({ slots }: { slots: AdSlot[] }) {
  const load = useServerFn(getPublicAd);
  const { data } = useQuery({
    queryKey: ["public-promo-ad", slots],
    queryFn: () => load({ data: { slots } }),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  return <PromoAdRotator ads={data ?? []} />;
}

/** Shows one card at a time; skips dismissed or broken ads so another eligible ad can show. */
export function PromoAdRotator({ ads }: { ads: PromoAd[] }) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  if (!hydrated) return null;
  const ad = ads.find((a) => !skipped.includes(a.id) && !isAdDismissed(a.id));
  if (!ad) return null;
  return <PromoAdCard key={ad.id} ad={ad} onUnavailable={() => setSkipped((s) => [...s, ad.id])} />;
}

// Critical controls the card must never cover: the AI chat, the page header
// (tabs, round picker, print/back) and the standings search. Table rows and
// text may sit beneath the floating card, as with the contextual tips card.
const OBSTACLE_SELECTOR = [
  // The Square AI launcher (.square-ai-fab) hides while a card shows and yields
  // its corner, so it is not an obstacle; the open chat (.square-ai) still is.
  ".square-ai",
  "[data-fullpage-campaign]",
  ".tournament-public main > header a",
  ".tournament-public main > header button",
  ".tournament-public main input",
  ".tournament-public main select",
].join(",");

/** Only fixed/sticky controls can stay under the card; scrolling content passes beneath it. */
function isPinned(el: Element): boolean {
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    const pos = getComputedStyle(n).position;
    if (pos === "fixed" || pos === "sticky") return true;
  }
  return false;
}

export function PromoAdCard({ ad, onUnavailable }: { ad: PromoAd; onUnavailable?: () => void }) {
  // Rendered only after hydration (PromoAdRotator), so reading dismissal here is safe
  // and lets a replacement card claim visibility in the same commit (no AI flash).
  const [visible, setVisible] = useState(() => !isAdDismissed(ad.id));
  const [imageFailed, setImageFailed] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const [corner, setCorner] = useState<AdCorner | null>("right");
  const obstructed = corner === null;
  const headline = ad.headline?.trim();

  useEffect(() => {
    setVisible(!isAdDismissed(ad.id));
  }, [ad.id]);

  // Prefer bottom-right; fall back to bottom-left when a control is covered.
  // Visibility (not dismissal) changes so reading/scrolling never closes an ad.
  useEffect(() => {
    const card = cardRef.current;
    if (!visible || !card) return;
    let frame = 0;
    const check = () => {
      const r = card.getBoundingClientRect();
      const vw = window.innerWidth || document.documentElement.clientWidth;
      const inset = vw > 560 ? 20 : 12;
      const w = r.width;
      const box = (left: number): Box => ({ left, right: left + w, top: r.top, bottom: r.bottom });
      const candidates = { right: box(vw - inset - w), left: box(inset) };
      const obstacles: Box[] = [];
      document.querySelectorAll(OBSTACLE_SELECTOR).forEach((el) => {
        if (card.contains(el) || !isPinned(el)) return;
        const o = el.getBoundingClientRect();
        if (o.width > 0 && o.height > 0) obstacles.push(o);
      });
      setCorner(chooseAdCorner(candidates, obstacles));
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(check);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(card);
    document.querySelectorAll(".tournament-public main").forEach((el) => observer.observe(el));
    const mutations = new MutationObserver(schedule);
    mutations.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    check();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      mutations.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, [visible, imageFailed]);

  // Allowlist is enforced by the database read policy and server; here only URL safety.
  const unsafe = !isSafeDestinationUrl(ad.destination_url);
  const shown = visible && !imageFailed && !unsafe && !obstructed;
  // Layout effect: release of a dismissed card and claim by the next one land before paint.
  useLayoutEffect(() => (shown ? registerFloatingAdVisible() : undefined), [shown]);
  useEffect(() => {
    if (imageFailed || unsafe) onUnavailable?.();
  }, [imageFailed, unsafe, onUnavailable]);

  if (!visible || imageFailed || unsafe) return null;

  const close = () => {
    dismissAd(ad.id);
    setVisible(false);
    onUnavailable?.();
  };
  const linkProps = {
    href: ad.destination_url,
    target: "_blank",
    rel: "noopener noreferrer sponsored nofollow",
  } as const;

  return (
    <aside
      ref={cardRef}
      role="complementary"
      aria-label="Sponsored"
      aria-hidden={obstructed || undefined}
      data-testid="promo-ad-card"
      data-corner={corner ?? "hidden"}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
      onTouchStart={(e) => {
        const touch = e.touches[0];
        touchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
      }}
      onTouchEnd={(e) => {
        const start = touchStart.current;
        const end = e.changedTouches[0];
        touchStart.current = null;
        if (
          start &&
          end &&
          end.clientY - start.y > 70 &&
          end.clientY - start.y > Math.abs(end.clientX - start.x)
        )
          close();
      }}
      onTouchCancel={() => {
        touchStart.current = null;
      }}
      className={cn(
        "promo-ad-card sponsored-popup no-print",
        obstructed && "invisible pointer-events-none",
      )}
    >
      <div className="sponsored-popup-media">
        <a {...linkProps} aria-label={`${headline || ad.name} (opens in new tab)`}>
          <img
            src={ad.image_url}
            alt={headline || ad.name}
            loading="lazy"
            onError={() => setImageFailed(true)}
          />
        </a>
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label="Close sponsored message"
          title="Close"
          onClick={close}
          className="sponsored-image-close shrink-0"
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className="sponsored-popup-body">
        <div className="sponsored-identity">
          <span className="sponsored-avatar" aria-hidden="true">
            {(ad.advertiser.trim()[0] || "A").toUpperCase()}
          </span>
          <span className="sponsored-name">{ad.advertiser}</span>
          <span className="sponsored-tag">Sponsored</span>
        </div>
        <h3>{headline || ad.name}</h3>
        <Button asChild className="sponsored-cta">
          <a {...linkProps} aria-label={`${ad.cta_label} (opens in new tab)`}>
            <span>{ad.cta_label}</span>
            <ExternalLink className="shrink-0" aria-hidden="true" />
          </a>
        </Button>
      </div>
    </aside>
  );
}

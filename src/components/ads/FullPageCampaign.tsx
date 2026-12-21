// Full-page sponsored campaign overlay. Independent of PromoAdCard: its own
// query, its own seen-store, its own Realtime channel. Mount only on public
// event and tournament pages (never under _authenticated, except the explicit admin
// preview, which never touches the seen-store).
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { markSeen, nextCampaign, readSeen, type PublicCampaign } from "@/lib/ads/campaigns";
import { CAMPAIGN_BROADCAST_EVENT, CAMPAIGN_BROADCAST_TOPIC } from "@/lib/ads/campaign-signal";
import { getLiveCampaigns } from "@/services/ads/campaigns.functions";

import "@/styles/sponsored-ads.css";

export const LIVE_CAMPAIGNS_KEY = ["public-fullpage-campaigns"] as const;
const POLL_MS = 60_000;

export function FullPageCampaignOverlay({
  campaign,
  open,
  onClose,
  onShown,
}: {
  campaign: PublicCampaign;
  open: boolean;
  onClose: () => void;
  onShown?: () => void;
}) {
  const shownRef = useRef(false);
  useEffect(() => {
    if (open && !shownRef.current) {
      shownRef.current = true;
      onShown?.();
    }
  }, [open, onShown]);

  let advertiser = "Sponsor";
  try {
    advertiser = new URL(campaign.destination_url).hostname.replace(/^www\./, "");
  } catch {
    /* Delivery validation excludes invalid links. */
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[90] bg-background" />
        <DialogPrimitive.Content
          aria-describedby={campaign.body ? "fp-campaign-body" : undefined}
          data-fullpage-campaign
          className="sponsored-fullscreen no-print"
        >
          <div className="sponsored-fullscreen-top">
            <div className="sponsored-identity">
              <span className="sponsored-avatar" aria-hidden="true">
                {advertiser[0]?.toUpperCase()}
              </span>
              <span className="sponsored-name">{advertiser}</span>
              <span className="sponsored-tag">Sponsored</span>
            </div>
            <DialogPrimitive.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label="Close sponsored campaign"
                title="Close"
                className="sponsored-fullscreen-close shrink-0"
              >
                <X aria-hidden="true" />
              </Button>
            </DialogPrimitive.Close>
          </div>
          <div className="sponsored-fullscreen-main">
            <div className="sponsored-fullscreen-media">
              <img src={campaign.image_url} alt="" decoding="async" />
            </div>
            <div className="sponsored-fullscreen-copy">
              <DialogPrimitive.Title>{campaign.headline}</DialogPrimitive.Title>
              {campaign.body ? (
                <DialogPrimitive.Description asChild>
                  <p id="fp-campaign-body">{campaign.body}</p>
                </DialogPrimitive.Description>
              ) : null}
              <div className="sponsored-fullscreen-bar">
                <Button asChild className="sponsored-cta">
                  <a
                    href={campaign.destination_url}
                    target="_blank"
                    rel="noopener noreferrer sponsored"
                    onClick={onClose}
                  >
                    <span>{campaign.cta_label}</span>
                    <ExternalLink aria-hidden="true" />
                  </a>
                </Button>
                <small>Opens the advertiser’s site in a new tab.</small>
              </div>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/**
 * Any change signal, reconnect, tab return or network return re-reads the
 * server (debounced, so bursts of duplicate signals cause one fetch).
 */
export function useCampaignSignals(onChange: () => void) {
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const fire = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => cb.current(), 300);
    };
    const signals = supabase
      .channel(`fullpage-campaign-signals:${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "promo_campaign_signals" },
        fire,
      )
      .subscribe((state) => {
        // (Re)connected: reconcile anything missed while offline.
        if (state === "SUBSCRIBED") fire();
      });
    const broadcast = supabase
      .channel(CAMPAIGN_BROADCAST_TOPIC)
      .on("broadcast", { event: CAMPAIGN_BROADCAST_EVENT }, fire)
      .subscribe();
    const onVisible = () => {
      if (document.visibilityState === "visible") fire();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", fire);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", fire);
      void supabase.removeChannel(signals);
      void supabase.removeChannel(broadcast);
    };
  }, []);
}

export function PublicFullPageCampaign() {
  const qc = useQueryClient();
  const load = useServerFn(getLiveCampaigns);
  const { data } = useQuery({
    queryKey: LIVE_CAMPAIGNS_KEY,
    queryFn: () => load(),
    staleTime: 0,
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: false,
  });
  const refetch = () => void qc.invalidateQueries({ queryKey: LIVE_CAMPAIGNS_KEY });
  useCampaignSignals(refetch);

  // Re-check exactly when the next schedule boundary passes.
  const boundary = data?.nextBoundary ?? null;
  useEffect(() => {
    if (!boundary) return;
    const ms = Math.max(new Date(boundary).getTime() - Date.now() + 1000, 1000);
    if (!Number.isFinite(ms) || ms > 2 ** 31 - 1) return;
    const id = setTimeout(() => void qc.invalidateQueries({ queryKey: LIVE_CAMPAIGNS_KEY }), ms);
    return () => clearTimeout(id);
  }, [boundary, data, qc]);

  const [current, setCurrent] = useState<PublicCampaign | null>(null);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  const live = useMemo(() => data?.campaigns ?? [], [data]);
  useEffect(() => {
    if (!hydrated) return;
    if (current) {
      const fresh = live.find((c) => c.id === current.id);
      // Stopped/expired while open: close it (it stays seen).
      if (!fresh) setCurrent(null);
      // Edited while open: show the latest copy without remounting.
      else if (JSON.stringify(fresh) !== JSON.stringify(current)) setCurrent(fresh);
      return;
    }
    setCurrent(nextCampaign(live, readSeen()));
  }, [live, current, hydrated]);

  if (!current) return null;
  return (
    <FullPageCampaignOverlay
      key={current.id}
      campaign={current}
      open
      onShown={() => markSeen(current.id)}
      onClose={() => {
        markSeen(current.id);
        setCurrent(null);
      }}
    />
  );
}

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { HypeFlameIcon } from "@/components/icons/HypeFlameIcon";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  addListingHype,
  getListingHypeStates,
  removeListingHype,
  type ListingHypeStatesResult,
  type ListingType,
} from "@/services/public/listingHypes.functions";

function loginRedirectPath() {
  if (typeof window === "undefined") return "/tournaments";
  return `${window.location.pathname}${window.location.search}`;
}

export interface HypeButtonProps {
  listingType: ListingType;
  listingId: string;
  listingName: string;
  count: number;
  hyped: boolean;
  eligible?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
  onStateChange?: (next: { count: number; hyped: boolean }) => void;
}

/**
 * Join the Hype pill. State only changes after the server confirms the write,
 * so failed requests never leave an optimistic count behind. Guests are sent
 * to the existing login flow and return to the same page; nothing is hyped
 * automatically on login.
 */
export function HypeButton({
  listingType,
  listingId,
  listingName,
  count,
  hyped,
  eligible = true,
  size = "md",
  className,
  onStateChange,
}: HypeButtonProps) {
  const [isHyped, setIsHyped] = useState(hyped);
  const [hypeCount, setHypeCount] = useState(count);
  const [pending, setPending] = useState(false);
  const navigate = useNavigate();
  const addHype = useServerFn(addListingHype);
  const removeHype = useServerFn(removeListingHype);

  useEffect(() => {
    setIsHyped(hyped);
    setHypeCount(count);
  }, [hyped, count, listingType, listingId]);

  async function handleClick() {
    if (pending || !eligible) return;

    let hasSession = false;
    try {
      const { data } = await supabase.auth.getSession();
      hasSession = Boolean(data.session);
    } catch {
      hasSession = false;
    }
    if (!hasSession) {
      void navigate({ to: "/auth", search: { redirect: loginRedirectPath() } });
      return;
    }

    setPending(true);
    try {
      const result = isHyped
        ? await removeHype({ data: { listing_type: listingType, listing_id: listingId } })
        : await addHype({ data: { listing_type: listingType, listing_id: listingId } });
      const nextCount = Number.isFinite(result.hype_count) ? result.hype_count : hypeCount;
      setIsHyped(result.viewer_hyped);
      setHypeCount(nextCount);
      onStateChange?.({ count: nextCount, hyped: result.viewer_hyped });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (/unauthori[sz]ed|sign in/i.test(message)) {
        void navigate({ to: "/auth", search: { redirect: loginRedirectPath() } });
      } else {
        toast.error(message || "Could not update hype. Please try again.");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      className={cn(
        "hype-pill",
        size === "sm" && "hype-pill--sm",
        size === "lg" && "hype-pill--lg",
        isHyped && "is-hyped",
        className,
      )}
      aria-pressed={isHyped}
      aria-busy={pending || undefined}
      disabled={pending || !eligible}
      data-listing-type={listingType}
      data-listing-id={listingId}
      data-hype-state={isHyped ? "hyped" : "idle"}
      onClick={() => void handleClick()}
    >
      <HypeFlameIcon className="hype-pill-flame" />
      <span className="hype-pill-label">{isHyped ? "Hyped" : "Join the Hype"}</span>
      <span className="hype-pill-count">{`\u00b7 ${hypeCount}`}</span>
      <span className="sr-only">{` for ${listingName}`}</span>
    </button>
  );
}

/** Detail-page variant: loads the current aggregate count and viewer state. */
export function ListingHypeButton({
  listingType,
  listingId,
  listingName,
  size = "lg",
  className,
}: {
  listingType: ListingType;
  listingId: string;
  listingName: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const fetchStates = useServerFn(getListingHypeStates);
  const queryClient = useQueryClient();
  const queryKey = ["listing-hype-state", listingType, listingId] as const;
  const query = useQuery({
    queryKey,
    queryFn: () => fetchStates({ data: { listing_type: listingType, listing_ids: [listingId] } }),
    staleTime: 30_000,
    retry: false,
  });

  const state = query.data?.states.find((item) => item.listing_id === listingId);
  if (!query.data?.available || !state) return null;

  return (
    <HypeButton
      listingType={listingType}
      listingId={listingId}
      listingName={listingName}
      count={state.hype_count}
      hyped={state.viewer_hyped}
      eligible={state.eligible}
      size={size}
      className={className}
      onStateChange={({ count, hyped }) => {
        queryClient.setQueryData<ListingHypeStatesResult>(queryKey, (current) =>
          current
            ? {
                ...current,
                states: current.states.map((item) =>
                  item.listing_id === listingId
                    ? { ...item, hype_count: count, viewer_hyped: hyped }
                    : item,
                ),
              }
            : current,
        );
      }}
    />
  );
}

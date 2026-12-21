import type { ReactNode } from "react";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { OfflinePage } from "@/components/network/OfflinePage";

/**
 * Renders the offline experience as an overlay above the live application.
 * The app tree stays mounted, so the current route is preserved and recovery
 * needs no page reload.
 */
export function OfflineBoundary({ children }: { children: ReactNode }) {
  const { online, recheck } = useNetworkStatus();
  return (
    <>
      {children}
      {!online && <OfflinePage onRetry={recheck} />}
    </>
  );
}

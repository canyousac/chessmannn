import { useState } from "react";
import { WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProductLogo } from "@/components/brand/ProductLogo";
import { PRODUCT_NAME } from "@/lib/brand";

export function OfflinePage({ onRetry }: { onRetry: () => boolean }) {
  const [stillOffline, setStillOffline] = useState(false);

  const handleRetry = () => {
    const online = onRetry();
    setStillOffline(!online);
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="offline-heading"
      aria-describedby="offline-description"
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-background px-6 py-10"
    >
      <div className="flex w-full max-w-sm flex-col items-center text-center">
        <span className="inline-flex items-center gap-2 text-foreground">
          <ProductLogo className="h-8 w-auto shrink-0" />
          <span className="type-callout font-medium">{PRODUCT_NAME}</span>
        </span>

        <WifiOff className="mt-8 h-6 w-6 text-muted-foreground" aria-hidden="true" />

        <h1 id="offline-heading" className="mt-4 type-title-3 font-semibold sm:text-2xl">
          No internet connection
        </h1>
        <p
          id="offline-description"
          className="mt-2 type-subheadline leading-relaxed text-muted-foreground"
        >
          You&apos;re offline right now. Check your internet connection and try again.
        </p>

        <Button className="mt-6 w-full sm:w-auto" onClick={handleRetry} aria-label="Try again">
          Try again
        </Button>

        <p
          role="status"
          aria-live="polite"
          className="mt-3 min-h-5 type-caption-1 text-muted-foreground"
        >
          {stillOffline ? "Still no connection. We'll reconnect automatically." : ""}
        </p>
      </div>
    </div>
  );
}

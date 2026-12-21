import { useEffect, useState } from "react";

import {
  hasRecoveryProtectedInput,
  isStaleChunkError,
  recoverFromStaleChunk,
} from "@/lib/errors/stale-chunk";
import { reportLovableError } from "@/lib/lovable-error-reporting";
import { reportDeploymentEvent } from "@/lib/errors/deployment-diagnostics";
import { Button } from "@/components/ui/button";
import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";

/** Neutral full-screen spinner shared by route pending states and chunk recovery. */
export function AppLoadingScreen({ label = "Loading…" }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-screen items-center justify-center bg-background px-4"
    >
      <div className="flex flex-col items-center gap-3">
        <ChessManagerLogo className="h-12 w-52 text-foreground" />
        <span
          aria-hidden
          className="h-6 w-6 animate-spin motion-reduce:animate-none rounded-full border-2 border-muted-foreground/30 border-t-foreground"
        />
        <span className="text-sm text-muted-foreground">{label}</span>
      </div>
    </div>
  );
}

type Props = {
  error: unknown;
  onRetry: () => void;
};

/**
 * Root error boundary body. A stale deployment chunk is classified during
 * render so the fatal card never paints for it; the reload itself runs in an
 * effect. If the reload guard refuses (a recovery already ran in the cooldown
 * window), the real error card is shown and reported instead of looping.
 */
export function RootErrorView({ error, onRetry }: Props) {
  const stale = isStaleChunkError(error);
  const [recovering, setRecovering] = useState(stale);

  useEffect(() => {
    if (stale && recoverFromStaleChunk()) {
      setRecovering(true);
      return;
    }
    setRecovering(false);
    reportDeploymentEvent("route_failure");
    console.error(error);
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error, stale]);

  if (recovering) return <AppLoadingScreen label="Updating to the latest version…" />;

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {stale && hasRecoveryProtectedInput()
            ? "Your entered information was not refreshed automatically. Reload only when you are ready to discard it."
            : stale
              ? "The updated page could not be downloaded. Check your connection and try again."
              : "Something went wrong on our end. You can try again or head back home."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button
            onClick={() => {
              if (!stale) return onRetry();
              if (
                hasRecoveryProtectedInput() &&
                !window.confirm("Reload and discard entered information?")
              )
                return;
              window.location.reload();
            }}
          >
            Try again
          </Button>
          <Button asChild variant="outline">
            <a
              href="/"
              onClick={(event) => {
                if (
                  hasRecoveryProtectedInput() &&
                  !window.confirm("Go home and discard entered information?")
                )
                  event.preventDefault();
              }}
            >
              Go home
            </a>
          </Button>
        </div>
      </div>
    </div>
  );
}

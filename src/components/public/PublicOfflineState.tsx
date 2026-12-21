import { Link } from "@tanstack/react-router";
import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";
import { PRODUCT_NAME } from "@/lib/brand";
import type { PublicEntityKind } from "@/services/public/visibility";

interface OfflineCopy {
  heading: string;
  body: string;
  note: string;
}

/**
 * Entity-specific wording for the shared offline surface. Deliberately free of
 * error language: the link is valid, the page is simply not live right now.
 */
export function offlineCopy(entity: PublicEntityKind): OfflineCopy {
  if (entity === "event") {
    return {
      heading: "This event page is offline",
      body: "The organizer has taken this event page offline for now. The link keeps working — check back once it is published again.",
      note: "Nothing is lost: schedule, sections and results return with the page.",
    };
  }
  return {
    heading: "This tournament page is offline",
    body: "The organizer has taken this tournament page offline for now. The link keeps working — standings and pairings return once it is published again.",
    note: "Nothing is lost: players, rounds and results return with the page.",
  };
}

/**
 * Shared public offline state for event and tournament URLs.
 *
 * Mirrors the sign-in page treatment: ChessManager wordmark, a soft radial
 * wash, the masked chess illustration, display typography and semantic theme
 * tokens only — so it reads as part of the product in both light and dark
 * themes rather than as an error screen.
 */
export function PublicOfflineState({ entity }: { entity: PublicEntityKind }) {
  const copy = offlineCopy(entity);

  return (
    <main className="bg-background text-foreground relative flex min-h-screen flex-col overflow-hidden px-5 py-8 sm:px-10 sm:py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,color-mix(in_oklab,var(--primary)_12%,transparent),transparent_62%)]"
      />

      <header className="relative flex items-center justify-between">
        <ChessManagerLogo className="h-8 w-auto" />
      </header>

      <div className="relative flex flex-1 items-center justify-center py-10">
        <div className="w-full max-w-xl text-center">
          <div
            role="img"
            aria-label={`${PRODUCT_NAME} chess illustration`}
            className="bg-foreground/90 motion-safe:transition-opacity mx-auto aspect-square w-full max-w-[13rem] opacity-70 sm:max-w-[16rem]"
            style={{
              maskImage: "url(/chessmanager-hero-illustration.svg)",
              WebkitMaskImage: "url(/chessmanager-hero-illustration.svg)",
              maskRepeat: "no-repeat",
              WebkitMaskRepeat: "no-repeat",
              maskSize: "contain",
              WebkitMaskSize: "contain",
              maskPosition: "center",
              WebkitMaskPosition: "center",
            }}
          />

          <h1 className="font-display mt-8 text-2xl font-semibold tracking-tight text-balance sm:text-3xl lg:text-4xl">
            {copy.heading}
          </h1>
          <p className="text-muted-foreground mx-auto mt-4 max-w-md text-sm leading-relaxed sm:text-base">
            {copy.body}
          </p>
          <p className="text-muted-foreground/80 mt-3 text-xs sm:text-sm">{copy.note}</p>

          <div className="mt-8">
            <Link
              to="/"
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-md text-sm font-medium underline underline-offset-4 focus-visible:ring-2 focus-visible:outline-none"
            >
              Go to {PRODUCT_NAME}
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}

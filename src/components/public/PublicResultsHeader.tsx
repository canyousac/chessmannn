import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";
import { PublicAppearanceMenuButton } from "@/components/public/PublicAppearanceControls";
import { landingSectionHref, type LandingSection } from "@/lib/public/landing-sections";
import { cn } from "@/lib/utils";

/** The shared public brand and navigation header for standings and discovery. */
export function PublicResultsHeader({
  appearanceControls = false,
  activePage,
  actions,
  className,
  showMarketingNav = true,
}: {
  appearanceControls?: boolean;
  activePage?: "tournaments" | "landing";
  actions?: ReactNode;
  className?: string;
  /** Registration surfaces keep the brand and Tournaments link only. */
  showMarketingNav?: boolean;
}) {
  const navClass =
    "rounded-full px-2 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

  const sectionHref = (section: LandingSection) =>
    activePage === "landing" ? `#${section}` : landingSectionHref(section);

  return (
    <header className={cn("border-b border-border/70 bg-card/40", className)}>
      <div className="mx-auto flex min-h-12 w-full max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2 sm:px-6">
        <Link to="/" aria-label="ChessManager home" className="shrink-0">
          <ChessManagerLogo className="block h-7 w-auto" />
        </Link>
        <nav
          aria-label="Main navigation"
          className="order-3 flex w-full basis-full items-center gap-1 overflow-x-auto md:order-none md:ml-auto md:w-auto md:basis-auto md:overflow-visible"
        >
          <Link
            to="/tournaments"
            aria-current={activePage === "tournaments" ? "page" : undefined}
            className={cn(
              navClass,
              activePage === "tournaments" && "bg-primary/10 font-semibold text-primary",
            )}
          >
            Tournaments
          </Link>
          {showMarketingNav ? (
            <>
              <a className={navClass} href={sectionHref("features")}>
                Features
              </a>
              <a className={navClass} href={sectionHref("how")}>
                How it works
              </a>
              <Link className={navClass} to="/support" search={{ page: "help" }}>
                Docs
              </Link>
            </>
          ) : null}
        </nav>
        <div className="ml-auto flex shrink-0 items-center">
          {actions ??
            (appearanceControls ? (
              <PublicAppearanceMenuButton />
            ) : (
              <span className="text-xs text-muted-foreground">Official results portal</span>
            ))}
        </div>
      </div>
    </header>
  );
}

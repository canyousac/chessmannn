import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";
import { PublicAppearanceMenuButton } from "@/components/public/PublicAppearanceControls";
import { cn } from "@/lib/utils";

/**
 * Shared public-results brand bar used across the anonymous spectator surface.
 *
 * Keep this component as the single source of truth for the header that appears
 * on public event and tournament pages so future branding changes apply
 * everywhere automatically. The appearance toggle (which owns the theme switch
 * inside its panel) sits at the trailing edge on desktop.
 */
export function PublicResultsHeader({
  appearanceControls = false,
}: {
  appearanceControls?: boolean;
}) {
  return (
    <header className="border-b border-border/70 bg-card/40">
      <div className="mx-auto flex h-12 w-full max-w-5xl items-center gap-3 px-4 sm:px-6">
        <ChessManagerLogo
          className={cn("h-7 w-auto min-w-0 shrink", appearanceControls && "hidden md:block")}
        />
        {appearanceControls ? (
          <PublicAppearanceMenuButton />
        ) : (
          <span className="ml-auto shrink-0 text-xs text-muted-foreground">
            Official results portal
          </span>
        )}
      </div>
    </header>
  );
}

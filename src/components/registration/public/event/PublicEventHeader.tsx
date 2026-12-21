// Very compact public header for the event registration page.
//
// Presentation only. No admin navigation, no organizer UI: just the product
// identity and, when known, the organizer line. Sharing lives on the title row.
// Appearance controls match the public results pages: one toggle that opens the
// left panel (brand on top, Appearance + theme switch at the bottom). The toggle
// leads on mobile and sits top-right on desktop; there is no separate switch.

import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";
import { PublicAppearanceMenuButton } from "@/components/public/PublicAppearanceControls";

export interface PublicEventHeaderProps {
  /** Event name (kept for API compatibility with callers). */
  title: string;
  /** Organizer / academy line, rendered when known. */
  organizer?: string | null;
}

export function PublicEventHeader({ organizer }: PublicEventHeaderProps) {
  return (
    <header className="bg-background/90 sticky top-0 z-30 border-b backdrop-blur">
      <div className="mx-auto flex min-w-0 items-center gap-3 px-4 py-2 sm:px-6">
        <ChessManagerLogo className="hidden h-7 w-auto min-w-0 shrink md:block" />
        {organizer ? (
          <>
            <span aria-hidden className="text-muted-foreground/50 hidden sm:inline">
              |
            </span>
            <span className="text-muted-foreground hidden min-w-0 truncate text-sm sm:inline">
              {organizer}
            </span>
          </>
        ) : null}
        <PublicAppearanceMenuButton />
      </div>
    </header>
  );
}

// Fixed mobile bottom navigation (small screens only).
//
// Every destination is an existing production route; "More" opens the existing
// mobile navigation sheet rather than a new page. Hidden from `md:` upwards, so
// the desktop sidebar layout is untouched.

import { Link, useRouterState } from "@tanstack/react-router";
import { ClipboardText, DotsThree, Trophy, UsersThree, type Icon } from "@phosphor-icons/react";

import { cn } from "@/lib/utils";

const ITEMS = [
  { to: "/workspace/tournaments", label: "Tournaments", icon: Trophy },
  { to: "/registrations", label: "Registrations", icon: ClipboardText },
  { to: "/clubs", label: "Clubs", icon: UsersThree },
] as const satisfies readonly { to: string; label: string; icon: Icon }[];

export function isMobileNavItemActive(itemPath: string, pathname: string): boolean {
  if (itemPath === "/workspace/tournaments") {
    return (
      pathname === "/workspace/tournaments" ||
      pathname.startsWith("/tournaments/") ||
      pathname === "/events" ||
      pathname.startsWith("/events/")
    );
  }

  return pathname === itemPath || pathname.startsWith(`${itemPath}/`);
}

export function MobileBottomNav({
  onMore,
  isOrbiterMember = false,
}: {
  onMore: () => void;
  /** Arbiters use the same bar, limited to the areas their role covers. */
  isOrbiterMember?: boolean;
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const items = isOrbiterMember
    ? ITEMS.filter((item) => item.to === "/workspace/tournaments")
    : ITEMS;
  // "More" is not a route: it reflects any secondary destination.
  const moreActive = !items.some((item) => isMobileNavItemActive(item.to, pathname));

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <ul className={cn("grid", isOrbiterMember ? "grid-cols-2" : "grid-cols-4")}>
        {items.map((item) => {
          const active = isMobileNavItemActive(item.to, pathname);
          return (
            <li key={item.to}>
              <Link
                to={item.to}
                {...(item.to === "/registrations" ? { search: { tab: "all" as const } } : {})}
                aria-current={active ? "page" : undefined}
                data-tour={`nav-${item.to.slice(1)}`}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-1 text-[0.625rem] font-medium",
                  active ? "text-primary" : "text-text-muted",
                )}
              >
                <item.icon className="size-5" weight="duotone" aria-hidden="true" />
                {item.label}
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={onMore}
            data-tour="nav-more"
            aria-current={moreActive ? "page" : undefined}
            className={cn(
              "flex min-h-14 w-full flex-col items-center justify-center gap-1 text-[0.625rem] font-medium",
              moreActive ? "text-primary" : "text-text-muted",
            )}
          >
            <DotsThree className="size-5" weight="duotone" aria-hidden="true" />
            More
          </button>
        </li>
      </ul>
    </nav>
  );
}

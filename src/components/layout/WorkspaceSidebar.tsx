import { Link, useRouterState } from "@tanstack/react-router";
import {
  Bell,
  ClipboardText,
  CreditCard,
  GearSix,
  Megaphone,
  ShieldCheck,
  Trophy,
  UsersThree,
  type Icon,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { OrganizationAvatar } from "@/components/organization/OrganizationAvatar";
import { cn } from "@/lib/utils";

export interface NavItem {
  to: string;
  label: string;
  icon: Icon;
  /** Optional in-page anchor, for settings sections. */
  hash?: string;
  /** Optional search params, e.g. the Settings section to open. */
  search?: Record<string, string>;
}

export const ORGANIZATION_NAV: NavItem[] = [
  { to: "/workspace/tournaments", label: "Tournaments", icon: Trophy },
  // Registration is a top-level workspace, not a tournament property.
  { to: "/registrations", label: "Registrations", icon: ClipboardText },
  // Clubs are reusable player groups inside the organization, not events.
  { to: "/clubs", label: "Clubs", icon: UsersThree },
  { to: "/notifications", label: "Notifications", icon: Bell },
];

/** Academy-admin-only section. Audit trail lives under Staff & Arbiters. */
export const ADMIN_NAV: NavItem[] = [
  { to: "/admin/staff", label: "Staff & Arbiters", icon: ShieldCheck },
];

export const PAYMENTS_NAV: NavItem[] = [
  { to: "/payment-collection", label: "Payments", icon: CreditCard },
];

/** Global-administrator-only: sponsored-card administration (/admin/ads). */
export const HOMEPAGE_LISTINGS_NAV: NavItem[] = [
  { to: "/admin/homepage-listings", label: "Homepage Listings", icon: ClipboardText },
];

export const ADS_NAV: NavItem[] = [{ to: "/admin/ads", label: "Ads", icon: Megaphone }];
export const GLOBAL_ADMIN_NAV: NavItem[] = [...HOMEPAGE_LISTINGS_NAV, ...ADS_NAV];

export const ACCOUNT_NAV: NavItem[] = [{ to: "/settings", label: "Settings", icon: GearSix }];

/**
 * Arbiters work in the SAME workspace, so they get the same Tournaments
 * navigation — just not the organization-wide areas their role never covers.
 * Hiding the links is convenience; the routes and server functions enforce
 * authorization independently.
 */
export const ORBITER_ORGANIZATION_NAV: NavItem[] = ORGANIZATION_NAV.filter(
  (item) => item.to === "/workspace/tournaments",
);

export const ORBITER_ACCOUNT_NAV: NavItem[] = ACCOUNT_NAV.filter((item) => item.to === "/settings");

/** The navigation an Arbiter may use inside the canonical workspace. */
export function organizationNavFor(isOrbiterMember: boolean): NavItem[] {
  return isOrbiterMember ? ORBITER_ORGANIZATION_NAV : ORGANIZATION_NAV;
}

export function accountNavFor(isOrbiterMember: boolean): NavItem[] {
  return isOrbiterMember ? ORBITER_ACCOUNT_NAV : ACCOUNT_NAV;
}

export function isWorkspaceNavItemActive(item: NavItem, pathname: string): boolean {
  if (item.to === "/workspace/tournaments") {
    return (
      pathname === "/workspace/tournaments" ||
      pathname.startsWith("/tournaments/") ||
      pathname.startsWith("/events/")
    );
  }

  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

function NavLinks({
  items,
  collapsed,
  onNavigate,
}: {
  items: NavItem[];
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => {
        const isActive = isWorkspaceNavItemActive(item, pathname);

        return (
          <li key={`${item.to}#${item.hash ?? ""}?${item.search?.["section"] ?? ""}`}>
            <Link
              to={item.to}
              hash={item.hash}
              search={item.search as never}
              onClick={onNavigate}
              title={collapsed ? item.label : undefined}
              aria-label={item.label}
              data-tour={`nav-${item.to.split("/").filter(Boolean).join("-")}`}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "group/nav-item flex min-h-10 items-center gap-2 rounded-md px-2 py-1 type-subheadline text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                collapsed && "justify-center px-1",
                isActive &&
                  "font-medium [&_[data-nav-icon]]:text-sidebar-selected-icon [&_[data-nav-icon]]:group-hover/nav-item:text-sidebar-selected-icon",
              )}
            >
              <span
                data-nav-icon
                className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors duration-200 group-hover/nav-item:text-sidebar-hover-icon"
              >
                <item.icon
                  className={cn("size-5", item.to === "/admin/ads" && "-scale-x-100")}
                  weight="duotone"
                  aria-hidden="true"
                />
              </span>
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function SidebarPanelIcon({ open }: { open: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="relative block h-[17px] w-[19px] rounded-[5px] border-[1.5px] border-current"
    >
      <span
        className={cn(
          "absolute inset-y-[2px] w-px rounded-full bg-current",
          open ? "left-[5px]" : "right-[5px]",
        )}
      />
    </span>
  );
}

export function SidebarContents({
  collapsed,
  organizationName,
  organizationLogoUrl,
  onNavigate,
  onToggleCollapse,
  showAdmin = false,
  isOrbiterMember = false,
  showAds = false,
}: {
  collapsed: boolean;
  organizationName: string;
  organizationLogoUrl?: string | null;
  onNavigate?: () => void;
  onToggleCollapse?: () => void;
  /** True for academy admins/owners; gates the Admin nav section. */
  showAdmin?: boolean;
  /** True for Arbiters: same workspace, Tournaments-only navigation. */
  isOrbiterMember?: boolean;
  /** True for global administrators; gates the Ads nav entry. */
  showAds?: boolean;
}) {
  const brandLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className={cn(
          "group/brand relative flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 transition-colors duration-200 ease-in-out",
          collapsed && "justify-center px-2",
        )}
      >
        {collapsed ? (
          <span className="relative grid h-8 w-8 place-items-center">
            <OrganizationAvatar
              name={organizationName}
              logoUrl={organizationLogoUrl}
              className="h-8 w-8 rounded-full transition-opacity duration-200 ease-in-out group-hover/brand:opacity-0 group-focus-within/brand:opacity-0"
            />
            {onToggleCollapse && (
              <Button
                size="icon"
                variant="ghost"
                className="absolute inset-0 h-8 w-8 opacity-0 transition-opacity duration-200 ease-in-out group-hover/brand:opacity-100 focus-visible:opacity-100"
                onClick={onToggleCollapse}
                aria-label={brandLabel}
              >
                <SidebarPanelIcon open />
              </Button>
            )}
          </span>
        ) : (
          <>
            <OrganizationAvatar
              name={organizationName}
              logoUrl={organizationLogoUrl}
              className="h-8 w-8 rounded-full"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate type-subheadline font-semibold">{organizationName}</div>
            </div>
            {onToggleCollapse && (
              <Button
                size="icon"
                variant="ghost"
                className="hidden h-8 w-8 shrink-0 rounded-lg opacity-0 transition-opacity duration-200 ease-in-out group-hover/sidebar:opacity-100 group-focus-within/sidebar:opacity-100 focus-visible:opacity-100 md:inline-flex"
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleCollapse();
                }}
                aria-label={brandLabel}
              >
                <SidebarPanelIcon open={false} />
              </Button>
            )}
          </>
        )}
      </div>

      <nav
        aria-label="Organization"
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-2"
      >
        <div
          aria-hidden={collapsed}
          className={cn(
            "px-3 pb-1 pt-2 type-caption-1 font-medium uppercase tracking-wide text-muted-foreground transition-opacity duration-150",
            collapsed && "invisible opacity-0",
          )}
        >
          Organization
        </div>
        <NavLinks
          items={organizationNavFor(isOrbiterMember)}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />

        {/* Academy admin only. Hiding the link is convenience — the routes and
            server functions enforce authorization independently. */}
        {showAdmin && (
          <>
            <div
              aria-hidden={collapsed}
              className={cn(
                "px-3 pb-1 pt-4 type-caption-1 font-medium uppercase tracking-wide text-muted-foreground transition-opacity duration-150",
                collapsed && "invisible opacity-0",
              )}
            >
              Admin
            </div>
            <NavLinks items={ADMIN_NAV} collapsed={collapsed} onNavigate={onNavigate} />
          </>
        )}

        {!isOrbiterMember && (
          <div className={cn(showAdmin ? "pt-1" : "pt-4")}>
            <NavLinks items={PAYMENTS_NAV} collapsed={collapsed} onNavigate={onNavigate} />
          </div>
        )}

        {/* Global-administrator links are convenience only; the server functions enforce access. */}
        {showAds && (
          <>
            <div
              aria-hidden={collapsed}
              className={cn(
                "px-3 pb-1 pt-4 type-caption-1 font-medium uppercase tracking-wide text-muted-foreground",
                collapsed && "invisible opacity-0",
              )}
            >
              Global admin
            </div>
            <NavLinks items={GLOBAL_ADMIN_NAV} collapsed={collapsed} onNavigate={onNavigate} />
          </>
        )}
      </nav>

      <nav aria-label="Account" className="overflow-x-hidden border-t border-border p-2">
        <NavLinks
          items={accountNavFor(isOrbiterMember)}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
      </nav>
    </div>
  );
}

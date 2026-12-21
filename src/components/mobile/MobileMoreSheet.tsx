// Mobile "More" navigation sheet (small screens only).
//
// Secondary destinations that used to live in the slide-out sidebar. Every
// entry is an existing production route taken from the sidebar nav definitions.

import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  accountNavFor,
  ADMIN_NAV,
  GLOBAL_ADMIN_NAV,
  PAYMENTS_NAV,
  type NavItem,
} from "@/components/layout/WorkspaceSidebar";

function Section({
  label,
  items,
  onNavigate,
}: {
  label: string;
  items: NavItem[];
  onNavigate: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <section className="space-y-1">
      <h3 className="px-1 type-caption-1 font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </h3>
      <ul className="overflow-hidden rounded-xl border border-hairline bg-surface-0">
        {items.map((item, index) => (
          <li key={`${item.to}?${item.search?.["section"] ?? ""}`}>
            <Link
              to={item.to}
              hash={item.hash}
              search={item.search as never}
              onClick={onNavigate}
              className={
                "flex min-h-12 items-center gap-3 px-4 py-3 type-subheadline text-foreground transition-colors active:bg-accent" +
                (index > 0 ? " border-t border-hairline" : "")
              }
              activeProps={{ "aria-current": "page" }}
            >
              <item.icon className="size-5 shrink-0" weight="duotone" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              <ChevronRight className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MobileMoreSheet({
  open,
  onOpenChange,
  showAdmin = false,
  isOrbiterMember = false,
  showAds = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  showAdmin?: boolean;
  /** True for Arbiters: same sheet, without organization-wide destinations. */
  isOrbiterMember?: boolean;
  /** True for global administrators; gates the Ads section. */
  showAds?: boolean;
}) {
  const close = () => onOpenChange(false);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="max-h-[85dvh] overflow-y-auto rounded-t-2xl px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-4"
      >
        <SheetHeader className="p-0 text-left">
          <SheetTitle className="type-title-3">More</SheetTitle>
        </SheetHeader>
        <div className="mt-4 space-y-5">
          {showAdmin && <Section label="Admin" items={ADMIN_NAV} onNavigate={close} />}
          {!isOrbiterMember && <Section label="Payments" items={PAYMENTS_NAV} onNavigate={close} />}
          {showAds && <Section label="Global admin" items={GLOBAL_ADMIN_NAV} onNavigate={close} />}
          <Section label="Account" items={accountNavFor(isOrbiterMember)} onNavigate={close} />
        </div>
      </SheetContent>
    </Sheet>
  );
}

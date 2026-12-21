// The organizer workspace frame (desktop sidebar, mobile bottom nav + More
// sheet, scrollable main). Shared by the signed-in layout and public /demo so
// both render the exact same responsive application chrome.
import { useCallback, useRef, useState, type ReactNode } from "react";
import { SidebarContents } from "@/components/layout/WorkspaceSidebar";
import { MobileBottomNav } from "@/components/mobile/MobileBottomNav";
import { MobileMoreSheet } from "@/components/mobile/MobileMoreSheet";
import {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  clampSidebarWidth,
  useWorkspaceSidebar,
} from "@/hooks/useWorkspaceSidebar";
import { useSidebarHoverIntent } from "@/hooks/useSidebarHoverIntent";

export function WorkspaceShell({
  organizationName,
  organizationLogoUrl,
  showAdmin,
  isOrbiterMember,
  showAds,
  topRight,
  banner,
  overlays,
  onClickCapture,
  children,
}: {
  organizationName: string;
  organizationLogoUrl: string | null;
  showAdmin: boolean;
  isOrbiterMember: boolean;
  /** True for global administrators; gates the Ads nav entry. */
  showAds?: boolean;
  /** Desktop floating control (the notification bell when signed in). */
  topRight?: ReactNode;
  /** Optional strip above the page (the demo notice). */
  banner?: ReactNode;
  overlays?: ReactNode;
  onClickCapture?: React.MouseEventHandler<HTMLDivElement>;
  children: ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const sidebar = useWorkspaceSidebar();
  const dragging = useRef(false);
  const { hoverOpen, onHoverEnter, onHoverLeave, closeHoverPeek } = useSidebarHoverIntent(
    sidebar.collapsed,
  );

  const startResize = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      dragging.current = true;
      const onMove = (e: PointerEvent) => {
        if (!dragging.current) return;
        sidebar.setWidth(clampSidebarWidth(e.clientX));
      };
      const onUp = () => {
        dragging.current = false;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [sidebar],
  );

  const handleResizeKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") sidebar.setWidth(sidebar.width - 16);
    if (event.key === "ArrowRight") sidebar.setWidth(sidebar.width + 16);
  };

  const asideWidth = sidebar.collapsed ? SIDEBAR_COLLAPSED_WIDTH : sidebar.width;
  const hoverPeek = sidebar.collapsed && hoverOpen;
  const toggleSidebar = () => {
    if (hoverPeek) {
      closeHoverPeek();
      sidebar.setCollapsed(false);
      return;
    }
    sidebar.toggleCollapsed();
  };

  return (
    <div className="flex h-dvh overflow-hidden bg-background" onClickCapture={onClickCapture}>
      <aside
        className="group/sidebar relative z-40 hidden shrink-0 border-r border-border bg-card transition-[width] duration-200 ease-in-out md:block"
        style={{ width: asideWidth }}
        aria-label="Workspace navigation"
        onMouseEnter={onHoverEnter}
        onMouseLeave={onHoverLeave}
      >
        {/* Collapsed rail peeks open on hover as an overlay, without
              shifting the page content. */}
        <div
          className={
            hoverPeek
              ? "absolute inset-y-0 left-0 h-full border-r border-border bg-card shadow-lg transition-[width] duration-200 ease-out"
              : "h-full transition-[width] duration-200 ease-out"
          }
          style={{ width: hoverPeek ? sidebar.width : "100%" }}
        >
          <SidebarContents
            collapsed={sidebar.collapsed && !hoverPeek}
            organizationName={organizationName}
            organizationLogoUrl={organizationLogoUrl}
            showAdmin={showAdmin}
            isOrbiterMember={isOrbiterMember}
            showAds={showAds}
            onToggleCollapse={toggleSidebar}
          />
        </div>
        {!sidebar.collapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            aria-valuenow={sidebar.width}
            aria-valuemin={SIDEBAR_MIN_WIDTH}
            aria-valuemax={SIDEBAR_MAX_WIDTH}
            tabIndex={0}
            onPointerDown={startResize}
            onDoubleClick={sidebar.resetWidth}
            onKeyDown={handleResizeKey}
            className="group/resize cursor-col-resize absolute inset-y-0 -right-2 z-10 flex w-4 touch-none justify-center bg-transparent focus-visible:outline-none"
          >
            <span
              aria-hidden="true"
              className="h-full w-0.5 bg-transparent transition-colors duration-200 ease-in-out group-hover/resize:bg-primary/40 group-focus-visible/resize:bg-primary/60"
            />
          </div>
        )}
      </aside>

      {/* Mobile secondary navigation lives in the bottom bar's "More" sheet;
            the sidebar drawer and hamburger are desktop-only concerns now. */}
      <MobileMoreSheet
        open={mobileOpen}
        onOpenChange={setMobileOpen}
        showAdmin={showAdmin}
        isOrbiterMember={isOrbiterMember}
        showAds={showAds}
      />

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {banner}
        <div className="relative flex min-h-0 min-w-0 flex-1">
          {/* Bell is desktop-only: on mobile the floating button crowded the
              top bar, so the full width goes to the page header instead. */}
          {topRight ? (
            <div className="fixed right-3 top-3 z-30 hidden rounded-full border border-border/70 bg-background/85 shadow-sm backdrop-blur-sm sm:right-4 sm:top-4 sm:block">
              {topRight}
            </div>
          ) : null}
          {/* The window never scrolls in the workspace — this <main> does.
              The id lets the router track it; router.tsx also lists it in
              scrollToTopSelectors so new pages start at the top (otherwise
              the list's position is copied over and the tournament opens at
              Players, hiding the card morph). Back/forward restores. */}
          <main
            data-scroll-restoration-id="workspace-main"
            className="min-h-0 [scrollbar-gutter:stable] w-full min-w-0 max-w-none flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))] sm:p-6 sm:pt-16 sm:pr-20 sm:pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pt-6 md:pb-6"
          >
            {children}
          </main>
          <MobileBottomNav onMore={() => setMobileOpen(true)} isOrbiterMember={isOrbiterMember} />
        </div>
      </div>
      {overlays}
    </div>
  );
}

// Selection bar + popups for Event Players and Tournament Players.
//
// The popups follow the user-supplied selection-bar reference: a plain button
// toggles a small menu on click (works the same for mouse, touch and pen), the
// menu is portaled to <body>, and on phones it docks as a sheet just above the
// bar. No pointerdown-based opening, so a phone tap can never open-and-close.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  MoreHorizontal,
  Plus,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";

export interface SelectionTournament {
  id: string;
  name: string;
  count: number;
  adds: number;
}

export interface RemovableTournament {
  id: string;
  name: string;
  /** How many of the selected players are in this tournament. */
  selected: number;
}

interface Props {
  /** Roster mode keeps tournament-only actions and their permission gates. */
  roster?: boolean;
  checkInEligible?: number;
  count: number;
  awaiting: number;
  assigned: number;
  matching: number;
  tournaments: SelectionTournament[];
  busy?: boolean;
  clubsDisabled?: boolean;
  onClear: () => void;
  onAdd: (id: string) => void;
  onApprove?: () => void;
  onCheckIn?: (id: string) => void;
  onExport?: () => void;
  onSelectMatching: () => void;
  onRemove: (id: string) => void;
  onAddToClub?: () => void;
  onCreateClub?: () => void;
  /** Tournaments the current selection can actually be removed from. */
  removableTournaments?: RemovableTournament[];
}

type MenuKind = "add" | "more" | "remove";

const SHEET_MAX_WIDTH = 560;

function MenuText({ label, hint }: { label: string; hint: string }) {
  return (
    <span className="ep-selection-menu-text">
      <b>{label}</b>
      <small>{hint}</small>
    </span>
  );
}

function MenuIcon({ children }: { children: ReactNode }) {
  return <span className="ep-selection-menu-icon">{children}</span>;
}

function MenuItem({
  icon,
  label,
  hint,
  danger,
  disabled,
  trailing,
  onSelect,
}: {
  icon: ReactNode;
  label: string;
  hint: string;
  danger?: boolean;
  disabled?: boolean;
  trailing?: ReactNode;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`ep-selection-menu-item${danger ? " ep-selection-danger" : ""}`}
      disabled={disabled}
      data-disabled={disabled ? "" : undefined}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onSelect();
      }}
    >
      <MenuIcon>{icon}</MenuIcon>
      <MenuText label={label} hint={hint} />
      {trailing}
    </button>
  );
}

function SelectionMenu({
  label,
  anchor,
  barRef,
  onClose,
  children,
}: {
  label: string;
  anchor: HTMLElement | null;
  barRef: RefObject<HTMLDivElement | null>;
  onClose: (focusTrigger?: boolean) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({ visibility: "hidden" });
  const [sheet, setSheet] = useState(false);

  const place = useCallback(() => {
    const menu = ref.current;
    if (!menu || !anchor) return;
    const bar = barRef.current;
    if (window.innerWidth <= SHEET_MAX_WIDTH && bar) {
      const bottom = window.innerHeight - bar.getBoundingClientRect().top + 8;
      setSheet(true);
      setStyle({ bottom, maxHeight: Math.max(160, window.innerHeight - bottom - 12) });
      return;
    }
    setSheet(false);
    const r = anchor.getBoundingClientRect();
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    const up = r.top > window.innerHeight / 2 || r.bottom + mh + 12 > window.innerHeight;
    const left = Math.max(12, Math.min(window.innerWidth - mw - 12, r.left + r.width / 2 - mw / 2));
    const top = up ? Math.max(12, r.top - mh - 10) : r.bottom + 8;
    setStyle({ left, top, maxHeight: window.innerHeight - 24 });
  }, [anchor, barRef]);

  useLayoutEffect(() => {
    place();
  }, [place, children]);

  useEffect(() => {
    const first = ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    (first ?? ref.current)?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      // A detached target is a menu item that just swapped views (e.g. Back).
      if (!target.isConnected) return;
      if (ref.current?.contains(target) || anchor?.contains(target)) return;
      onClose();
    };
    const onResize = () => place();
    document.addEventListener("click", onDocClick);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("click", onDocClick);
      window.removeEventListener("resize", onResize);
    };
  }, [anchor, onClose, place]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [
      ...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []),
    ];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" && items.length) {
      e.preventDefault();
      items[(i + 1) % items.length].focus();
    } else if (e.key === "ArrowUp" && items.length) {
      e.preventDefault();
      items[(i - 1 + items.length) % items.length].focus();
    } else if (e.key === "Home" && items.length) {
      e.preventDefault();
      items[0].focus();
    } else if (e.key === "End" && items.length) {
      e.preventDefault();
      items[items.length - 1].focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose(true);
    } else if (e.key === "Tab") {
      onClose();
    }
  };

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      className={`event-players-reference ep-selection-menu${sheet ? " ep-selection-sheet" : ""}`}
      style={style}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>,
    document.body,
  );
}

export function EventPlayerSelectionBar({
  roster = false,
  checkInEligible = 0,
  count,
  awaiting,
  assigned,
  matching,
  tournaments,
  busy,
  clubsDisabled,
  onClear,
  onAdd,
  onApprove,
  onCheckIn,
  onExport,
  onSelectMatching,
  onRemove,
  onAddToClub,
  onCreateClub,
  removableTournaments,
}: Props) {
  const isMobile = useIsMobile();
  const barRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<MenuKind | null>(null);

  const closeMenu = useCallback((focusTrigger?: boolean) => {
    setMenu((current) => {
      if (focusTrigger) {
        const trigger = current === "add" ? addRef.current : moreRef.current;
        trigger?.focus();
      }
      return null;
    });
  }, []);
  const toggle = (kind: "add" | "more") =>
    setMenu((current) =>
      current === kind || (kind === "more" && current === "remove") ? null : kind,
    );
  const run = (fn: () => void) => () => {
    setMenu(null);
    fn();
  };

  // A new selection count or busy state closes any stale popup.
  useEffect(() => {
    if (busy) setMenu(null);
  }, [busy]);

  const removable =
    removableTournaments ?? tournaments.map((t) => ({ id: t.id, name: t.name, selected: count }));
  const moreOpen = menu === "more" || menu === "remove";

  const bar = (
    <div ref={barRef} className="ep-selection-bar" role="region" aria-label="Bulk actions">
      <Button
        variant="ghost"
        size="icon"
        className="ep-selection-clear"
        aria-label="Clear selection"
        title="Clear selection"
        disabled={busy}
        onClick={onClear}
      >
        <X />
      </Button>
      <div className="ep-selection-count" aria-live="polite">
        <b>{count} selected</b>
        {roster && checkInEligible > 0 ? (
          <small>{checkInEligible} ready for check-in</small>
        ) : awaiting > 0 ? (
          <small>{awaiting} awaiting approval</small>
        ) : null}
      </div>
      <span className="ep-selection-separator" aria-hidden="true" />
      {roster ? (
        checkInEligible > 0 && onCheckIn ? (
          <Button
            className="ep-selection-action ep-selection-primary"
            disabled={busy}
            onClick={() => onCheckIn("")}
          >
            <Check /> Check in
          </Button>
        ) : null
      ) : (
        <Button
          ref={addRef}
          className="ep-selection-action ep-selection-primary"
          aria-haspopup="menu"
          aria-expanded={menu === "add"}
          disabled={busy || tournaments.length === 0}
          onClick={() => toggle("add")}
        >
          <Trophy />
          Add to tournament
          <ChevronDown />
        </Button>
      )}
      {!roster && awaiting > 0 && onApprove ? (
        <Button
          variant="ghost"
          className="ep-selection-action ep-selection-approve"
          disabled={busy}
          onClick={onApprove}
        >
          <Check />
          Approve {awaiting}
        </Button>
      ) : null}
      <Button
        ref={moreRef}
        variant="ghost"
        size="icon"
        className="ep-selection-action ep-selection-more"
        aria-label="More actions"
        title="More actions"
        aria-haspopup="menu"
        aria-expanded={moreOpen}
        disabled={busy}
        onClick={() => toggle("more")}
      >
        <MoreHorizontal />
      </Button>
    </div>
  );

  const popup =
    menu === "add" ? (
      <SelectionMenu
        label="Add to tournament"
        anchor={addRef.current}
        barRef={barRef}
        onClose={closeMenu}
      >
        <div className="ep-selection-menu-heading">ADD TO TOURNAMENT</div>
        {tournaments.map((t, i) => (
          <MenuItem
            key={t.id}
            icon={<i className="ep-selection-dot" data-tone={i % 5} />}
            label={t.name}
            hint={
              t.adds
                ? `Adds ${t.adds} · ${t.count} in it now${awaiting ? ` · skips ${awaiting} awaiting` : ""}`
                : awaiting === count
                  ? "Approve these players first"
                  : "Already in this tournament"
            }
            disabled={!t.adds || busy}
            onSelect={run(() => onAdd(t.id))}
          />
        ))}
        {tournaments.length > 1 ? (
          <>
            <hr className="ep-selection-menu-separator" />
            <MenuItem
              icon={<Trophy />}
              label="All tournaments"
              hint="Add eligible players to every tournament"
              disabled={busy || !tournaments.some((t) => t.adds)}
              onSelect={run(() => onAdd("__all__"))}
            />
          </>
        ) : null}
      </SelectionMenu>
    ) : menu === "remove" ? (
      <SelectionMenu
        label="Remove from tournament"
        anchor={moreRef.current}
        barRef={barRef}
        onClose={closeMenu}
      >
        <MenuItem
          icon={<ChevronLeft />}
          label="Back"
          hint="Return to more actions"
          onSelect={() => setMenu("more")}
        />
        <hr className="ep-selection-menu-separator" />
        {removable.map((t) => (
          <MenuItem
            key={t.id}
            danger
            icon={<X />}
            label={t.name}
            hint={`${t.selected} selected ${t.selected === 1 ? "player is" : "players are"} in this tournament`}
            disabled={busy}
            onSelect={run(() => onRemove(t.id))}
          />
        ))}
        {(removableTournaments?.length ?? 0) > 1 ? (
          <MenuItem
            danger
            icon={<X />}
            label="All listed tournaments"
            hint="Remove their entries, not their player records"
            disabled={busy}
            onSelect={run(() => onRemove("__all__"))}
          />
        ) : null}
      </SelectionMenu>
    ) : menu === "more" ? (
      <SelectionMenu
        label="More actions"
        anchor={moreRef.current}
        barRef={barRef}
        onClose={closeMenu}
      >
        {roster && checkInEligible > 0 && onCheckIn ? (
          <MenuItem
            icon={<Check />}
            label="Check in"
            hint={`Review ${checkInEligible} eligible players`}
            disabled={busy}
            onSelect={run(() => onCheckIn(""))}
          />
        ) : null}
        {onExport ? (
          <MenuItem
            icon={<Download />}
            label="Export"
            hint="Download the selected players"
            onSelect={run(onExport)}
          />
        ) : null}
        <MenuItem
          icon={<Users />}
          label={`Select all ${matching} players`}
          hint="Everything that matches the current filter"
          onSelect={run(onSelectMatching)}
        />
        {onAddToClub || onCreateClub ? <hr className="ep-selection-menu-separator" /> : null}
        {onAddToClub ? (
          <MenuItem
            icon={<Users />}
            label="Add to club"
            hint="Use the selected saved players"
            disabled={clubsDisabled}
            onSelect={run(onAddToClub)}
          />
        ) : null}
        {onCreateClub ? (
          <MenuItem
            icon={<Plus />}
            label="Create club with selected"
            hint="Keep these players together"
            disabled={clubsDisabled}
            onSelect={run(onCreateClub)}
          />
        ) : null}
        {!roster ? (
          <>
            <hr className="ep-selection-menu-separator" />
            <MenuItem
              danger
              icon={<X />}
              label="Remove from tournament"
              hint={
                assigned
                  ? `${assigned} of ${count} ${assigned === 1 ? "is" : "are"} in a tournament`
                  : "None of them are in a tournament"
              }
              disabled={!assigned || busy || removable.length === 0}
              trailing={<ChevronRight className="ep-selection-menu-chevron" />}
              onSelect={() => setMenu("remove")}
            />
          </>
        ) : null}
      </SelectionMenu>
    ) : null;

  return (
    <>
      {isMobile && typeof document !== "undefined"
        ? createPortal(<div className="event-players-reference">{bar}</div>, document.body)
        : bar}
      {popup}
    </>
  );
}

// Adapted from the supplied TournamentList: existing cards and persistence stay with callers.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  animate,
  cancelFrame,
  frame,
  LayoutGroup,
  motion,
  Reorder,
  useDragControls,
  useMotionValue,
  useReducedMotion,
} from "motion/react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  documentTop,
  edgeScrollStep,
  fingerOffset,
  scrollByMeasured,
  scrollPosition,
  scrollSurface,
} from "./reorder-position";

const HOLD_MS = 350;
const HOLD_SLOP = 8;
const SETTLE_MS = 450;
const GLUE_MS = 520;
const REOPEN_MS = 650;

type Props<T> = {
  items: readonly T[];
  getKey: (item: T) => string;
  groupOf: (item: T) => string;
  isPinned?: (item: T) => boolean;
  onReorder?: (keys: string[]) => void;
  renderItem: (item: T, dragActive: boolean) => ReactNode;
  className?: string;
  handleLabel?: (item: T) => string;
};

function ReorderableRow({
  rowKey,
  label,
  children,
  onStart,
  onEnd,
  onMove,
  onTouchMove,
  enabled,
  collapsed,
  index,
}: {
  rowKey: string;
  label: string;
  children: ReactNode;
  onStart: () => void;
  onEnd: (commit: boolean) => void;
  onMove: (direction: number) => void;
  onTouchMove: (key: string, y: number) => void;
  enabled: boolean;
  collapsed: boolean;
  index: number;
}) {
  const controls = useDragControls();
  const reduce = useReducedMotion();
  const ref = useRef<HTMLLIElement>(null);
  const y = useMotionValue(0);
  const drop = useRef<ReturnType<typeof animate> | null>(null);
  const drag = useRef({
    active: false,
    dragged: false,
    touch: false,
    raf: 0,
    reopenRaf: 0,
    started: 0,
    top: 0,
    applied: 0,
    index: 0,
    glued: true,
    pointerY: 0,
    scrollStart: 0,
    surface: null as HTMLElement | Window | null,
    tick: null as (() => void) | null,
  });
  const indexRef = useRef(index);
  indexRef.current = index;
  const touchMoveRef = useRef(onTouchMove);
  touchMoveRef.current = onTouchMove;
  const wasCollapsed = useRef(false);
  const hold = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    active: boolean;
    x: number;
    y: number;
    latestY: number;
    top: number;
    identifier: number;
  }>({ timer: null, active: false, x: 0, y: 0, latestY: 0, top: 0, identifier: 0 });
  const suppressClick = useRef(false);
  const [pressed, setPressed] = useState(false);
  const cancelHold = () => {
    if (hold.current.timer !== null) clearTimeout(hold.current.timer);
    hold.current.timer = null;
  };
  const followFinger = () => {
    const element = ref.current;
    const h = hold.current;
    if (!element || !h.active) return;
    // Keep the picked-up card under the finger when its layout slot changes.
    const s = drag.current;
    const scrollDelta = s.surface ? scrollPosition(s.surface) - s.scrollStart : 0;
    const offset = fingerOffset(h.latestY, h.y, h.top, documentTop(element), scrollDelta);
    y.set(offset);
    // Folding heights are rendered in Motion's render phase. Apply the compensation
    // in that same frame, not one frame after the card has already moved.
    // Reorder's projection may add another translation after a slot swap.
    // The native-touch offset already accounts for that slot, so don't apply it twice.
    element.style.transform = `translateY(${offset}px) scale(${reduce ? 1 : 1.02})`;
  };
  useLayoutEffect(followFinger);
  const beginDrag = (touch: boolean, pointerY: number) => {
    const element = ref.current;
    if (!element) return;
    const s = drag.current;
    cancelAnimationFrame(s.raf);
    if (s.tick) cancelFrame(s.tick);
    cancelAnimationFrame(s.reopenRaf);
    s.active = true;
    s.dragged = true;
    s.touch = touch;
    s.started = performance.now();
    s.top = documentTop(element);
    s.applied = 0;
    s.index = indexRef.current;
    s.glued = true;
    s.pointerY = pointerY;
    s.surface = scrollSurface(element);
    s.scrollStart = scrollPosition(s.surface);
    const tick = () => {
      if (!s.active || !s.surface) return;
      if (s.touch) followFinger();
      else if (s.glued) {
        if (indexRef.current !== s.index || performance.now() - s.started > GLUE_MS)
          s.glued = false;
        else {
          const shift = s.top - documentTop(element);
          y.set(y.get() + shift - s.applied);
          s.applied = shift;
        }
      }
      const bounds =
        s.surface instanceof HTMLElement
          ? s.surface.getBoundingClientRect()
          : { top: 0, bottom: window.innerHeight };
      const step = edgeScrollStep(
        s.pointerY,
        Math.max(0, bounds.top),
        Math.min(window.innerHeight, bounds.bottom),
      );
      if (step) {
        const delta = scrollByMeasured(s.surface, step);
        if (s.touch) {
          followFinger();
          if (delta) touchMoveRef.current(rowKey, s.pointerY);
        } else y.set(y.get() + delta);
      }
    };
    s.tick = tick;
    frame.postRender(tick, true);
    onStart();
  };
  const stopDrag = () => {
    drag.current.active = false;
    cancelAnimationFrame(drag.current.raf);
    if (drag.current.tick) cancelFrame(drag.current.tick);
  };
  useLayoutEffect(() => {
    const s = drag.current;
    if (wasCollapsed.current && !collapsed && s.dragged) {
      s.dragged = false;
      const element = ref.current;
      if (element && s.surface) {
        const anchor = element.getBoundingClientRect().top;
        const started = performance.now();
        const tick = () => {
          if (!s.surface || s.active) return;
          const delta = element.getBoundingClientRect().top - anchor;
          if (Math.abs(delta) > 0.5) scrollByMeasured(s.surface, delta);
          if (!reduce && performance.now() - started < REOPEN_MS)
            s.reopenRaf = requestAnimationFrame(tick);
        };
        s.reopenRaf = requestAnimationFrame(tick);
      }
    }
    wasCollapsed.current = collapsed;
  }, [collapsed, reduce]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const animation = drag.current;
    const block = (event: TouchEvent) => {
      if (hold.current.active && event.cancelable) event.preventDefault();
    };
    el.addEventListener("touchmove", block, { passive: false });
    return () => {
      el.removeEventListener("touchmove", block);
      cancelHold();
      drop.current?.stop();
      cancelAnimationFrame(animation.raf);
      if (animation.tick) cancelFrame(animation.tick);
      cancelAnimationFrame(animation.reopenRaf);
    };
  }, []);
  const release = (commit: boolean) => {
    cancelHold();
    const active = hold.current.active;
    hold.current.active = false;
    setPressed(false);
    if (active) {
      stopDrag();
      if (!commit) drag.current.dragged = false;
      suppressClick.current = true;
      drop.current = animate(
        y,
        0,
        reduce ? { duration: 0 } : { type: "spring", stiffness: 170, damping: 24, mass: 1 },
      );
      onEnd(commit);
    }
  };
  return (
    <Reorder.Item
      ref={ref}
      value={rowKey}
      layoutId={reduce ? undefined : rowKey}
      data-reorder-key={rowKey}
      dragListener={false}
      dragControls={controls}
      style={{ y }}
      animate={{ scale: pressed && !reduce ? 1.02 : 1 }}
      onDragStart={(_, info) => beginDrag(false, info.point.y)}
      onDrag={(_, info) => {
        const s = drag.current;
        s.pointerY = info.point.y;
        if (s.applied) y.set(y.get() + s.applied);
      }}
      onDragEnd={() => {
        stopDrag();
        suppressClick.current = true;
        onEnd(true);
      }}
      onTouchStart={(event) => {
        const target = event.target;
        // Navigation surfaces are the card itself; utility controls never arm a hold.
        if (
          !enabled ||
          event.touches.length !== 1 ||
          (target instanceof Element &&
            target.closest(
              'input, select, textarea, [role="menuitem"], button[aria-label], button[aria-pressed], button[aria-haspopup]',
            ))
        ) {
          if (event.touches.length !== 1) release(false);
          return;
        }
        const touch = event.touches[0];
        if (!touch) return;
        cancelHold();
        suppressClick.current = false;
        hold.current.x = touch.clientX;
        hold.current.y = touch.clientY;
        hold.current.latestY = touch.clientY;
        hold.current.identifier = touch.identifier;
        hold.current.timer = setTimeout(() => {
          hold.current.timer = null;
          hold.current.active = true;
          hold.current.top = ref.current ? documentTop(ref.current) : 0;
          drop.current?.stop();
          y.set(0);
          setPressed(true);
          navigator.vibrate?.(15);
          beginDrag(true, hold.current.latestY);
        }, HOLD_MS);
      }}
      onTouchMove={(event) => {
        const touch = Array.from(event.touches).find(
          (candidate) => candidate.identifier === hold.current.identifier,
        );
        if (!touch) return;
        const h = hold.current;
        if (h.timer !== null && Math.hypot(touch.clientX - h.x, touch.clientY - h.y) > HOLD_SLOP)
          cancelHold();
        if (h.active) {
          h.latestY = touch.clientY;
          drag.current.pointerY = touch.clientY;
          followFinger();
          onTouchMove(rowKey, touch.clientY);
        }
      }}
      onTouchEnd={() => release(true)}
      onTouchCancel={() => release(false)}
      onContextMenu={(event) => {
        if (hold.current.timer !== null || hold.current.active) event.preventDefault();
      }}
      onClickCapture={(event) => {
        if (!suppressClick.current) return;
        suppressClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
      whileDrag={reduce ? undefined : { scale: 1.02, zIndex: 20 }}
      transition={{
        type: "spring",
        stiffness: 170,
        damping: 24,
        mass: 1,
        layout: reduce ? { duration: 0 } : { duration: 0.42, ease: [0.22, 1, 0.36, 1] },
      }}
      // A star changes group ownership. Share the old/new geometry without
      // fading the card out while it travels to its new section.
      layoutCrossfade={false}
      className={cn(
        "relative min-w-0 list-none",
        enabled && "reorder-row select-none [-webkit-touch-callout:none]",
        pressed && "z-20 rounded-lg shadow-lg ring-2 ring-ring transition-shadow",
      )}
    >
      {enabled && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`${label}. Press arrow up or arrow down to move.`}
          title="Reorder card"
          className="absolute right-full top-1/2 mr-1 h-10 w-6 -translate-y-1/2 touch-none cursor-grab rounded-md text-text-muted opacity-55 hover:bg-surface-1 hover:opacity-100 focus-visible:opacity-100 active:cursor-grabbing [@media(hover:none)]:hidden"
          onPointerDown={(event) => {
            if (event.pointerType === "touch" || event.button !== 0) return;
            event.preventDefault();
            controls.start(event);
          }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            onMove(event.key === "ArrowUp" ? -1 : 1);
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="currentColor"
            stroke="none"
            aria-hidden="true"
          >
            <circle cx="9" cy="6" r="1.5" />
            <circle cx="15" cy="6" r="1.5" />
            <circle cx="9" cy="12" r="1.5" />
            <circle cx="15" cy="12" r="1.5" />
            <circle cx="9" cy="18" r="1.5" />
            <circle cx="15" cy="18" r="1.5" />
          </svg>
        </Button>
      )}
      <div className="min-w-0">{children}</div>
    </Reorder.Item>
  );
}

export function ReorderableList<T>({
  items,
  getKey,
  groupOf,
  isPinned,
  onReorder,
  renderItem,
  className,
  handleLabel,
}: Props<T>) {
  const layoutGroupId = useId();
  const pinned = items.filter((item) => (isPinned ? isPinned(item) : groupOf(item) !== "rest"));
  const rest = items.filter((item) => !pinned.includes(item));
  const baseKeys = [...pinned, ...rest].map(getKey);
  const [preview, setPreview] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const [announce, setAnnounce] = useState("");
  const latest = useRef(baseKeys);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const keys =
    preview && preview.length === baseKeys.length && preview.every((key) => baseKeys.includes(key))
      ? preview
      : baseKeys;
  latest.current = keys;
  useEffect(
    () => () => {
      if (settle.current !== null) clearTimeout(settle.current);
    },
    [],
  );
  const start = () => {
    if (settle.current !== null) clearTimeout(settle.current);
    setDragging(true);
    setPreview(latest.current);
  };
  const end = (commit: boolean) => {
    if (commit) onReorder?.(latest.current);
    if (!commit) setPreview(null);
    settle.current = setTimeout(
      () => {
        setDragging(false);
        setPreview(null);
      },
      reduce ? 0 : SETTLE_MS,
    );
  };
  const move = (key: string, direction: number) => {
    const order = latest.current;
    const from = order.indexOf(key);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= order.length) return;
    const item = items.find((row) => getKey(row) === key);
    const neighbour = items.find((row) => getKey(row) === order[to]);
    if (
      !item ||
      !neighbour ||
      pinned.includes(item) !== pinned.includes(neighbour) ||
      groupOf(item) !== groupOf(neighbour)
    )
      return;
    const next = [...order];
    next.splice(from, 1);
    next.splice(to, 0, key);
    latest.current = next;
    setPreview(next);
    onReorder?.(next);
    setAnnounce(`${handleLabel?.(item) ?? "Card"} moved to position ${to + 1} of ${next.length}`);
  };
  const touchMove = (key: string, y: number) => {
    const index = latest.current.indexOf(key);
    const nodes = container.current?.querySelectorAll<HTMLElement>("[data-reorder-key]");
    if (!nodes) return;
    for (const direction of [-1, 1]) {
      const neighbour = latest.current[index + direction];
      const node = Array.from(nodes).find((el) => el.dataset.reorderKey === neighbour);
      if (!node) continue;
      const rect = node.getBoundingClientRect();
      if (
        (direction < 0 && y < rect.top + rect.height / 2) ||
        (direction > 0 && y > rect.top + rect.height / 2)
      ) {
        movePreview(key, direction);
        return;
      }
    }
  };
  const movePreview = (key: string, direction: number) => {
    const order = latest.current;
    const from = order.indexOf(key);
    const to = from + direction;
    const item = items.find((row) => getKey(row) === key);
    const neighbour = items.find((row) => getKey(row) === order[to]);
    if (
      from < 0 ||
      !item ||
      !neighbour ||
      pinned.includes(item) !== pinned.includes(neighbour) ||
      groupOf(item) !== groupOf(neighbour)
    )
      return;
    const next = [...order];
    next.splice(from, 1);
    next.splice(to, 0, key);
    latest.current = next;
    setPreview(next);
  };
  const renderGroup = (rows: T[]) => {
    const groupKeys = keys.filter((key) => rows.some((row) => getKey(row) === key));
    return (
      <Reorder.Group
        axis="y"
        values={groupKeys}
        onReorder={(next) => {
          // Replace only this group's slots; save one complete visible order.
          let index = 0;
          const order = latest.current.map((key) =>
            groupKeys.includes(key) ? (next[index++] ?? key) : key,
          );
          latest.current = order;
          setPreview(order);
        }}
        className="space-y-2"
      >
        {groupKeys.map((key, index) => {
          const item = rows.find((row) => getKey(row) === key);
          if (!item) return null;
          return (
            <ReorderableRow
              key={key}
              rowKey={key}
              label={handleLabel?.(item) ?? "Reorder card"}
              enabled={Boolean(onReorder)}
              collapsed={dragging}
              index={index}
              onStart={start}
              onEnd={end}
              onMove={(direction) => move(key, direction)}
              onTouchMove={touchMove}
            >
              {renderItem(item, dragging)}
            </ReorderableRow>
          );
        })}
      </Reorder.Group>
    );
  };
  return (
    <LayoutGroup id={layoutGroupId}>
      <div
        ref={container}
        className={cn(
          "min-w-0 space-y-4",
          items.length > 0 && onReorder && "[@media(hover:hover)]:pl-7",
          className,
        )}
      >
        <p className="sr-only" aria-live="polite">
          {announce}
        </p>
        {pinned.length > 0 && (
          <motion.section
            layout="position"
            transition={reduce ? { duration: 0 } : undefined}
            aria-label="Favourite tournaments"
          >
            <div className="mb-2 text-sm font-medium text-text-muted [@media(hover:hover)]:pl-7">
              Favourite
            </div>
            {renderGroup(pinned)}
          </motion.section>
        )}
        {rest.length > 0 && (
          <motion.section
            layout="position"
            transition={reduce ? { duration: 0 } : undefined}
            aria-label="All tournaments"
          >
            <div className="mb-2 text-sm font-medium text-text-muted [@media(hover:hover)]:pl-7">
              All
            </div>
            {renderGroup(rest)}
          </motion.section>
        )}
      </div>
    </LayoutGroup>
  );
}

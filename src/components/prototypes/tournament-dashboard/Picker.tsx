// Prototype picker harness. Chrome only — styles are the upstream picker spec
// verbatim (design/skills/emilkowalski-skills/skills/prototype/PICKER.md) and
// deliberately do not use project tokens. No replay button: the concepts are
// static by design.

import { useEffect, useLayoutEffect, useRef, useState } from "react";

const PICKER_CSS = `
.proto-picker {
  position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%);
  z-index: 2147483647; display: flex; align-items: center; gap: 2px; padding: 4px;
  border-radius: 999px; background: rgba(10, 10, 10, 0.82);
  -webkit-backdrop-filter: blur(12px) saturate(1.4); backdrop-filter: blur(12px) saturate(1.4);
  box-shadow: 0 0 0 1px rgba(255,255,255,0.08) inset, 0 8px 24px rgba(0,0,0,0.24), 0 2px 6px rgba(0,0,0,0.12);
  font-family: var(--font-sans);
  font-size: 13px; line-height: 1; -webkit-font-smoothing: antialiased;
  user-select: none; -webkit-user-select: none;
}
.proto-picker-highlight {
  position: absolute; top: 4px; left: 0; height: 28px; border-radius: 999px;
  background: rgba(255,255,255,0.12); will-change: transform;
}
.proto-picker[data-ready] .proto-picker-highlight {
  transition: transform 250ms cubic-bezier(0.23,1,0.32,1), width 250ms cubic-bezier(0.23,1,0.32,1);
}
@media (prefers-reduced-motion: reduce) {
  .proto-picker[data-ready] .proto-picker-highlight { transition: none; }
}
.proto-picker-item {
  position: relative; display: flex; align-items: center; height: 28px; padding: 0 12px;
  border: 0; border-radius: 999px; background: transparent; color: rgba(255,255,255,0.55);
  font: inherit; cursor: pointer; transition: color 150ms ease-out;
}
.proto-picker-item:hover { color: rgba(255,255,255,0.85); }
.proto-picker-item:active { transform: scale(0.97); }
.proto-picker-item:focus-visible { outline: 2px solid rgba(255,255,255,0.4); outline-offset: 2px; }
.proto-picker-item[data-active] { color: #fff; }
.proto-picker-divider { width: 1px; height: 16px; margin: 0 4px; background: rgba(255,255,255,0.12); }
`;

export function Picker({
  labels,
  current,
  onChange,
}: {
  labels: string[];
  current: number;
  onChange: (index: number) => void;
}) {
  const navRef = useRef<HTMLElement | null>(null);
  const itemsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const [ready, setReady] = useState(false);
  const [style, setStyle] = useState<{ width: number; x: number }>({ width: 0, x: 0 });

  useLayoutEffect(() => {
    const move = () => {
      const el = itemsRef.current[current];
      if (el) setStyle({ width: el.offsetWidth, x: el.offsetLeft });
    };
    move();
    window.addEventListener("resize", move);
    return () => window.removeEventListener("resize", move);
  }, [current, labels.length]);

  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setReady(true)));
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const num = Number.parseInt(e.key, 10);
      if (num >= 1 && num <= labels.length) onChange(num - 1);
      else if (e.key === "ArrowRight") onChange((current + 1) % labels.length);
      else if (e.key === "ArrowLeft") onChange((current - 1 + labels.length) % labels.length);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [current, labels.length, onChange]);

  return (
    <>
      <style>{PICKER_CSS}</style>
      <nav
        ref={navRef}
        className="proto-picker"
        aria-label="Prototype variants"
        {...(ready ? { "data-ready": "" } : {})}
      >
        <span
          className="proto-picker-highlight"
          aria-hidden="true"
          style={{ width: style.width, transform: `translateX(${style.x}px)` }}
        />
        {labels.map((label, i) => (
          <button
            key={label}
            type="button"
            ref={(el) => {
              itemsRef.current[i] = el;
            }}
            className="proto-picker-item"
            onClick={() => onChange(i)}
            {...(i === current ? { "data-active": "", "aria-current": "true" as const } : {})}
          >
            {label}
          </button>
        ))}
      </nav>
    </>
  );
}

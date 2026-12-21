// One-shot confetti burst for the ticket.
//
// Deliberately restrained: it plays once per ticket per browser session
// (sessionStorage key), never on refresh, and not at all when the visitor
// prefers reduced motion. Purely decorative, so it is aria-hidden and client
// only — nothing renders during SSR.

import { useEffect, useMemo, useState } from "react";

const PIECES = 42;
const DURATION_MS = 4200;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface TicketConfettiProps {
  /** Stable id — the burst plays once per id per session. */
  seed: string;
}

export function TicketConfetti({ seed }: TicketConfettiProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (prefersReducedMotion()) return;
    const key = `ticket-confetti:${seed}`;
    try {
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, "1");
    } catch {
      // Private mode: fall through and simply play it this once.
    }
    setVisible(true);
    const timer = window.setTimeout(() => setVisible(false), DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [seed]);

  const pieces = useMemo(
    () =>
      Array.from({ length: PIECES }, (_, index) => ({
        left: (index * 97) % 100,
        delay: ((index * 53) % 100) / 100,
        duration: 2.6 + (((index * 31) % 100) / 100) * 1.4,
        size: 5 + ((index * 17) % 5),
        tone: index % 4,
      })),
    [],
  );

  if (!visible) return null;

  return (
    <div aria-hidden="true" className="ticket-confetti no-print">
      {pieces.map((piece, index) => (
        <span
          key={index}
          data-tone={piece.tone}
          style={{
            left: `${piece.left}%`,
            width: `${piece.size}px`,
            height: `${piece.size * 2}px`,
            animationDelay: `${piece.delay}s`,
            animationDuration: `${piece.duration}s`,
          }}
        />
      ))}
    </div>
  );
}

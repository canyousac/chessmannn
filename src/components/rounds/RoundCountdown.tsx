import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronUp, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RoundTimerIcon } from "./RoundTimerIcon";

interface Props {
  remaining: number;
  duration: number;
  label: string;
  busy?: boolean;
  onEdit?: () => void;
  onCancel?: () => void;
}

const canAnimate = (region: HTMLDivElement | null) =>
  typeof region?.animate === "function" &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Presentation only: collapsing never changes the persisted deadline. */
export function RoundCountdown({ remaining, duration, label, busy, onEdit, onCancel }: Props) {
  const [expanded, setExpanded] = useState(true);
  const regionRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLButtonElement>(null);
  const progressRef = useRef<HTMLProgressElement>(null);
  const openingFrom = useRef<{ width: number; height: number } | null>(null);
  const animations = useRef<Animation[]>([]);
  const collapsing = useRef(false);
  const cancelAnimations = useCallback(() => {
    animations.current.forEach((animation) => animation.cancel());
    animations.current = [];
  }, []);
  useEffect(() => () => cancelAnimations(), [cancelAnimations]);
  const collapse = useCallback(() => {
    setHideLeft(null);
    const region = regionRef.current;
    const card = cardRef.current;
    const chip = chipRef.current;
    if (collapsing.current) return;
    if (!region || !card || !chip || !canAnimate(region)) {
      setExpanded(false);
      return;
    }
    cancelAnimations();
    collapsing.current = true;
    const height = region.offsetHeight;
    chip.classList.add("rounds-timer-probe");
    chip.hidden = false;
    const nextWidth = chip.offsetWidth;
    const nextHeight = chip.offsetHeight;
    chip.hidden = true;
    chip.classList.remove("rounds-timer-probe");
    region.classList.add("rounds-timer-morphing");
    const options = {
      duration: 420,
      easing: "cubic-bezier(.65,0,.35,1)",
      fill: "forwards" as const,
    };
    const resize = region.animate(
      [{ height: `${height}px` }, { height: `${nextHeight}px` }],
      options,
    );
    const shrink = card.animate(
      [
        { clipPath: "inset(0 0 0 0 round 18px)" },
        {
          clipPath: `inset(0 ${Math.max(0, region.offsetWidth - nextWidth)}px ${Math.max(0, height - nextHeight)}px 0 round ${nextHeight / 2}px)`,
        },
      ],
      options,
    );
    animations.current = [
      resize,
      shrink,
      ...Array.from(card.children).map((child) =>
        child.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 170,
          easing: "ease-out",
          fill: "forwards",
        }),
      ),
    ];
    void shrink.finished.then(
      () => {
        // Swap visibility before releasing the fill:forwards animations so no
        // frame paints the unclipped card (reference: mount chip, then cancel).
        card.hidden = true;
        chip.hidden = false;
        cancelAnimations();
        region.classList.remove("rounds-timer-morphing");
        collapsing.current = false;
        chip.animate([{ transform: "scale(.94)" }, { transform: "none" }], {
          duration: 480,
          easing: "cubic-bezier(.34,1.56,.64,1)",
        });
        setExpanded(false);
      },
      () => {
        region.classList.remove("rounds-timer-morphing");
        collapsing.current = false;
      },
    );
  }, [cancelAnimations]);
  const expand = () => {
    const chip = chipRef.current;
    if (chip) openingFrom.current = { width: chip.offsetWidth, height: chip.offsetHeight };
    setExpanded(true);
  };
  useLayoutEffect(() => {
    const from = openingFrom.current;
    openingFrom.current = null;
    const region = regionRef.current;
    const card = cardRef.current;
    if (!expanded || !from || !region || !card || !canAnimate(region)) return;
    const height = region.offsetHeight;
    const options = { duration: 560, easing: "cubic-bezier(.22,1,.36,1)" };
    region.classList.add("rounds-timer-morphing");
    const resize = region.animate(
      [{ height: `${from.height}px` }, { height: `${height}px` }],
      options,
    );
    animations.current = [
      resize,
      card.animate(
        [
          {
            clipPath: `inset(0 ${Math.max(0, region.offsetWidth - from.width)}px ${Math.max(0, height - from.height)}px 0 round ${from.height / 2}px)`,
          },
          { clipPath: "inset(0 0 0 0 round 18px)" },
        ],
        options,
      ),
      ...Array.from(card.children).map((child, i) =>
        child.animate(
          [
            { opacity: 0, transform: "translateY(10px)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 480, delay: 110 + i * 60, easing: options.easing, fill: "backwards" },
        ),
      ),
    ];
    const progress = progressRef.current;
    if (progress) {
      animations.current.push(
        progress.animate([{ transform: "scaleX(0)" }, { transform: "none" }], {
          duration: 800,
          delay: 260,
          easing: options.easing,
          fill: "backwards",
        }),
      );
    }
    void resize.finished.then(
      () => region.classList.remove("rounds-timer-morphing"),
      () => region.classList.remove("rounds-timer-morphing"),
    );
  }, [expanded]);
  // Reference behavior: after the timer appears, show "Hide · Ns" for 9s, then auto-collapse.
  const [hideLeft, setHideLeft] = useState<number | null>(9);
  useEffect(() => {
    if (hideLeft === null || !expanded) return;
    if (hideLeft <= 0) {
      collapse();
      return;
    }
    const id = window.setTimeout(() => setHideLeft((n) => (n === null ? null : n - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [hideLeft, expanded, collapse]);
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  const time = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
  const low = remaining <= 60000;
  const displayTime = seconds < 3600 ? time.slice(3) : time;
  return (
    <div ref={regionRef} className="rounds-timer-shell">
      <Button
        ref={chipRef}
        hidden={expanded}
        variant="ghost"
        className={`rounds-timer-chip ${low ? "rounds-timer-low" : ""} ${seconds > 0 ? "rounds-timer-run" : ""}`}
        aria-label={`Show timer, ${time} left`}
        onClick={expand}
      >
        <RoundTimerIcon />
        <span>{displayTime}</span>
      </Button>
      <div
        ref={cardRef}
        hidden={!expanded}
        className={`rounds-timer ${low ? "rounds-timer-low" : ""} ${seconds === 0 ? "rounds-timer-end" : ""}`}
      >
        <div className="rounds-timer-top">
          <span className="rounds-timer-caption">
            <i aria-hidden="true" />
            {seconds === 0 ? "Time’s up" : label}
          </span>
          {hideLeft !== null ? (
            <Button variant="ghost" size="sm" className="rounds-timer-hide" onClick={collapse}>
              Hide · {hideLeft}s
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              title="Collapse timer"
              aria-label="Collapse timer"
              onClick={collapse}
            >
              <ChevronUp aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className="rounds-timer-main">
          <span className="rounds-timer-time" role="timer" aria-label={`${label} ${time}`}>
            {displayTime}
          </span>
          <div className="rounds-timer-controls">
            {onEdit ? (
              <Button
                variant="secondary"
                size="icon"
                disabled={busy}
                title="Edit timer"
                aria-label="Edit timer"
                onClick={onEdit}
              >
                <Pencil aria-hidden="true" />
              </Button>
            ) : null}
            {onCancel ? (
              <Button
                variant="secondary"
                size="icon"
                disabled={busy}
                title="Cancel timer"
                aria-label="Cancel timer"
                onClick={onCancel}
              >
                <X aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </div>
        <progress
          ref={progressRef}
          className="rounds-timer-bar"
          max={Math.max(duration, remaining, 1)}
          value={remaining}
          aria-label={label}
        />
      </div>
    </div>
  );
}

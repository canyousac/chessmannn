import { useId } from "react";

/**
 * Animated sun/moon theme switch for the public results desktop header.
 *
 * Visuals and animation are ported 1:1 from the supplied switch: the stroke
 * path redraws (sun rays in, moon craters out) and flips vertically when
 * toggled. `checked` means dark mode.
 */
export function ThemeSwitch({
  checked,
  onCheckedChange,
  className,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  className?: string;
}) {
  const inputId = useId();

  return (
    <span className={className}>
      <input
        id={inputId}
        type="checkbox"
        role="switch"
        aria-label="Toggle dark mode"
        checked={checked}
        onChange={(event) => onCheckedChange(event.target.checked)}
      />
      <label className="theme-switch" htmlFor={inputId}>
        <svg viewBox="0 0 212.4992 84.4688" overflow="visible" aria-hidden="true">
          <path
            pathLength={360}
            fill="none"
            stroke="currentColor"
            d="M 42.2496 0 A 42.24 42.24 90 0 0 0 42.2496 A 42.24 42.24 90 0 0 42.2496 84.4688 A 42.24 42.24 90 0 0 84.4992 42.2496 A 42.24 42.24 90 0 0 42.2496 0 A 42.24 42.24 90 0 0 0 42.2496 A 42.24 42.24 90 0 0 42.2496 84.4688 L 170.2496 84.4688 A 42.24 42.24 90 0 0 212.4992 42.2496 A 42.24 42.24 90 0 0 170.2496 0 A 42.24 42.24 90 0 0 128 42.2496 A 42.24 42.24 90 0 0 170.2496 84.4688 A 42.24 42.24 90 0 0 212.4992 42.2496 A 42.24 42.24 90 0 0 170.2496 0 L 42.2496 0"
          />
        </svg>
      </label>
    </span>
  );
}

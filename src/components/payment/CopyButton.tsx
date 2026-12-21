// Phase 3.2 — copy-to-clipboard control for the public payment page.
//
// Presentation only. Keyboard reachable, screen-reader announced via a polite
// live region, and 44px tall so it stays touch-friendly on mobile.

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";

export interface CopyButtonProps {
  value: string;
  /** Accessible label, e.g. "Copy UPI ID". */
  label: string;
  className?: string;
}

export function CopyButton({ value, label, className }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      }
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={label}
        className={`min-h-11 min-w-11 ${className ?? ""}`}
        onClick={() => void copy()}
      >
        {copied ? (
          <Check aria-hidden="true" className="size-4" />
        ) : (
          <Copy aria-hidden="true" className="size-4" />
        )}
        <span className="ml-2 hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
      </Button>
      <span aria-live="polite" className="sr-only">
        {copied ? `${label}: copied to clipboard` : ""}
      </span>
    </>
  );
}

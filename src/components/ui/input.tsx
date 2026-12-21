import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * One field language for the whole app: a content-surface fill that sits on
 * the tinted window, a hairline edge instead of a heavy rectangle, and a
 * focus state that tints the border and adds a soft accent halo rather than
 * drawing a second box.
 */
export const fieldClassName = [
  "flex h-9 w-full rounded-md border border-separator-strong bg-surface-0",
  "px-3 text-sm leading-5 tracking-[-0.004em] text-foreground shadow-[inset_0_1px_1px_oklch(0.21_0.02_264/0.02)]",
  "transition-[border-color,box-shadow,background-color] duration-150 ease-[var(--ease-out-ui)]",
  "file:border-0 file:bg-transparent file:text-[0.8125rem] file:font-medium file:text-foreground",
  "placeholder:text-text-placeholder hover:border-separator-strong",
  "focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/20 focus-visible:shadow-none",
  "aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive/20",
  "disabled:cursor-not-allowed disabled:border-separator disabled:bg-surface-2 disabled:text-text-disabled",
].join(" ");

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return <input type={type} className={cn(fieldClassName, className)} ref={ref} {...props} />;
  },
);
Input.displayName = "Input";

export { Input };

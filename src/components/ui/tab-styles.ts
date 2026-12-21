/*
 * ONE GLOBAL TAB SYSTEM — class tokens (single source of truth).
 *
 * Navigation tabs (switching between sibling views) are quiet text tabs on a
 * hairline baseline with a single 2px indicator under the selected item. One
 * active signal only: the indicator, supported by text contrast/weight.
 *
 * Tab switching happens many times a day, so motion is near-imperceptible: a
 * short colour fade, no sliding indicator.
 *
 * Segmented controls stay a separate semantic pattern but share typography,
 * colour, focus and interaction states.
 */
import { cn } from "@/lib/utils";

/** Shared focus treatment — identical to buttons and inputs. */
export const focusClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Navigation tab row: hairline baseline, horizontal scroll on overflow. */
export const navTabListClass = cn(
  "flex h-auto w-full max-w-full items-stretch justify-start gap-5 overflow-x-auto overscroll-x-contain rounded-none border-b border-hairline bg-transparent p-0 sm:gap-6",
  "[-webkit-overflow-scrolling:touch] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
);

/** Navigation tab: one indicator, restrained typography, touch-sized on mobile. */
export const navTabTriggerClass = cn(
  "group -mb-px inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-none border-b-2 border-transparent bg-transparent px-0 pb-2.5 pt-0 shadow-none",
  "h-10 text-sm font-semibold tracking-[-0.006em] sm:h-9 sm:text-[0.8438rem] sm:tracking-[-0.004em]",
  "text-text-secondary transition-[color,border-color] duration-150 ease-[var(--ease-out-ui)]",
  "hover:text-foreground active:text-foreground",
  focusClass,
  "disabled:pointer-events-none disabled:cursor-not-allowed disabled:border-transparent disabled:text-text-disabled",
  "aria-selected:border-primary aria-selected:text-foreground",
  "data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none",
  "[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:stroke-[1.75]",
);

/** Count that reads as part of the tab label, not a pasted-on badge. */
export const navTabCountClass =
  "ml-0.5 text-[0.75rem] font-medium text-text-muted tabular-nums group-aria-selected:text-primary group-data-[state=active]:text-primary";

/** Segmented control track — related to tabs, deliberately not identical. */
export const segmentedListClass = cn(
  "inline-flex h-8 max-w-full items-center justify-start gap-0.5 overflow-x-auto overscroll-x-contain rounded-lg bg-control p-[2px] text-text-secondary",
  "[-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
);

export const segmentedTriggerClass = cn(
  "inline-flex h-full shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] px-3 text-[0.8125rem] font-medium tracking-[-0.004em]",
  "transition-[background-color,color,box-shadow] duration-150 ease-[var(--ease-out-ui)]",
  "hover:text-foreground",
  focusClass,
  "disabled:pointer-events-none disabled:cursor-not-allowed disabled:text-text-disabled",
  "data-[state=active]:bg-surface-0 data-[state=active]:text-foreground data-[state=active]:shadow-[0_1px_2px_oklch(0.21_0.02_264/0.08)] dark:data-[state=active]:bg-control-pressed",
  "[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:stroke-[1.75]",
);

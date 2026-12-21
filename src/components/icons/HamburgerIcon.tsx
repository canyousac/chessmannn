import { cn } from "@/lib/utils";

/**
 * Apple-style hamburger: two short horizontal lines (no middle line),
 * matching the reference menu icon. Purely presentational.
 */
export function HamburgerIcon({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("relative inline-flex size-5 flex-col items-center justify-center", className)}
    >
      <span className="block h-[1.5px] w-4 rounded-full bg-current transition-transform" />
      <span className="mt-[5px] block h-[1.5px] w-4 rounded-full bg-current transition-transform" />
    </span>
  );
}

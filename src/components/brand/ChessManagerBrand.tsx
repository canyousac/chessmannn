import { PRODUCT_NAME } from "@/lib/brand";
import { ProductLogo } from "@/components/brand/ProductLogo";
import { cn } from "@/lib/utils";

export type BrandSize = "xs" | "sm" | "md" | "lg";
export type BrandLayout = "vertical" | "horizontal";

type ChessManagerBrandProps = {
  /** Visual scale. All sizes keep the ICON + CHESS / MANAGER relationship. */
  size?: BrandSize;
  /** Render only the official chessboard icon (very tight spaces). */
  iconOnly?: boolean;
  /** Stack the wordmark vertically or place it on a single horizontal line. */
  layout?: BrandLayout;
  /** Render a compact icon + plain text treatment for tight spaces like the sidebar footer. */
  simple?: boolean;
  className?: string;
};

const SIZES: Record<BrandSize, { icon: string; wordmark: string; gap: string }> = {
  xs: { icon: "h-6", wordmark: "h-6", gap: "gap-1.5" },
  sm: { icon: "h-8", wordmark: "h-8", gap: "gap-1.5" },
  md: { icon: "h-9", wordmark: "h-9", gap: "gap-2" },
  lg: { icon: "h-14", wordmark: "h-14", gap: "gap-3" },
};

/** Compact horizontal sizes: the wordmark is intentionally shorter than the icon. */
const HORIZONTAL_SIZES: Record<BrandSize, { icon: string; wordmark: string; gap: string }> = {
  xs: { icon: "h-6", wordmark: "h-5", gap: "gap-1.5" },
  sm: { icon: "h-8", wordmark: "h-6", gap: "gap-2" },
  md: { icon: "h-9", wordmark: "h-7", gap: "gap-2" },
  lg: { icon: "h-14", wordmark: "h-10", gap: "gap-3" },
};

/**
 * Two-line ChessManager wordmark: solid ExtraBold CHESS over outlined MANAGER,
 * next to the official chessboard icon. Text colors follow `currentColor`, so
 * it reads correctly on light and dark backgrounds.
 */
export function ChessManagerWordmark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 260 104"
      className={className}
      preserveAspectRatio="xMinYMid meet"
      role="img"
      aria-label={PRODUCT_NAME}
    >
      <text
        x="0"
        y="44"
        fill="currentColor"
        fontFamily="Geist, ui-sans-serif, system-ui, sans-serif"
        fontWeight={800}
        fontSize="46"
        letterSpacing="-0.5"
      >
        CHESS
      </text>
      <text
        x="0"
        y="96"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        fontFamily="Geist, ui-sans-serif, system-ui, sans-serif"
        fontWeight={500}
        fontSize="42"
        letterSpacing="1.5"
      >
        MANAGER
      </text>
    </svg>
  );
}

/**
 * Single-line ChessManager wordmark: solid ExtraBold CHESS followed by outlined
 * MANAGER. Designed for tight horizontal spaces such as the workspace sidebar footer.
 */
export function ChessManagerHorizontalWordmark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 280 44"
      className={className}
      preserveAspectRatio="xMinYMid meet"
      role="img"
      aria-label={PRODUCT_NAME}
    >
      <text
        x="0"
        y="32"
        fill="currentColor"
        fontFamily="Geist, ui-sans-serif, system-ui, sans-serif"
        fontWeight={800}
        fontSize="26"
        letterSpacing="-0.5"
      >
        CHESS
      </text>
      <text
        x="132"
        y="32"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        fontFamily="Geist, ui-sans-serif, system-ui, sans-serif"
        fontWeight={500}
        fontSize="26"
        letterSpacing="1"
      >
        MANAGER
      </text>
    </svg>
  );
}

export function ChessManagerBrand({
  size = "md",
  iconOnly = false,
  layout = "vertical",
  simple = false,
  className,
}: ChessManagerBrandProps) {
  if (simple && !iconOnly) {
    return (
      <span
        className={cn("inline-flex items-center gap-2 text-foreground", className)}
        aria-label={PRODUCT_NAME}
      >
        <ProductLogo className="h-6 w-auto shrink-0" />
        <span className="text-sm font-medium">{PRODUCT_NAME}</span>
      </span>
    );
  }

  const s = layout === "horizontal" ? HORIZONTAL_SIZES[size] : SIZES[size];
  return (
    <span
      className={cn("inline-flex items-center text-foreground", s.gap, className)}
      aria-label={PRODUCT_NAME}
    >
      <ProductLogo className={cn(s.icon, "shrink-0")} />
      {!iconOnly &&
        (layout === "horizontal" ? (
          <ChessManagerHorizontalWordmark className={cn(s.wordmark, "w-auto")} />
        ) : (
          <ChessManagerWordmark className={cn(s.wordmark, "w-auto")} />
        ))}
    </span>
  );
}

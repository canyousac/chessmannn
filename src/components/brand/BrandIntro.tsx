import { cn } from "@/lib/utils";
import { LOGO_PATH } from "@/components/brand/ChessManagerLogo";

const ICON_TOP = "M30 22 L122 22 L130 30 L130 114 L122 122 L30 122 L21 114 L21 31 Z";
const ICON_BOTTOM =
  "M30 137 L122 137 L130 145 L130 233 L122 242 L30 242 L21 233 L21 145 Z M37 146 L114 146 L120 152 L120 227 L114 233 L37 233 L31 227 L31 152 Z";

type BrandIntroProps = {
  className?: string;
};

/**
 * Animated chessmanager.in brand intro.
 *
 * Phase 1/2: the icon fades and scales in and settles (0-650ms). Phase 3: the
 * supplied wordmark is revealed left to right with a clip-path mask
 * (650-1150ms). Phase 4/5: the finished lockup settles and holds — it plays
 * once and never loops. Pure CSS (opacity / transform / clip-path); under
 * prefers-reduced-motion the complete lockup is shown immediately.
 *
 * The artwork is the existing brand SVG — no geometry is recreated or altered.
 */
export function BrandIntro({ className }: BrandIntroProps) {
  return (
    <div
      className={cn("brand-intro flex h-16 items-center text-foreground", className)}
      role="img"
      aria-label="chessmanager.in"
    >
      <svg
        className="brand-intro-icon h-full w-auto"
        viewBox="0 0 152 245"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
        focusable="false"
        fill="currentColor"
      >
        <path fillRule="evenodd" d={ICON_TOP} />
        <path fillRule="evenodd" d={ICON_BOTTOM} />
      </svg>
      <svg
        className="brand-intro-word h-[45%] w-auto"
        viewBox="150 52 838 126"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
        focusable="false"
        fill="currentColor"
      >
        <g transform="translate(-12, -13)">
          <path fillRule="evenodd" d={LOGO_PATH} />
        </g>
      </svg>
    </div>
  );
}

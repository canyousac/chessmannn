import { PRODUCT_NAME } from "@/lib/brand";

type ProductLogoProps = {
  /** Sizing classes. The artwork keeps its 1:2 aspect ratio. */
  className?: string;
  title?: string;
};

/**
 * Official ChessManager product logo. Source of truth for the product mark —
 * do not redraw or substitute another icon. Aspect ratio is fixed at 104:204
 * by the viewBox, so any width/height class keeps the artwork undistorted.
 */
export function ProductLogo({ className = "h-7", title = PRODUCT_NAME }: ProductLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 104 204"
      className={className}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={title}
    >
      <g stroke="#000000" strokeWidth="2">
        <rect x="2" y="2" width="100" height="100" fill="#FFFFFF" />
        <rect x="2" y="102" width="100" height="100" fill="#000000" />
      </g>
    </svg>
  );
}

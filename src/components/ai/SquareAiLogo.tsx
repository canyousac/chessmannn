import { cn } from "@/lib/utils";

/**
 * Square AI logo: the favicon's filled chamfered square with a blue curved four-point
 * sparkle centered inside, matching the supplied reference.
 * Theme switching is CSS-driven via the `dark` class, so it updates instantly.
 */
export function SquareAiLogo({
  className,
  round = false,
}: {
  className?: string;
  round?: boolean;
}) {
  return (
    <span
      role="img"
      aria-label="Square AI"
      className={cn("inline-flex size-8 shrink-0 items-center justify-center", className)}
    >
      <svg viewBox="0 0 24 24" className="size-full" aria-hidden="true" focusable="false">
        {round ? (
          <circle cx="12" cy="12" r="12" className="fill-square-ai-square" />
        ) : (
          <path
            d="M30 22 L122 22 L130 30 L130 114 L122 122 L30 122 L21 114 L21 31 Z"
            transform="translate(-4.624 -5.28) scale(.220183 .24)"
            className="fill-square-ai-square"
          />
        )}
        <path
          d="M12 3.4 C12.18 3.4 12.26 3.6 12.32 3.84 C13.6 9.18 14.52 10.1 20.16 11.68 C20.4 11.74 20.6 11.82 20.6 12 C20.6 12.18 20.4 12.26 20.16 12.32 C14.52 13.9 13.6 14.82 12.32 20.16 C12.26 20.4 12.18 20.6 12 20.6 C11.82 20.6 11.74 20.4 11.68 20.16 C10.4 14.82 9.48 13.9 3.84 12.32 C3.6 12.26 3.4 12.18 3.4 12 C3.4 11.82 3.6 11.74 3.84 11.68 C9.48 10.1 10.4 9.18 11.68 3.84 C11.74 3.6 11.82 3.4 12 3.4 Z"
          className="fill-square-ai-sparkle"
        />
      </svg>
    </span>
  );
}

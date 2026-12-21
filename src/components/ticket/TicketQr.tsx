// Reusable ticket QR code.
//
// The matrix is computed synchronously (pure JS, no canvas, no network) and
// rendered as inline SVG, so the code is present on the very first paint —
// during SSR as well as on the client. No async import, no placeholder, no
// reflow. html-to-image serialises inline SVG, so PNG export still works.

import { useMemo } from "react";
import { create as createQr } from "qrcode";

import { cn } from "@/lib/utils";

export interface TicketQrProps {
  /** Value encoded in the QR — typically the public status URL. */
  value: string;
  /** Caption rendered under the code, e.g. the registration number. */
  caption?: string | null;
  /** Rendered pixel size of the QR image. */
  size?: number;
  /** Optional width of the white frame around the QR image. */
  frameWidth?: number;
  className?: string;
  label?: string;
}

export function TicketQr({
  value,
  caption,
  size = 176,
  frameWidth,
  className,
  label = "Scan to open the live registration status page",
}: TicketQrProps) {
  const svg = useMemo(() => {
    try {
      const qr = createQr(value, { errorCorrectionLevel: "M" });
      const count = qr.modules.size;
      const margin = 1;
      const dim = count + margin * 2;
      let path = "";
      for (let y = 0; y < count; y += 1) {
        for (let x = 0; x < count; x += 1) {
          if (qr.modules.get(x, y)) {
            path += `M${x + margin} ${y + margin}h1v1h-1z`;
          }
        }
      }
      return { dim, path };
    } catch {
      return null;
    }
  }, [value]);

  return (
    <figure className={cn("flex flex-col items-center gap-3", className)}>
      <div
        className="rounded-xl bg-white p-3 shadow-sm"
        style={{ width: frameWidth ?? size + 24, maxWidth: "100%" }}
      >
        {svg ? (
          <svg
            role="img"
            aria-label={label}
            viewBox={`0 0 ${svg.dim} ${svg.dim}`}
            width={size}
            height={size}
            shapeRendering="crispEdges"
            className="h-auto w-full"
          >
            <rect width={svg.dim} height={svg.dim} fill="#ffffff" />
            <path d={svg.path} fill="#000000" />
          </svg>
        ) : null}
      </div>
      {caption ? (
        <figcaption className="text-muted-foreground font-mono text-sm tracking-[0.3em] uppercase">
          {caption}
        </figcaption>
      ) : null}
    </figure>
  );
}

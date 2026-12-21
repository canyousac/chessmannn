// ShareCard — the folded-corner share card used by every "Share" popover
// (public page and registration form, for events and tournaments). It is
// purely presentational: callers supply the URL, copy/open handlers, the QR
// fold trigger, and an optional full-bleed footer action (offline/close).

import { useState, type ReactNode } from "react";
import { ArrowLeft, Check, Copy, ExternalLink, Pencil, QrCode } from "lucide-react";

const HATCH = "repeating-linear-gradient(135deg, var(--border) 0 1px, transparent 1px 5px)";

interface FooterAction {
  label: string;
  disabled?: boolean;
  onClick: () => void;
}

interface Props {
  title: string;
  subtitle: string;
  /** Absolute public URL shown in the pill and used by the rows. */
  url: string;
  copied: boolean;
  onCopy: () => void;
  openHref: string;
  openLabel: string;
  /** QR panel (PublicPageQr variant="panel") shown on the card's flipped back. */
  qr?: ReactNode;
  footer?: FooterAction;
  /** Shows a pencil in the URL pill that starts editing the link. */
  onEditUrl?: () => void;
  /** Replaces the URL pill (e.g. with an inline link editor). */
  urlSlot?: ReactNode;
}

export function ShareCard({
  title,
  subtitle,
  url,
  copied,
  onCopy,
  openHref,
  openLabel,
  qr,
  footer,
  onEditUrl,
  urlSlot,
}: Props) {
  const [flipped, setFlipped] = useState(false);
  return (
    <div className="[perspective:1200px] [filter:drop-shadow(0_10px_28px_color-mix(in_oklab,var(--primary)_35%,transparent))]">
      <div
        className="relative grid w-full grid-cols-[minmax(0,1fr)] transition-transform duration-500 [transform-style:preserve-3d] motion-reduce:transition-none"
        style={{ transform: flipped ? "rotateY(180deg)" : undefined }}
      >
        <div
          className="relative min-w-0 [grid-area:1/1] [backface-visibility:hidden]"
          aria-hidden={flipped}
          inert={flipped}
        >
          <section
            aria-label={title}
            className="rounded-[28px] bg-card shadow-xl [clip-path:polygon(0_0,calc(100%-56px)_0,100%_56px,100%_100%,0_100%)]"
          >
            <div className="px-5 pt-6">
              <h3 className="text-2xl font-medium tracking-tight">{title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
              {urlSlot ?? (
                <div className="mt-4 mb-3 flex items-center gap-1 rounded-2xl bg-muted py-1 pr-1 pl-4 text-sm">
                  <span className="min-w-0 flex-1 truncate py-2" title={url}>
                    {url}
                  </span>
                  {onEditUrl ? (
                    <button
                      type="button"
                      onClick={onEditUrl}
                      aria-label="Edit link"
                      title="Edit link"
                      className="grid size-9 flex-none place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Pencil className="size-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              )}

              <button
                type="button"
                onClick={onCopy}
                className="mb-2 flex h-12 w-full items-center gap-3 rounded-full border border-primary bg-primary px-2 text-[15px] font-semibold text-primary-foreground transition-transform active:scale-[0.99]"
              >
                <span className="grid size-9 flex-none place-items-center rounded-full bg-white/20">
                  {copied ? (
                    <Check className="size-4.5" aria-hidden="true" />
                  ) : (
                    <Copy className="size-4.5" aria-hidden="true" />
                  )}
                </span>
                {copied ? "Link copied" : "Copy link"}
              </button>
              <a
                href={openHref}
                target="_blank"
                rel="noopener noreferrer"
                className="mb-2 flex h-12 w-full items-center gap-3 rounded-full border bg-card px-2 text-[15px] font-semibold transition-transform active:scale-[0.99]"
              >
                <span className="grid size-9 flex-none place-items-center rounded-full bg-muted">
                  <ExternalLink className="size-4.5" aria-hidden="true" />
                </span>
                {openLabel}
              </a>
            </div>

            {footer ? (
              <button
                type="button"
                disabled={footer.disabled}
                onClick={footer.onClick}
                className="mt-2 w-full bg-muted py-4 text-sm font-medium text-muted-foreground disabled:opacity-60"
                style={{ backgroundImage: HATCH }}
              >
                {footer.label}
              </button>
            ) : (
              <div className="h-5" />
            )}
          </section>
          {qr ? (
            <button
              type="button"
              onClick={() => setFlipped(true)}
              aria-label="Show QR code"
              className="absolute right-0 top-0 size-14 rounded-bl-xl bg-gradient-to-br from-border to-muted [clip-path:polygon(0_0,0_100%,100%_100%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <QrCode
                className="absolute bottom-2 left-2 size-6 text-orange-500"
                aria-hidden="true"
              />
            </button>
          ) : null}
        </div>
        {qr ? (
          <section
            aria-label={`${title} QR code`}
            aria-hidden={!flipped}
            inert={!flipped}
            className="relative flex min-w-0 flex-col items-center justify-center overflow-hidden rounded-[28px] bg-card px-5 py-4 shadow-xl [grid-area:1/1] [backface-visibility:hidden] [transform:rotateY(180deg)]"
          >
            <button
              type="button"
              onClick={() => setFlipped(false)}
              aria-label="Back to link"
              className="absolute left-3 top-3 grid size-9 place-items-center rounded-full bg-muted text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="size-4.5" aria-hidden="true" />
            </button>
            {qr}
          </section>
        ) : null}
      </div>
    </div>
  );
}

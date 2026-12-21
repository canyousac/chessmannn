// Mobile public-registration screen chrome.
//
// Layout comes from the approved mobile reference: a full-height column with a
// single scroll area and a safe-area-aware sticky footer holding the primary
// CTA. Presentation only — no registration logic lives here.

import type { ReactNode } from "react";
import { ChevronLeft, Share2 } from "lucide-react";

export function MobileScreen({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="rm-root">
      <div className="rm-scroll">{children}</div>
      {footer ? <div className="rm-footer">{footer}</div> : null}
    </div>
  );
}

export function MobileTopBar({
  backLabel,
  onBack,
  title,
  onShare,
}: {
  backLabel?: string;
  onBack?: () => void;
  title?: string;
  onShare?: () => void;
}) {
  return (
    <div className="rm-topbar">
      {onBack ? (
        <button type="button" className="rm-link-btn" onClick={onBack}>
          <ChevronLeft aria-hidden="true" size={17} />
          {backLabel ?? "Back"}
        </button>
      ) : (
        <span />
      )}
      {title ? <span className="rm-topbar-title">{title}</span> : null}
      {onShare ? (
        <button type="button" className="rm-link-btn" onClick={onShare} aria-label="Share">
          <Share2 aria-hidden="true" size={17} />
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}

export function MobilePrimaryButton({
  label,
  onClick,
  disabled = false,
  footnote,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  footnote?: ReactNode;
}) {
  return (
    <>
      <button type="button" className="rm-btn-primary" onClick={onClick} disabled={disabled}>
        {label}
      </button>
      {footnote ? <div className="rm-footnote">{footnote}</div> : null}
    </>
  );
}

export function MobileNotice({
  title,
  body,
  tone = "info",
}: {
  title: string;
  body?: string | null;
  tone?: "info" | "error";
}) {
  return (
    <div className={tone === "error" ? "rm-notice rm-notice-error" : "rm-notice"} role="status">
      <p className="rm-notice-title">{title}</p>
      {body ? <p className="rm-notice-body">{body}</p> : null}
    </div>
  );
}

export function MobileGroupLabel({ children }: { children: ReactNode }) {
  return <p className="rm-group-label">{children}</p>;
}

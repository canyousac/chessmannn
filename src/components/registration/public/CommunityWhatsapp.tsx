// Optional "Community WhatsApp" block, shown only when the organizer saved a
// valid WhatsApp link in the registration details. Presentation only: the URL
// always comes from the single saved branding value.

import { sanitizeWhatsappUrl } from "@/lib/events/event-details";
import { WhatsappLogo } from "@/components/registration/public/WhatsappLogo";

export interface CommunityWhatsappProps {
  url: string | null | undefined;
  body?: string;
  /** `mobile` uses the public mobile card classes; `card` the desktop card. */
  variant?: "card" | "mobile";
  className?: string;
}

export function CommunityWhatsapp({
  url,
  body = "Join our WhatsApp community for event updates, announcements and featured events.",
  variant = "card",
  className,
}: CommunityWhatsappProps) {
  const href = sanitizeWhatsappUrl(url);
  if (!href) return null;

  if (variant === "mobile") {
    return (
      <div className={`rm-card ${className ?? ""}`} style={{ marginTop: 12 }}>
        <p className="rm-about-title" style={{ marginBottom: 8 }}>
          Community WhatsApp
        </p>
        <p className="rm-about-body" style={{ marginBottom: 10 }}>
          {body}
        </p>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 text-sm font-semibold text-white"
        >
          <WhatsappLogo className="h-4 w-auto" />
          Join WhatsApp Community
        </a>
      </div>
    );
  }

  return (
    <div className={`h-fit rounded-2xl border border-border bg-card p-5 ${className ?? ""}`.trim()}>
      <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
        <WhatsappLogo className="h-4 w-auto text-[#25D366]" />
        Community WhatsApp
      </p>
      <p className="mb-3 text-sm text-muted-foreground">{body}</p>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 text-sm font-semibold text-white"
      >
        <WhatsappLogo className="h-4 w-auto" />
        Join WhatsApp Community
      </a>
    </div>
  );
}

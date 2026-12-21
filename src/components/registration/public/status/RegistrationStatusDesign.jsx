/**
 * ChessManager.in — registration status page ("You're all set")
 *
 *   npm i motion qrcode.react lucide-react
 *
 * Breakpoints
 *   mobile  < 640px     bottom sheet over a hero. Drag the sheet up (or tap the map's
 *                       expand icon) and the map grows into a header; the fullscreen
 *                       button takes it to ~72% of the screen; the chevron collapses.
 *   tablet  640–1023px  bento layout, no event-day tile
 *   desktop >= 1024px   bento layout, with the event-day status tile
 *
 * The route supplies its server-authoritative public registration status.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, animate, motion } from "motion/react";
import { TicketQr } from "@/components/ticket/TicketQr";
import { ChessManagerBrand } from "@/components/brand/ChessManagerBrand";
import { useStatusBreakpoint } from "@/hooks/useStatusBreakpoint";
import { ResponsiveStatusLayouts } from "@/components/registration/public/status/ResponsiveStatusLayouts";
import { WhatsappLogo } from "@/components/registration/public/WhatsappLogo";
import { sanitizeWhatsappUrl } from "@/lib/events/event-details";
import { venueDirectionsUrl, venueMapEmbedUrl } from "@/lib/registration/publicLandingTarget";
import { participantPaymentStatusLabel } from "@/lib/payment";
import { registerAnotherPlayerPath } from "@/lib/registration/public-link";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarPlus,
  Check,
  ChevronDown,
  CircleCheck,
  Clock,
  Download,
  Flag,
  Hourglass,
  MapPin,
  Maximize,
  Maximize2,
  Minimize,
  Navigation,
  Phone,
  Printer,
  RefreshCw,
  Route,
  Share2,
  ShieldCheck,
  Ticket,
  Trophy,
  User,
  UserPlus,
  X,
} from "lucide-react";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const cx = (...a) => a.filter(Boolean).join(" ");
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

const parseDay = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const fmt = (date, opts) => new Intl.DateTimeFormat("en-IN", opts).format(date);
const ymd = (d) =>
  `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;

/** upcoming (N days) | today | done — derived from the event dates, nothing to set by hand. */
function eventPhase({ start, end }) {
  if (!start || !end) return { state: "unknown" };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const s = parseDay(start);
  const e = parseDay(end);
  if (today > e) return { state: "done" };
  if (today >= s) return { state: "today", multiDay: start !== end };
  return { state: "upcoming", days: Math.round((s - today) / 86400000) };
}

function venueLinks(v) {
  const q = encodeURIComponent(`${v.name} ${v.address}`);
  return {
    maps: v.mapsUrl || `https://www.google.com/maps/search/?api=1&query=${q}`,
    directions: v.directionsUrl || `https://www.google.com/maps/dir/?api=1&destination=${q}`,
  };
}

function googleCalendarUrl({ title, start, end, location, details }) {
  const s = parseDay(start);
  const e = parseDay(end);
  e.setDate(e.getDate() + 1); // all-day events end exclusive
  const p = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${ymd(s)}/${ymd(e)}`,
    location,
    details,
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}

const initials = (name) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

/* -------------------------------------------------------------------------- */
/*  Small shared pieces                                                        */
/* -------------------------------------------------------------------------- */

function Pill({ children, className }) {
  return (
    <span
      className={cx(
        "inline-flex h-6 items-center whitespace-nowrap rounded-full bg-blue-500 px-3 text-xs font-medium text-white",
        className,
      )}
    >
      {children}
    </span>
  );
}

function ConfirmedBadge({ className }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full bg-emerald-400/15 px-3 text-xs text-emerald-400",
        className,
      )}
    >
      <Check className="h-3.5 w-3.5" aria-hidden />
      Confirmed
    </span>
  );
}

function AcademyLogo({ academy, size = 44 }) {
  return academy.logoUrl ? (
    <img
      src={academy.logoUrl}
      alt={`${academy.name} logo`}
      style={{ width: size, height: size }}
      className="shrink-0 rounded-xl object-cover"
    />
  ) : (
    <div
      role="img"
      aria-label={`${academy.name} logo`}
      style={{ width: size, height: size }}
      className="grid shrink-0 place-items-center rounded-xl bg-yellow-400 text-[15px] font-medium text-yellow-950"
    >
      {initials(academy.name)}
    </div>
  );
}

function ContactButton({ academy, small }) {
  if (!academy.contactHref) return null;
  return (
    <a
      href={academy.contactHref}
      className={cx(
        "flex shrink-0 items-center gap-1.5 rounded-full bg-blue-500/20 font-medium text-blue-400 transition hover:bg-blue-500/30",
        small ? "h-9 px-3.5 text-[13px]" : "h-[38px] px-4 text-[13.5px]",
      )}
    >
      <Phone className="h-4 w-4" aria-hidden />
      Contact organizer
    </a>
  );
}

function OrganizerRow({ academy }) {
  return (
    <div className="flex items-center gap-3.5 rounded-2xl bg-[#26262c] px-4 py-3">
      <AcademyLogo academy={academy} />
      <div className="flex-1 truncate text-base font-medium">{academy.name}</div>
      <ContactButton academy={academy} />
    </div>
  );
}

function MapView({ venue, interactive = true }) {
  if (!venue.mapEmbedUrl) {
    return (
      <div className="h-full w-full bg-[#1b1b1f]" role="img" aria-label="Map preview unavailable" />
    );
  }
  return (
    <iframe
      title={`Map of ${venue.name}`}
      src={venue.mapEmbedUrl}
      loading="lazy"
      referrerPolicy="no-referrer-when-downgrade"
      className={cx("h-full w-full border-0", !interactive && "pointer-events-none")}
    />
  );
}

function PassQr({ value, size }) {
  return <TicketQr value={value} size={size} frameWidth={size} caption={null} />;
}

const paymentView = (d) => ({
  label: d.paymentLabel,
  cls: d.paymentPositive ? "text-emerald-400" : "text-amber-400",
});

/* -------------------------------------------------------------------------- */
/*  Tablet + desktop (bento)                                                   */
/* -------------------------------------------------------------------------- */

function InfoTile({ icon: Icon, label, children, valueClass }) {
  return (
    <div className="min-w-0 rounded-2xl bg-[#26262c] px-4 py-3.5">
      <div className="flex items-center gap-2.5">
        <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full bg-[#33333b] text-white/70">
          <Icon className="h-[17px] w-[17px]" aria-hidden />
        </span>
        <span className="text-[12.5px] text-white/55">{label}</span>
      </div>
      <div className={cx("mt-3.5 text-[19px] font-medium", valueClass)}>{children}</div>
    </div>
  );
}

function PassCard({ d, layout, onDownload, passRef }) {
  const desktop = layout === "desktop";
  const pay = paymentView(d);
  const qrBox = desktop ? 164 : 170;
  return (
    <section ref={passRef} className="rounded-3xl bg-[#1c1c21] p-[22px]">
      <div className="mb-[18px] flex items-center justify-between">
        <h2 className="text-[26px] font-medium leading-tight">Tournament Pass</h2>
        <Pill>{d.tournamentName}</Pill>
      </div>

      <div
        className={cx("grid gap-3", desktop ? "grid-cols-[1fr_230px]" : "grid-cols-[1fr_210px]")}
      >
        <div className="grid grid-cols-2 gap-3">
          <InfoTile icon={Ticket} label="Registration ID" valueClass="font-mono">
            {d.registrationId}
          </InfoTile>
          <InfoTile icon={User} label="Player">
            {d.playerName}
          </InfoTile>
          <InfoTile icon={Trophy} label="Tournament">
            {d.tournamentName}
          </InfoTile>
          <InfoTile icon={ShieldCheck} label="Payment" valueClass={cx("text-[17px]", pay.cls)}>
            {pay.label}
          </InfoTile>
          <div className="col-span-2 flex items-center gap-2.5 rounded-2xl bg-[#26262c] px-4 py-3">
            <span className="grid h-[34px] w-[34px] place-items-center rounded-full bg-[#33333b] text-white/70">
              <Clock className="h-[17px] w-[17px]" aria-hidden />
            </span>
            <span className="flex-1 text-[12.5px] text-white/55">Registered</span>
            <span className="text-sm font-medium">
              {fmt(new Date(d.registeredAt), {
                day: "numeric",
                month: "short",
                year: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}
            </span>
          </div>
        </div>

        <div className="flex flex-col rounded-2xl bg-[#26262c] p-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px]">Scan at venue</span>
            <Pill>Confirmed</Pill>
          </div>
          <div
            className="mx-auto my-3.5 grid place-items-center rounded-[20px] bg-white"
            style={{ width: qrBox, height: qrBox }}
          >
            <PassQr value={d.passUrl} size={qrBox - 28} />
          </div>
          <div className="mt-auto flex items-center justify-between gap-2">
            <div>
              <div className="font-mono text-[15px] font-medium">{d.registrationId}</div>
              <div className="mt-0.5 text-[11.5px] text-white/55">Show this pass at the venue</div>
            </div>
            <button
              type="button"
              onClick={onDownload}
              aria-label="Download pass"
              className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-full bg-blue-500 text-white transition hover:bg-blue-600"
            >
              <Download className="h-[19px] w-[19px]" aria-hidden />
            </button>
          </div>
        </div>
      </div>

      <div className="mt-3">
        <OrganizerRow academy={d.academy} />
      </div>
      <p className="mt-3 text-xs text-white/55">
        Scan the QR to open your live registration status.
      </p>
    </section>
  );
}

function MiniCalendar({ start, end }) {
  const s = parseDay(start);
  const e = parseDay(end);
  const offset = (new Date(s.getFullYear(), s.getMonth(), 1).getDay() + 6) % 7; // Monday first
  const days = new Date(s.getFullYear(), s.getMonth() + 1, 0).getDate();
  const cells = [...Array(offset).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const inEvent = (day) => {
    const t = new Date(s.getFullYear(), s.getMonth(), day);
    return t >= s && t <= e;
  };
  return (
    <div className="grid grid-cols-7 gap-y-0.5 text-center text-[11.5px]">
      {"MTWTFSS".split("").map((l, i) => (
        <b key={i} className="pb-1 text-[10.5px] font-normal text-white/45">
          {l}
        </b>
      ))}
      {cells.map((day, i) => (
        <span
          key={i}
          className={cx(
            "flex h-[22px] items-center justify-center",
            day && inEvent(day)
              ? "rounded-[7px] bg-blue-500 font-medium text-white"
              : "text-white/85",
          )}
        >
          {day}
        </span>
      ))}
    </div>
  );
}

/** Desktop only. Before the event: "N days to go". On the day: "Today". Afterwards: "Completed". */
function EventDayTile({ phase }) {
  const cfg =
    phase.state === "upcoming"
      ? {
          Icon: Hourglass,
          title: phase.days === 1 ? "Tomorrow" : `${phase.days} days to go`,
          sub: "Bring this pass to the venue",
          tone: "text-blue-400",
          bg: "bg-blue-500/20",
        }
      : phase.state === "today"
        ? {
            Icon: Flag,
            title: phase.multiDay ? "In progress" : "Today",
            sub: "Show this pass at check-in",
            tone: "text-emerald-400",
            bg: "bg-emerald-400/15",
          }
        : phase.state === "unknown"
          ? {
              Icon: Clock,
              title: "Date to be announced",
              sub: "Check this page for updates",
              tone: "text-white/80",
              bg: "bg-[#33333b]",
            }
          : {
              Icon: CircleCheck,
              title: "Completed",
              sub: "Thanks for playing",
              tone: "text-white/80",
              bg: "bg-[#33333b]",
            };
  return (
    <div className="mt-3 flex items-center gap-3 rounded-2xl bg-[#26262c] px-3.5 py-3">
      <span
        className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-full", cfg.bg, cfg.tone)}
      >
        <cfg.Icon className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0">
        <div className="text-[11.5px] text-white/55">Event day</div>
        <div className={cx("mt-px text-[17px] font-medium", cfg.tone)}>{cfg.title}</div>
        <div className="mt-px text-[11.5px] text-white/55">{cfg.sub}</div>
      </div>
    </div>
  );
}

function AddToCalendar({ d, className }) {
  if (!d.event?.start) return null;
  return (
    <a
      href={googleCalendarUrl({
        title: `${d.tournamentName} · ${d.playerName}`,
        start: d.event.start,
        end: d.event.end,
        location: `${d.venue.name}, ${d.venue.address}`,
        details: `Registration ${d.registrationId}`,
      })}
      target="_blank"
      rel="noreferrer"
      className={cx(
        "flex items-center justify-center gap-2 rounded-full bg-blue-500 font-medium text-white transition hover:bg-blue-600",
        className,
      )}
    >
      <CalendarPlus className="h-[18px] w-[18px]" aria-hidden />
      Add to calendar
    </a>
  );
}

function ScheduleCard({ d, phase, showEventDay }) {
  if (!d.event?.start) return null;
  const s = parseDay(d.event.start);
  const e = parseDay(d.event.end ?? d.event.start);
  const day = (x) => fmt(x, { weekday: "short", month: "short", day: "numeric" });
  return (
    <section className="flex min-w-0 flex-col rounded-3xl bg-[#1c1c21] p-[22px]">
      <div className="mb-3.5 flex items-center justify-between">
        <h2 className="text-[26px] font-medium leading-tight">Event Schedule</h2>
        <Pill>{fmt(s, { month: "short", year: "numeric" })}</Pill>
      </div>
      <div className="mb-3 grid grid-cols-2 gap-3">
        {[
          ["Starts", s],
          ["Ends", e],
        ].map(([label, date]) => (
          <div key={label} className="rounded-2xl bg-[#26262c] px-3.5 py-2.5">
            <div className="text-[11.5px] text-white/55">{label}</div>
            <div className="mt-0.5 text-[14.5px] font-medium">{day(date)}</div>
          </div>
        ))}
      </div>
      <div className="rounded-2xl bg-[#26262c] px-3.5 py-3">
        <MiniCalendar start={d.event.start} end={d.event.end} />
      </div>
      {showEventDay && <EventDayTile phase={phase} />}
      <div className="mt-auto pt-3.5">
        <AddToCalendar d={d} className="h-[42px] w-full text-[13.5px]" />
      </div>
    </section>
  );
}

function VenueCard({ d, onExpand }) {
  const links = venueLinks(d.venue);
  return (
    <section className="rounded-3xl bg-[#1c1c21] p-[22px]">
      <div className="mb-3.5 flex items-center justify-between">
        <h2 className="text-[26px] font-medium leading-tight">Venue</h2>
        <a href={links.maps} target="_blank" rel="noreferrer">
          <Pill>Open in Maps</Pill>
        </a>
      </div>
      <div className="relative h-[190px] overflow-hidden rounded-[18px]">
        <MapView venue={d.venue} />
        <button
          type="button"
          onClick={onExpand}
          aria-label="Expand map"
          className="absolute right-2.5 top-2.5 grid h-[34px] w-[34px] place-items-center rounded-full bg-[#101014]/80 text-white"
        >
          <Maximize2 className="h-[17px] w-[17px]" aria-hidden />
        </button>
      </div>
      <div className="mt-3.5 flex items-center gap-3">
        <div className="flex-1 text-[15px] font-medium leading-snug">
          {d.venue.name}, {d.venue.address}
        </div>
        <a
          href={links.directions}
          target="_blank"
          rel="noreferrer"
          aria-label="Directions"
          className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-full bg-blue-500 text-white transition hover:bg-blue-600"
        >
          <Navigation className="h-[19px] w-[19px]" aria-hidden />
        </a>
      </div>
    </section>
  );
}

function QuickActions({ actions }) {
  const rows = [
    [UserPlus, "Register another", "Add a new player", actions.onRegisterAnother],
    [Download, "Download pass", "Save this pass image", actions.onDownloadPass],
    [Printer, "Print pass", "Print or save as PDF", actions.onPrintPass],
    [Share2, "Share", "Send this link", actions.onShare],
  ].filter(([, , , onClick]) => Boolean(onClick));
  return (
    <section className="rounded-3xl bg-[#1c1c21] p-[22px]">
      <div className="mb-2.5 flex items-start justify-between">
        <h2 className="text-[26px] font-medium leading-tight">
          Quick
          <br />
          actions
        </h2>
        <span className="grid h-10 w-10 place-items-center rounded-full bg-[#33333b] text-white/70">
          <ArrowUpRight className="h-[18px] w-[18px]" aria-hidden />
        </span>
      </div>
      {rows.map(([Icon, title, sub, onClick]) => (
        <button
          key={title}
          type="button"
          onClick={onClick}
          className="flex w-full items-center gap-3 py-[9px] text-left"
        >
          <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full bg-[#2c2c33] text-white/70">
            <Icon className="h-[17px] w-[17px]" aria-hidden />
          </span>
          <span className="flex-1">
            <span className="block text-sm font-medium">{title}</span>
            <span className="block text-[11.5px] text-white/55">{sub}</span>
          </span>
          <ArrowUpRight className="h-4 w-4 text-white/50" aria-hidden />
        </button>
      ))}
    </section>
  );
}

function WhatsAppCard({ href }) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <section className="relative flex flex-col rounded-3xl bg-[#1c1c21] p-[22px]">
      <button
        type="button"
        onClick={() => setOpen(false)}
        aria-label="Dismiss"
        className="absolute right-4 top-4 grid h-[34px] w-[34px] place-items-center rounded-full bg-[#2c2c33]"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
      <div className="mb-[18px] mt-2.5 h-16 w-24 rounded-t-[32px] rounded-b-[14px] bg-orange-500" />
      <div className="text-[19px] font-medium">Join the WhatsApp community</div>
      <p className="mb-[18px] mt-1.5 text-[13px] leading-snug text-white/55">
        Stay connected for event updates, announcements and featured events.
      </p>
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="mt-auto flex h-[42px] items-center gap-2 self-start rounded-full bg-green-600 px-[18px] text-sm font-medium text-white transition hover:bg-green-700"
      >
        <WhatsappLogo className="h-[19px] w-auto" />
        Join community
      </a>
    </section>
  );
}

function MapChips({ venue, small }) {
  const [active, setActive] = useState("venue");
  const links = venueLinks(venue);
  const chip = (id, Icon, label, onClick) => (
    <button
      key={id}
      type="button"
      onClick={() => {
        setActive(id);
        onClick?.();
      }}
      className={cx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-[10px] font-medium shadow",
        small ? "h-[30px] px-[11px] text-xs" : "h-[34px] px-3.5 text-[13px]",
        active === id ? "bg-blue-500 text-white" : "bg-white text-[#111]",
      )}
    >
      <Icon className="h-4 w-4" aria-hidden />
      {label}
    </button>
  );
  return (
    <>
      {venue.name || venue.address ? chip("venue", MapPin, "Venue") : null}
      {links.directions
        ? chip("dir", Route, "Directions", () =>
            window.open(links.directions, "_blank", "noreferrer"),
          )
        : null}
    </>
  );
}

function MapModal({ open, onClose, venue }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 bg-black/75"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          onKeyDown={(event) => {
            if (event.key === "Escape") onClose();
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Venue map"
            className="absolute inset-6 overflow-hidden rounded-[28px] bg-[#1b1b1f] md:inset-10"
            initial={{ scale: 0.94 }}
            animate={{ scale: 1 }}
            exit={{ scale: 0.94 }}
            transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            <MapView venue={venue} />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close venue map"
              autoFocus
              className="absolute left-4 top-4 grid h-[42px] w-[42px] place-items-center rounded-full bg-white text-[#111] shadow"
            >
              <ChevronDown className="h-5 w-5" aria-hidden />
            </button>
            <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-2.5 bg-[#18181c] px-5 pb-[18px] pt-3.5">
              <div className="flex gap-2">
                <MapChips venue={venue} />
              </div>
              <div className="min-w-[200px] flex-1 text-right text-[13px]">
                <b className="font-medium">{venue.name}</b>
                <span className="text-white/55"> · {venue.address}</span>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function BentoStatus({ d, layout, phase, actions, passRef, banner }) {
  const desktop = layout === "desktop";
  const [mapOpen, setMapOpen] = useState(false);
  return (
    <div className="min-h-screen bg-black px-4 py-6 text-white">
      <div
        className={cx(
          "mx-auto rounded-[28px] bg-[#101014] px-6 pb-6 pt-5 md:px-7",
          desktop ? "max-w-[1100px]" : "max-w-[768px]",
        )}
      >
        <header className="mb-5 flex items-center justify-between border-b border-white/10 pb-4">
          <ChessManagerBrand size="sm" layout="horizontal" className="text-white" />
          <button
            type="button"
            aria-label="Share registration"
            onClick={actions.onMenu}
            className="grid min-h-11 min-w-11 place-items-center rounded-full text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <Share2 className="h-5 w-5" aria-hidden />
          </button>
        </header>

        {banner ? <div className="mb-4">{banner}</div> : null}
        <div className="mb-5 flex items-end justify-between gap-4">
          <div>
            <p className="mb-1.5 text-sm text-white/55">
              Your registration for {d.tournamentName} is confirmed
            </p>
            <div className="flex items-center gap-3.5">
              <h1
                className={cx("font-medium leading-none", desktop ? "text-[52px]" : "text-[40px]")}
              >
                You’re all set
              </h1>
              <ConfirmedBadge className="h-[26px]" />
            </div>
          </div>
          {actions.onRegisterAnother ? (
            <button
              type="button"
              onClick={actions.onRegisterAnother}
              className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-[#1c1c21] px-[18px] text-[13.5px]"
            >
              <UserPlus className="h-[18px] w-[18px]" aria-hidden />
              Register another player
            </button>
          ) : null}
        </div>

        {desktop ? (
          <>
            <div className="grid grid-cols-[1.5fr_1fr] items-stretch gap-4">
              <PassCard
                d={d}
                layout={layout}
                onDownload={actions.onDownloadPass}
                passRef={passRef}
              />
              {d.event?.start ? <ScheduleCard d={d} phase={phase} showEventDay /> : null}
            </div>
            <div className="mt-4 grid grid-cols-[1.15fr_1fr_1fr] gap-4">
              {d.venue.name || d.venue.address ? (
                <VenueCard d={d} onExpand={() => setMapOpen(true)} />
              ) : null}
              <QuickActions actions={actions} />
              {d.whatsappUrl ? <WhatsAppCard href={d.whatsappUrl} /> : null}
            </div>
          </>
        ) : (
          <div className="grid gap-4">
            <PassCard d={d} layout={layout} onDownload={actions.onDownloadPass} passRef={passRef} />
            <div className="grid grid-cols-2 gap-4">
              {d.event?.start ? <ScheduleCard d={d} phase={phase} showEventDay={false} /> : null}
              {d.venue.name || d.venue.address ? (
                <VenueCard d={d} onExpand={() => setMapOpen(true)} />
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <QuickActions actions={actions} />
              {d.whatsappUrl ? <WhatsAppCard href={d.whatsappUrl} /> : null}
            </div>
          </div>
        )}

        <p className="mt-5 text-center text-xs text-white/40">
          Keep this link. It’s the only way to check your status.
        </p>
      </div>
      <MapModal open={mapOpen} onClose={() => setMapOpen(false)} venue={d.venue} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Mobile: hero + draggable sheet + map that grows into a header              */
/*                                                                             */
/*  p: 0 = resting sheet, 1 = sheet full height, map is a full-width header    */
/*  q: 0 = header map, 1 = map takes ~72% of the screen (fullscreen toggle)    */
/* -------------------------------------------------------------------------- */

const TICKET_MASK =
  "radial-gradient(circle 9px at 0 50%,#0000 97%,#000) left/51% 100% no-repeat," +
  "radial-gradient(circle 9px at 100% 50%,#0000 97%,#000) right/51% 100% no-repeat";

function Fab({ className, children, ...rest }) {
  return (
    <button
      type="button"
      className={cx(
        "grid h-[38px] w-[38px] place-items-center rounded-full bg-white text-[#111] shadow-md",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

function Tag({ className, children }) {
  return (
    <span
      className={cx(
        "inline-flex h-5 items-center rounded-[5px] px-2 text-[11px] font-medium",
        className,
      )}
    >
      {children}
    </span>
  );
}

function Divider({ children }) {
  return (
    <div className="my-3.5 flex items-center gap-2.5 text-[11px] text-white/40">
      <span className="h-px flex-1 bg-white/15" />
      {children}
      <span className="h-px flex-1 bg-white/15" />
    </div>
  );
}

function TimelineRow({ time, sub, subClass = "text-amber-500", marker, children }) {
  return (
    <div className="mb-1 grid grid-cols-[44px_14px_1fr] gap-x-2.5">
      <div className="text-xs leading-snug">
        {time}
        <br />
        <span className={subClass}>{sub}</span>
      </div>
      <div className="relative">
        <span className="absolute -bottom-2 left-[5px] top-1 w-[3px] rounded-sm bg-white/15" />
        <span
          className={cx(
            "absolute left-0 top-1 h-[13px] w-[13px] rounded-full border-2",
            marker ? "border-red-500 bg-red-500" : "border-[#6b6b76] bg-[#2c2c33]",
          )}
        />
      </div>
      <div>{children}</div>
    </div>
  );
}

function QrDialog({ open, onClose, d }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="absolute inset-0 z-[60] flex items-end bg-black/70"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          onKeyDown={(event) => {
            if (event.key === "Escape") onClose();
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Pass QR code"
            className="w-full rounded-t-[26px] bg-[#18181c] px-6 pb-8 pt-3 text-center"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-5 h-1 w-9 rounded-full bg-white/25" />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close QR code"
              autoFocus
              className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full bg-[#2c2c33]"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
            <div className="mx-auto grid h-[220px] w-[220px] place-items-center rounded-[22px] bg-white">
              <PassQr value={d.passUrl} size={188} />
            </div>
            <div className="mt-4 font-mono text-lg font-medium">{d.registrationId}</div>
            <div className="mt-1 text-[13px] text-white/55">Show this pass at the venue</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function MobileStatus({ d, phase, actions, passRef }) {
  const rootRef = useRef(null);
  const [size, setSize] = useState({ w: 390, h: 780 });
  const [p, setP] = useState(0);
  const [q, setQ] = useState(0);
  const [more, setMore] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const pRef = useRef(0);
  const qRef = useRef(0);
  const anim = useRef(null);
  const drag = useRef(null);

  // Sheet and map coordinates depend on the root size, so measure before paint
  // instead of showing the guessed fallback dimensions for an initial frame.
  useIsomorphicLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const measure = (w, h) => {
      if (w > 0 && h > 0) setSize({ w, h });
    };
    const bounds = el.getBoundingClientRect();
    measure(bounds.width, bounds.height);

    const ro = new ResizeObserver(([entry]) => {
      if (entry) measure(entry.contentRect.width, entry.contentRect.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const set = (np, nq) => {
    pRef.current = np;
    qRef.current = nq;
    setP(np);
    setQ(nq);
  };

  const go = useCallback((tp, tq, duration) => {
    anim.current?.stop();
    const p0 = pRef.current;
    const q0 = qRef.current;
    anim.current = animate(0, 1, {
      duration,
      ease: [0.4, 0, 0.2, 1],
      onUpdate: (k) => set(lerp(p0, tp, k), lerp(q0, tq, k)),
    });
  }, []);

  /* geometry ------------------------------------------------------------- */
  const { w: W, h: H } = size;
  const m = 13;
  const gap = 10;
  const colW = (W - 2 * m - gap) / 2;
  const T1 = Math.max(Math.round(H * 0.45), 340); // resting sheet top
  const mapH2 = Math.round(H * 0.46); // header map height
  const SH = Math.max(Math.round(H * 0.72) - mapH2, 0); // extra height in fullscreen
  const sh = q * SH;
  const top = lerp(T1, 0, p);
  const mapH = lerp(137, mapH2, p) + sh;
  const mapTop = lerp(T1 + 42, 0, p);
  const mapLeft = lerp(m + colW + gap, 0, p);
  const mapW = lerp(colW, W, p);
  const mapBottom = mapTop + mapH;
  const overlay = clamp((p - 0.55) / 0.45);
  const lowTop = lerp(T1 + 263, mapH2 + 198, p) + sh;

  /* drag ------------------------------------------------------------------ */
  const onPointerDown = (e) => {
    if (e.target.closest("button, a") || qRef.current > 0.01) return;
    const y = e.clientY - rootRef.current.getBoundingClientRect().top;
    const pv = pRef.current;
    if ((pv < 0.02 && y > T1) || (pv > 0.98 && y > mapH2 && y < mapH2 + 198)) {
      anim.current?.stop();
      drag.current = { y: e.clientY, p0: pv };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };
  const onPointerMove = (e) => {
    if (!drag.current) return;
    set(clamp(drag.current.p0 - (e.clientY - drag.current.y) / T1), 0);
  };
  const endDrag = () => {
    if (!drag.current) return;
    const up = drag.current.p0 < 0.5;
    drag.current = null;
    go(up ? (pRef.current > 0.22 ? 1 : 0) : pRef.current < 0.78 ? 0 : 1, 0, 0.3);
  };

  /* content --------------------------------------------------------------- */
  const links = venueLinks(d.venue);
  const pay = paymentView(d);
  const eventDate = d.event?.start ? parseDay(d.event.start) : null;
  const note =
    phase.state === "done"
      ? "Thanks for playing"
      : phase.state === "today"
        ? "It’s event day. Show this pass at check-in"
        : phase.state === "unknown"
          ? "Your registration is confirmed. Event details will appear here when available."
          : `See you on ${fmt(eventDate, { day: "numeric", month: "short" })}. Bring this pass to the venue`;
  const registered = new Date(d.registeredAt);
  const scrollable = p > 0.99 && q === 0;

  return (
    <div
      ref={rootRef}
      className="relative h-svh w-full select-none overflow-hidden bg-[#101014] text-white"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      {/* hero (static; the sheet slides over it) */}
      <div
        className="absolute inset-x-0 top-0 z-[1] bg-[#14141b] px-[18px] pt-[62px]"
        style={{ height: T1 + 30 }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[12.5px] text-white/60">
              Your registration for {d.tournamentName} is confirmed
            </p>
            <h1 className="mt-1 text-[30px] font-medium leading-none">You’re all set</h1>
          </div>
          <ConfirmedBadge className="h-[22px]" />
        </div>
        <button
          type="button"
          onClick={() => setQrOpen(true)}
          aria-label="Show pass QR code"
          ref={passRef}
          className="mt-5 block w-full bg-[#1c2a4d] px-5 py-4 text-left"
          style={{ WebkitMask: TICKET_MASK, mask: TICKET_MASK }}
        >
          <span className="inline-block rounded-md bg-white px-2.5 py-1 font-mono text-sm font-medium text-[#111]">
            {d.registrationId}
          </span>
          <span className="mt-3 block text-sm text-[#dbe4ff]">
            Player <b className="font-medium text-white">{d.playerName}</b> · {d.tournamentName} ·{" "}
            {eventDate
              ? ` · ${fmt(eventDate, { weekday: "short", month: "short", day: "numeric" })}`
              : null}
          </span>
        </button>
        <button
          type="button"
          onClick={actions.onDownloadPass}
          className="mt-3 h-10 w-full rounded-full bg-white text-sm font-medium text-[#111]"
        >
          Download pass
        </button>
      </div>

      {/* sheet background + handle */}
      <div
        className="absolute left-0 z-[2] w-full touch-none bg-[#18181c]"
        style={{
          top,
          height: H - top + 40,
          borderRadius: `${lerp(26, 0, p)}px ${lerp(26, 0, p)}px 0 0`,
        }}
      />
      <div
        className="absolute left-1/2 z-[3] h-1 w-9 -translate-x-1/2 rounded-sm bg-white/25"
        style={{ top: top + 8, opacity: 1 - clamp(p * 2) }}
      />

      {/* header block: note, tiles, academy */}
      <p
        className="absolute left-0 z-[3] w-full touch-none text-center text-xs text-white/60"
        style={{ top: lerp(T1 + 19, mapH2 + 13, p) + sh }}
      >
        {note}
      </p>
      <div
        className="absolute z-[3] touch-none overflow-hidden rounded-[14px] bg-[#222228] px-3 py-2.5"
        style={{
          left: m,
          width: colW,
          top: lerp(T1 + 42, mapH2 + 35, p) + sh,
          height: lerp(72, 70, p),
        }}
      >
        <div className="text-[13px] font-medium leading-tight">{d.playerName}</div>
        <div className="mt-[3px] flex items-center gap-1.5 text-[11.5px] text-white/55">
          <User className="h-3 w-3" aria-hidden />
          {d.tournamentName}
        </div>
        <div className="mt-[3px] text-[11.5px] text-white/55">Pass {d.registrationId}</div>
      </div>
      <div
        className="absolute z-[4] touch-none overflow-hidden rounded-[14px] bg-[#222228] px-3 py-2.5"
        style={{
          left: lerp(m, m + colW + gap, p),
          width: colW,
          top: lerp(T1 + 123, mapH2 + 35, p) + sh,
          height: lerp(56, 70, p),
        }}
      >
        <div className="text-[13px] font-medium leading-tight">Payment</div>
        <Tag
          className={cx(
            "mt-1.5",
            d.paymentPositive
              ? "bg-emerald-400/15 text-emerald-400"
              : "bg-amber-400/15 text-amber-400",
          )}
        >
          {pay.label.replace("✓ ", "")}
        </Tag>
      </div>
      <div
        className="absolute z-[3] flex touch-none items-center gap-3 overflow-hidden rounded-[14px] bg-[#222228] px-3"
        style={{ left: m, width: W - 2 * m, height: 66, top: lerp(T1 + 189, mapH2 + 115, p) + sh }}
      >
        <AcademyLogo academy={d.academy} size={42} />
        <div className="flex-1 truncate text-[15px] font-medium">{d.academy.name}</div>
        <ContactButton academy={d.academy} small />
      </div>

      {/* lower, scrolling part of the sheet */}
      <div
        className={cx(
          "absolute left-0 z-[3] w-full px-3.5 pb-[max(24px,env(safe-area-inset-bottom))] [scrollbar-width:none]",
          scrollable ? "touch-pan-y overflow-y-auto" : "touch-none overflow-hidden",
        )}
        style={{
          top: lowTop,
          height: Math.max(0, H - lowTop),
          display: lowTop >= H ? "none" : "block",
        }}
      >
        <Divider>Registration</Divider>
        <TimelineRow
          time={fmt(registered, { hour: "numeric", minute: "2-digit" })}
          sub={fmt(registered, { month: "short", day: "numeric" })}
        >
          <div className="text-sm font-medium">Registered</div>
          <Tag className="mt-1.5 bg-emerald-400/15 text-emerald-400">Your registration</Tag>
          {more ? (
            <div className="mt-2.5 flex flex-col gap-2">
              <div className="text-[13px] font-medium">Registration confirmed</div>
              <div className="text-[13px] text-white/70">Payment: {d.paymentLabel}</div>
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => setMore((v) => !v)}
            className="flex items-center gap-1.5 pb-1 pt-2.5 text-[13px] font-medium underline"
          >
            <ChevronDown className={cx("h-4 w-4 transition", more && "rotate-180")} aria-hidden />
            {more ? "Show less" : "Show status details"}
          </button>
        </TimelineRow>

        {eventDate ? (
          <>
            <Divider>Event day</Divider>
            <TimelineRow
              time={fmt(eventDate, { month: "short", day: "numeric" })}
              sub={fmt(eventDate, { weekday: "short" })}
              marker
            >
              <div className="text-sm font-medium">{d.venue.name || "Event venue"}</div>
              {d.venue.address ? (
                <div className="mt-0.5 text-[11.5px] text-white/55">{d.venue.address}</div>
              ) : null}
            </TimelineRow>
            <AddToCalendar d={d} className="mt-3 h-[42px] w-full text-[13px]" />
          </>
        ) : null}

        <div className="mt-3 grid grid-cols-4 gap-2">
          {[
            [UserPlus, "Register another", actions.onRegisterAnother],
            [Download, "Download pass", actions.onDownloadPass],
            [Printer, "Print pass", actions.onPrintPass],
            [Share2, "Share link", actions.onShare],
          ]
            .filter(([, , onClick]) => Boolean(onClick))
            .map(([Icon, label, onClick]) => (
              <button
                key={label}
                type="button"
                onClick={onClick}
                className="flex flex-col items-center gap-1.5 rounded-[14px] bg-[#222228] px-0.5 pb-2.5 pt-3 text-[11px] leading-tight"
              >
                <Icon className="h-5 w-5" aria-hidden />
                <span className="px-1 text-center">{label}</span>
              </button>
            ))}
        </div>

        {d.whatsappUrl ? (
          <div className="mt-2 flex items-center gap-2.5 rounded-[14px] bg-[#222228] px-3 py-2.5">
            <div className="flex-1 text-[12.5px] leading-snug">
              <span className="font-medium">Join the WhatsApp community</span>
              <br />
              <span className="text-[11.5px] text-white/55">Updates and announcements.</span>
            </div>
            <a
              href={d.whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="flex h-9 items-center gap-1.5 rounded-full bg-green-600 px-3.5 text-[12.5px] font-medium"
            >
              <WhatsappLogo className="h-4 w-auto" />
              Join
            </a>
          </div>
        ) : null}
        <p className="mt-3.5 text-center text-[11px] text-white/40">
          Keep this link. It’s the only way to check your status.
        </p>
      </div>

      {/* map: card -> header -> fullscreen */}
      <div
        className="absolute z-[5] overflow-hidden bg-[#1b1b1f]"
        style={{
          left: mapLeft,
          top: mapTop,
          width: mapW,
          height: mapH,
          borderRadius: lerp(14, 0, p),
        }}
      >
        <MapView venue={d.venue} interactive={p > 0.99} />
      </div>
      <Fab
        aria-label="Expand map"
        onClick={() => go(1, 0, 0.42)}
        className="absolute z-[6] !h-[30px] !w-[30px] !bg-[#101014]/80 !text-white"
        style={{
          left: mapLeft + mapW - 38,
          top: mapTop + 8,
          opacity: clamp(1 - p * 3),
          pointerEvents: p < 0.05 ? "auto" : "none",
        }}
      >
        <Maximize2 className="h-[15px] w-[15px]" aria-hidden />
      </Fab>

      {/* map overlays (header + fullscreen states) */}
      <div style={{ opacity: overlay, pointerEvents: overlay > 0.9 ? "auto" : "none" }}>
        <span className="absolute right-3.5 top-16 z-[7] inline-flex h-[22px] items-center gap-1.5 rounded-md bg-green-700 px-2 text-[11px] font-medium">
          <span className="h-2 w-2 rounded-full bg-white" />
          Confirmed
        </span>
        <span className="absolute right-3.5 top-[90px] z-[7] inline-flex h-[22px] items-center rounded-md bg-white px-2 text-[11px] font-medium text-[#111]">
          {eventDate ? fmt(eventDate, { month: "short", day: "numeric" }) : null}
        </span>
        <Fab
          aria-label="Share"
          onClick={actions.onShare}
          className="absolute right-3.5 z-[7]"
          style={{ top: mapBottom - 135 }}
        >
          <Share2 className="h-[19px] w-[19px]" aria-hidden />
        </Fab>
        <Fab
          aria-label={q > 0.5 ? "Exit fullscreen map" : "Fullscreen map"}
          onClick={() => go(1, qRef.current > 0.5 ? 0 : 1, 0.34)}
          className="absolute right-3.5 z-[7]"
          style={{ top: mapBottom - 89 }}
        >
          {q > 0.5 ? (
            <Minimize className="h-[19px] w-[19px]" aria-hidden />
          ) : (
            <Maximize className="h-[19px] w-[19px]" aria-hidden />
          )}
        </Fab>
        <div
          className="absolute left-2.5 z-[7] flex gap-2 overflow-hidden"
          style={{ top: mapBottom - 36, width: W - 10 }}
        >
          <MapChips venue={d.venue} small />
        </div>
      </div>

      {/* top buttons */}
      <Fab
        aria-label={p > 0.5 ? "Collapse map" : "Back"}
        onClick={() => (p > 0.5 ? go(0, 0, 0.46) : actions.onBack?.())}
        className="absolute left-3 top-3 z-[8]"
      >
        {p > 0.5 ? (
          <ChevronDown className="h-5 w-5" aria-hidden />
        ) : (
          <ArrowLeft className="h-5 w-5" aria-hidden />
        )}
      </Fab>
      <Fab
        aria-label="Refresh"
        onClick={actions.onRefresh}
        className="absolute right-3 top-3 z-[8]"
      >
        <RefreshCw className="h-[19px] w-[19px]" aria-hidden />
      </Fab>
      <div className="pointer-events-none absolute left-1/2 top-3 z-[8] -translate-x-1/2">
        <ChessManagerBrand size="xs" layout="horizontal" className="text-white" />
      </div>

      <QrDialog open={qrOpen} onClose={() => setQrOpen(false)} d={d} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Entry                                                                      */
/* -------------------------------------------------------------------------- */

export default function RegistrationStatusDesign({
  status,
  token,
  registerAgainHref,
  organizerContact,
  onRefresh,
  banner,
}) {
  const bp = useStatusBreakpoint();
  const passRef = useRef(null);
  const downloadCardRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const registrationName = status.tournamentName ?? status.eventName ?? "Registration";
  const eventStart = status.schedule?.startDate?.slice(0, 10) ?? null;
  const eventEnd = status.schedule?.endDate?.slice(0, 10) ?? eventStart;
  const venueName = status.venue?.name?.trim() ?? "";
  const venueAddress = status.venue?.address?.trim() ?? "";
  const venueParts = [venueName, venueAddress];
  const paymentVerified = status.paymentStatus === "approved";
  const paymentPositive =
    paymentVerified || (!status.confirmation.paymentRequired && !status.paymentStatus);
  const paymentLabel = paymentVerified
    ? "Verified"
    : status.paymentStatus
      ? participantPaymentStatusLabel(status.paymentStatus, { method: status.paymentMethod })
      : status.confirmation.paymentRequired
        ? "Not submitted"
        : "Not required";
  const contactPhone = organizerContact?.phone?.trim();
  const contactEmail = organizerContact?.email?.trim();
  const contactHref = contactPhone
    ? `tel:${contactPhone.replace(/[^0-9+*#,;]/g, "")}`
    : contactEmail
      ? `mailto:${contactEmail}`
      : null;
  const statusUrl = `https://chessmanager.in/status/${encodeURIComponent(token)}`;
  const data = useMemo(
    () => ({
      tournamentName: registrationName,
      registrationId: status.registrationNumber ?? "—",
      playerName: status.playerName ?? "—",
      paymentLabel,
      paymentPositive,
      paymentVerified,
      registeredAt: status.submittedAt,
      passUrl: statusUrl,
      confirmed: status.confirmation.state === "confirmed",
      event: { start: eventStart, end: eventEnd },
      venue: {
        name: venueName,
        address: venueAddress,
        mapEmbedUrl: venueName || venueAddress ? venueMapEmbedUrl(venueParts) : null,
        mapsUrl: venueDirectionsUrl(venueParts, status.venue?.mapsUrl),
        directionsUrl: venueDirectionsUrl(venueParts, status.venue?.mapsUrl),
      },
      academy: {
        name: status.organization?.name ?? "Organizer",
        logoUrl: status.organization?.logoUrl ?? "",
        contactHref,
      },
      whatsappUrl: sanitizeWhatsappUrl(status.communityWhatsappUrl) ?? "",
    }),
    [
      contactHref,
      eventEnd,
      eventStart,
      paymentLabel,
      paymentPositive,
      paymentVerified,
      registrationName,
      status.confirmation.state,
      status.communityWhatsappUrl,
      status.organization?.logoUrl,
      status.organization?.name,
      status.paymentStatus,
      status.paymentMethod,
      status.playerName,
      status.registrationNumber,
      status.submittedAt,
      statusUrl,
      status.venue?.mapsUrl,
      venueAddress,
      venueName,
    ],
  );
  const phase = useMemo(() => eventPhase(data.event), [data.event]);

  const downloadPass = useCallback(async () => {
    const node = downloadCardRef.current;
    if (!node || busy) return;
    setBusy(true);
    try {
      const { toPng } = await import("html-to-image");
      const image = await toPng(node, { pixelRatio: 2, cacheBust: true });
      const link = document.createElement("a");
      link.href = image;
      link.download = `registration-${data.registrationId}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      toast.error("Could not create the pass image. Try printing the pass instead.");
    } finally {
      setBusy(false);
    }
  }, [busy, data.registrationId]);

  const share = useCallback(async () => {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: `${registrationName} registration`, url: statusUrl });
      } else {
        await navigator.clipboard.writeText(statusUrl);
        toast.success("Registration link copied");
      }
    } catch {
      // Sharing can be dismissed by the visitor.
    }
  }, [registrationName, statusUrl]);

  const safeRegisterPath = registerAnotherPlayerPath(registerAgainHref ?? status.registerPath);
  const actions = {
    onBack: () => window.history.back(),
    onMenu: share,
    onRefresh,
    onRegisterAnother: safeRegisterPath
      ? () => window.location.assign(safeRegisterPath)
      : undefined,
    onDownloadPass: downloadPass,
    onPrintPass: () => window.print(),
    onShare: share,
  };

  return (
    <>
      <div
        ref={downloadCardRef}
        aria-hidden="true"
        className="pointer-events-none fixed left-[-10000px] top-0 w-[360px] rounded-3xl bg-[#1c1c21] p-6 text-white print:hidden"
      >
        <p className="text-xs uppercase tracking-[0.18em] text-white/55">
          ChessManager · Registration pass
        </p>
        <h2 className="mt-2 text-2xl font-semibold">{data.tournamentName}</h2>
        <div className="mt-5 flex items-center justify-between gap-5">
          <div className="flex flex-col gap-3">
            <div>
              <div className="text-xs text-white/55">Registration ID</div>
              <strong className="font-mono text-lg">{data.registrationId}</strong>
            </div>
            <div>
              <div className="text-xs text-white/55">Player</div>
              <strong>{data.playerName}</strong>
            </div>
            <div>
              <div className="text-xs text-white/55">Payment</div>
              <strong>{data.paymentLabel}</strong>
            </div>
          </div>
          <PassQr value={data.passUrl} size={132} />
        </div>
        {data.event.start ? (
          <p className="mt-4 border-t border-white/10 pt-3 text-sm text-white/70">
            {fmt(parseDay(data.event.start), {
              weekday: "short",
              month: "short",
              day: "numeric",
              year: "numeric",
            })}
            {data.venue.name ? ` · ${data.venue.name}` : ""}
          </p>
        ) : null}
        <p className="mt-3 text-xs text-white/45">Scan to open this live registration status.</p>
      </div>
      <ResponsiveStatusLayouts
        mobile={
          <>
            {banner ? <div className="absolute left-3 right-3 top-3 z-20">{banner}</div> : null}
            <MobileStatus d={data} phase={phase} actions={actions} passRef={passRef} />
          </>
        }
        wide={
          <BentoStatus
            d={data}
            layout={bp === "mobile" ? "desktop" : bp}
            phase={phase}
            actions={actions}
            passRef={passRef}
            banner={banner}
          />
        }
      />
    </>
  );
}

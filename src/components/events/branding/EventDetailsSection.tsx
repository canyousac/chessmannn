import { Calendar, FileText, Info, Languages, MapPin, MessageCircle, Users } from "lucide-react";
import { sanitizeWhatsappUrl, type EventDetailsBranding } from "@/lib/events/event-details";
import { MarkdownTextarea } from "./MarkdownTextarea";

export interface EventDetailsSectionProps {
  eventId: string;
  event: {
    start_date: string | null;
    end_date: string | null;
    venue: string | null;
    city: string | null;
    description: string | null;
  };
  details: EventDetailsBranding;
  localEvent: {
    start_date: string;
    end_date: string;
    venue: string;
    city: string;
    description: string;
  };
  onLocalEventChange: (next: EventDetailsSectionProps["localEvent"]) => void;
  onChange: (details: EventDetailsBranding) => void;
  hideContent?: boolean;
}

export function EventDetailsSection({
  details,
  localEvent,
  onLocalEventChange,
  onChange,
  hideContent = false,
}: EventDetailsSectionProps) {
  const patch = (next: Partial<EventDetailsBranding>) => onChange({ ...details, ...next });
  const patchEvent = (next: Partial<EventDetailsSectionProps["localEvent"]>) =>
    onLocalEventChange({ ...localEvent, ...next });

  const whatsappInvalid =
    details.whatsapp_url.trim() !== "" && sanitizeWhatsappUrl(details.whatsapp_url) === null;

  return (
    <section className="card">
      <div className="chd">
        <div>
          <h2 className="ct">Event details</h2>
          <p className="sub">
            Shown in the information panel under the banner. Empty fields are hidden.
          </p>
        </div>
        <span className="ico">
          <FileText />
        </span>
      </div>

      {/* When */}
      <div className="pan">
        <div className="ph">
          <span className="ico">
            <Calendar />
          </span>
          When
        </div>
        <div className="r3">
          <div className="fld">
            <label htmlFor="dD">Date</label>
            <input
              className="in"
              id="dD"
              type="date"
              value={localEvent.start_date}
              onChange={(e) => patchEvent({ start_date: e.target.value })}
            />
          </div>
          <div className="fld">
            <label htmlFor="dE">End date</label>
            <input
              className="in"
              id="dE"
              type="date"
              value={localEvent.end_date}
              onChange={(e) => patchEvent({ end_date: e.target.value })}
            />
          </div>
          <div className="fld">
            <label htmlFor="dT">Start time</label>
            <input
              className="in"
              id="dT"
              type="time"
              value={details.start_time}
              onChange={(e) => patch({ start_time: e.target.value })}
            />
          </div>
        </div>
        <div className="fld mt-3">
          <label htmlFor="dU">Duration</label>
          <input
            className="in"
            id="dU"
            placeholder="e.g. 4 Hours"
            value={details.duration}
            onChange={(e) => patch({ duration: e.target.value })}
          />
        </div>
      </div>

      {/* Audience */}
      <div className="pan">
        <div className="ph">
          <span className="ico">
            <Users />
          </span>
          Audience
        </div>
        <div className="r2">
          <div className="fld">
            <label htmlFor="dA">Age limit</label>
            <input
              className="in"
              id="dA"
              placeholder="e.g. 18+"
              value={details.age_limit}
              onChange={(e) => patch({ age_limit: e.target.value })}
            />
          </div>
          <div className="fld">
            <label htmlFor="dL">Languages</label>
            <input
              className="in"
              id="dL"
              placeholder="e.g. English, Hindi"
              value={details.languages}
              onChange={(e) => patch({ languages: e.target.value })}
            />
          </div>
        </div>
      </div>

      {/* Where */}
      <div className="pan">
        <div className="ph">
          <span className="ico">
            <MapPin />
          </span>
          Where
        </div>
        <div className="r2">
          <div className="fld">
            <label htmlFor="dV">Venue</label>
            <input
              className="in"
              id="dV"
              value={localEvent.venue}
              onChange={(e) => patchEvent({ venue: e.target.value })}
            />
          </div>
          <div className="fld">
            <label htmlFor="dC">City</label>
            <input
              className="in"
              id="dC"
              value={localEvent.city}
              onChange={(e) => patchEvent({ city: e.target.value })}
            />
          </div>
        </div>
        <div className="fld mt-3">
          <label htmlFor="dO">Location (display override)</label>
          <input
            className="in"
            id="dO"
            value={details.location}
            onChange={(e) => patch({ location: e.target.value })}
          />
          <span className="hint">Shown on the public page instead of the venue name.</span>
        </div>
        <div className="fld">
          <label htmlFor="dX">Location details</label>
          <textarea
            className="in"
            id="dX"
            placeholder="Optional additional venue information"
            value={details.location_details}
            onChange={(e) => patch({ location_details: e.target.value })}
          />
        </div>
        <div className="fld">
          <label htmlFor="dM">Google Maps URL</label>
          <input
            className="in"
            id="dM"
            type="url"
            inputMode="url"
            placeholder="https://maps.app.goo.gl/..."
            value={details.maps_url}
            onChange={(e) => patch({ maps_url: e.target.value })}
          />
          <span className="hint">
            The navigate button opens this link. Leave empty to search the venue.
          </span>
        </div>
      </div>

      {/* Community */}
      <div className="pan">
        <div className="ph">
          <span className="ico">
            <MessageCircle />
          </span>
          Community
        </div>
        <div className="fld">
          <label htmlFor="dW">WhatsApp group URL</label>
          <input
            className="in"
            id="dW"
            inputMode="url"
            placeholder="https://chat.whatsapp.com/…"
            value={details.whatsapp_url}
            onChange={(e) => patch({ whatsapp_url: e.target.value })}
            aria-invalid={whatsappInvalid || undefined}
          />
          <span className={`hint ${whatsappInvalid ? "err" : ""}`}>
            {whatsappInvalid
              ? "Use a WhatsApp group link that starts with https://chat.whatsapp.com/"
              : "Optional. Share your community WhatsApp group for event updates, announcements and featured events."}
          </span>
        </div>
      </div>

      {/* Content */}
      {!hideContent && (
        <div className="pan">
          <div className="ph">
            <span className="ico">
              <Info />
            </span>
            Content
          </div>
          <div className="fld">
            <label htmlFor="dB">About the event</label>
            <MarkdownTextarea
              className="in h-[120px]"
              id="dB"
              value={localEvent.description}
              onChange={(v) => patchEvent({ description: v })}
            />
            <span className="hint">
              The public page shows the first four lines. Longer text opens behind "Read more".
            </span>
          </div>
          <div className="fld">
            <label htmlFor="dR">Terms & conditions</label>
            <MarkdownTextarea
              className="in h-[140px]"
              id="dR"
              value={details.terms}
              onChange={(v) => patch({ terms: v })}
            />
            <span className="hint">
              The public page shows the first four lines. Longer text opens behind "Read more".
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

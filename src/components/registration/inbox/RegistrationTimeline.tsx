// Phase 2.5 — renders `registration_events` (ADR-0027 §8).
//
// The trail is append-only and generic, so later phases (payment uploaded,
// payment verified, checked in) appear here with no change to this component.

import type { TimelineItem } from "@/lib/registration/inbox";

export interface RegistrationTimelineProps {
  items: readonly TimelineItem[];
}

export function RegistrationTimeline({ items }: RegistrationTimelineProps) {
  if (items.length === 0) {
    return <p className="text-muted-foreground type-subheadline">No history recorded yet.</p>;
  }
  return (
    <ol className="space-y-3">
      {items.map((item) => (
        <li key={item.id} className="border-border relative border-l pl-4">
          <span
            aria-hidden="true"
            className="bg-primary absolute -left-[4px] top-1.5 size-2 rounded-full"
          />
          <p className="type-subheadline font-medium">{item.label}</p>
          <p className="text-muted-foreground type-caption-1">
            <time dateTime={item.at}>{new Date(item.at).toLocaleString()}</time>
            {item.fromStatus && item.toStatus && item.fromStatus !== item.toStatus ? (
              <>
                {" "}
                · {item.fromStatus.replace(/_/g, " ")} → {item.toStatus.replace(/_/g, " ")}
              </>
            ) : null}
          </p>
          {item.detail ? <p className="mt-1 type-subheadline">{item.detail}</p> : null}
        </li>
      ))}
    </ol>
  );
}

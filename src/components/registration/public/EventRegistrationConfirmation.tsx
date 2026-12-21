// Phase 3 — event-level registration confirmation.
//
// Shows the single event registration reference plus the per-tournament entries
// that were created from it. Each entry is an ordinary tournament registration,
// so its own reference works with the existing status/payment pages.

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  summarizeEventEntries,
  type EventRegistrationEntry,
} from "@/lib/registration/eventEntries";

export interface EventRegistrationConfirmationProps {
  reference: string;
  entries: readonly EventRegistrationEntry[];
  confirmationMessage?: string | null;
  duplicateNotice?: string | null;
}

export function EventRegistrationConfirmation({
  reference,
  entries,
  confirmationMessage = null,
  duplicateNotice = null,
}: EventRegistrationConfirmationProps) {
  const summary = summarizeEventEntries(entries);

  return (
    <section className="space-y-4">
      <Alert>
        <AlertTitle>Registration received</AlertTitle>
        <AlertDescription>
          Your event reference is <span className="font-mono font-medium">{reference}</span>. Keep
          it to check your status later.
        </AlertDescription>
      </Alert>

      {confirmationMessage ? (
        <p className="text-muted-foreground text-sm">{confirmationMessage}</p>
      ) : null}

      {duplicateNotice ? (
        <Alert>
          <AlertTitle>Possible duplicate</AlertTitle>
          <AlertDescription>{duplicateNotice}</AlertDescription>
        </Alert>
      ) : null}

      <div className="space-y-2">
        <h2 className="text-lg font-medium tracking-tight">Your entries</h2>
        <p className="text-muted-foreground text-sm">
          {summary.total} entr{summary.total === 1 ? "y" : "ies"} created
          {summary.waitlisted > 0 ? ` · ${summary.waitlisted} on a waiting list` : ""}.
        </p>
      </div>

      <ul className="space-y-3">
        {entries.map((entry) => (
          <li key={entry.registration_id}>
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="font-medium">{entry.name}</p>
                  <p className="text-muted-foreground text-xs">
                    Reference <span className="font-mono">{entry.reference}</span>
                    {entry.registration_number ? ` · No. ${entry.registration_number}` : ""}
                    {entry.waitlist_position
                      ? ` · Waiting list position ${entry.waitlist_position}`
                      : ""}
                  </p>
                </div>
                <Badge variant={entry.status === "waitlisted" ? "secondary" : "default"}>
                  {entry.status === "waitlisted" ? "Waiting list" : "Pending review"}
                </Badge>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}

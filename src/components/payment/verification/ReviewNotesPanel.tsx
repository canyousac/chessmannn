// Phase 3.5 — organizer-only notes taken while reading a proof screenshot.
//
// Payment proofs are read by a human (ADR-0033): there is no extraction engine,
// so the only writable review artifact is a free-text internal note.

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export interface ReviewNotesPanelProps {
  internalNotes: string | null;
  pending: boolean;
  onSave: (notes: string | null) => void;
}

export function ReviewNotesPanel({ internalNotes, pending, onSave }: ReviewNotesPanelProps) {
  const [notes, setNotes] = useState(internalNotes ?? "");

  useEffect(() => {
    setNotes(internalNotes ?? "");
  }, [internalNotes]);

  return (
    <section aria-label="Organizer notes" className="space-y-2">
      <h3 className="type-subheadline font-semibold">Organizer notes</h3>
      <p className="text-muted-foreground type-caption-1">
        Visible to organizers only. Record what the screenshot shows next to its submission time.
      </p>
      <Textarea
        value={notes}
        rows={4}
        placeholder="e.g. UPI reference matches the submitted UTR"
        onChange={(event) => setNotes(event.target.value)}
      />
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        disabled={pending}
        onClick={() => onSave(notes.trim() === "" ? null : notes.trim())}
      >
        Save notes
      </Button>
    </section>
  );
}

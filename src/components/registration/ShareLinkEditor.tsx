// Inline editor for the link name inside a Share card. The link name is the
// tournament's (or event's) own slug, so the public page, registration and
// feedback links all change together; the server still validates uniqueness.

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { slugSchema, slugify } from "@/services/tournament/tournaments.schema";

interface Props {
  /** Shown before the editable part, e.g. "/t/". */
  prefix: string;
  /** Shown after the editable part, e.g. "/register". */
  suffix: string;
  initialSlug: string;
  entity: "tournament" | "event";
  onSave: (slug: string) => Promise<unknown>;
  onDone: () => void;
}

/** Lowercase, hyphenated while typing; a trailing hyphen is allowed mid-edit. */
function normalizeTyping(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 80);
}

export function ShareLinkEditor({ prefix, suffix, initialSlug, entity, onSave, onDone }: Props) {
  const [value, setValue] = useState(initialSlug);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const next = slugify(value);
    const parsed = slugSchema.safeParse(next);
    if (!parsed.success) {
      setError(
        next.length < 3
          ? "Please use at least 3 characters."
          : (parsed.error.issues[0]?.message ?? "Please choose another link name."),
      );
      return;
    }
    if (next === initialSlug) {
      onDone();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(next);
      onDone();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "We couldn't update the link.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="mt-4 mb-3 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label htmlFor="share-link-slug" className="text-sm font-medium">
        Link name
      </label>
      <div className="flex min-w-0 items-center rounded-2xl bg-muted px-3 text-sm focus-within:ring-2 focus-within:ring-ring">
        <span className="shrink-0 text-muted-foreground">{prefix}</span>
        <input
          id="share-link-slug"
          value={value}
          onChange={(e) => {
            setValue(normalizeTyping(e.target.value));
            setError(null);
          }}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby="share-link-slug-help"
          className="min-w-0 flex-1 bg-transparent py-3 outline-none"
        />
        {suffix ? <span className="shrink-0 text-muted-foreground">{suffix}</span> : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <p id="share-link-slug-help" className="text-xs text-muted-foreground">
        The {entity} page, registration and feedback links all use this name. Links you already
        shared will stop working.
      </p>
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" size="sm" variant="ghost" onClick={onDone} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={saving || value.length === 0}>
          {saving ? "Saving…" : "Save link"}
        </Button>
      </div>
    </form>
  );
}

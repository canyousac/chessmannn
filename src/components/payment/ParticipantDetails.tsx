// Participant block on "Complete your payment": the name, an expandable list
// of everything the registrant entered, and an edit dialog for correcting
// details before paying. Reads/writes go through the token-scoped server
// functions, which re-check that editing is still allowed.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Loader2, Pencil } from "lucide-react";

import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { RegistrationFormRenderer } from "@/components/registration/RegistrationFormRenderer";
import { RegistrationPhotoProvider } from "@/components/registration/RegistrationPhotoField";
import { Button } from "@/components/ui/button";
import { buildReviewRows } from "@/lib/registration/submission";
import type { RegistrationAnswers } from "@/lib/registration/validation";
import type { FieldValue } from "@/lib/registration/fieldTypes";
import {
  getPublicParticipantDetails,
  updatePublicParticipantDetails,
} from "@/services/registration/publicParticipantEdit.functions";

function initials(name: string | null): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (
    ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() ||
    "?"
  );
}

export function ParticipantDetails({
  token,
  fallbackName,
  fallbackContact,
}: {
  token: string | null;
  fallbackName: string | null;
  fallbackContact?: string | null;
}) {
  const queryClient = useQueryClient();
  const key = ["public-participant-details", token];
  const query = useQuery({
    queryKey: key,
    queryFn: () => getPublicParticipantDetails({ data: { token: token! } }),
    enabled: Boolean(token),
    staleTime: 30_000,
  });
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<RegistrationAnswers>({});
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (answers: RegistrationAnswers) =>
      updatePublicParticipantDetails({ data: { token: token!, answers } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: key });
      setEditing(false);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save your details."),
  });

  const data = query.data;
  const rows = data ? buildReviewRows(data.fields, data.answers as RegistrationAnswers) : [];
  const nameRow = data?.answers["full_name"];
  const name = typeof nameRow === "string" && nameRow.trim() ? nameRow : fallbackName;
  if (!name && !data) return null;

  return (
    <div className="who">
      <p className="l">Participant</p>
      <span className="av" aria-hidden="true">
        {initials(name)}
      </span>
      <div className="t">
        <b>{name}</b>
        {fallbackContact ? <small>{fallbackContact}</small> : null}
      </div>
      {data ? (
        <div className="who-act">
          {data.editable ? (
            <button
              type="button"
              className="cp"
              aria-label="Edit participant details"
              onClick={() => {
                setDraft({ ...(data.answers as RegistrationAnswers) });
                setError(null);
                setEditing(true);
              }}
            >
              <Pencil className="i" aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            className="who-tg"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "Hide details" : "View details"}
            <ChevronDown className="i" aria-hidden="true" data-open={open || undefined} />
          </button>
        </div>
      ) : null}
      {open && rows.length ? (
        <dl className="who-dl">
          {rows.map((row) => (
            <div key={row.key}>
              <dt>{row.label}</dt>
              <dd>{row.display}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {data ? (
        <ResponsiveDialog
          open={editing}
          onOpenChange={(v) => !save.isPending && setEditing(v)}
          title="Edit participant details"
          description="Correct anything that is wrong, then save and complete your payment."
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="outline" disabled={save.isPending} onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button
                disabled={save.isPending}
                onClick={() => {
                  setError(null);
                  save.mutate(draft);
                }}
              >
                {save.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                Save details
              </Button>
            </div>
          }
        >
          <RegistrationPhotoProvider value={{ mode: "view" }}>
            <RegistrationFormRenderer
              fields={data.fields}
              answers={draft}
              disabled={save.isPending}
              onChange={(k: string, v: FieldValue) => setDraft((d) => ({ ...d, [k]: v }))}
            />
          </RegistrationPhotoProvider>
          {error ? (
            <p role="alert" className="mt-3 whitespace-pre-wrap text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </ResponsiveDialog>
      ) : null}
    </div>
  );
}

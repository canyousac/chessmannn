import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ORBITER_PERMISSIONS,
  ORBITER_PERMISSION_LABELS,
  type OrbiterPermission,
} from "@/services/academy/academy-authorization";
import {
  validateAssignments,
  type AssignmentDraft,
  type EventOption,
  type TournamentOption,
} from "@/services/academy/orbiter-management";
import {
  groupAccessOptions,
  targetKey,
  tournamentCountLabel,
} from "@/services/academy/orbiter-event-access";
import { validateOrbiterAccount } from "@/services/academy/orbiter-credentials";

/** ISO <-> value of <input type="datetime-local"> (local wall clock). */
export function isoToLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function localInputToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export interface OrbiterAccessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  tournaments: TournamentOption[];
  /** Academy events; their tournaments are never repeated as standalone. */
  events?: EventOption[];
  /** Arbiter being edited (omitted when creating). */
  subject?: { name: string | null; email: string | null };
  initialAssignments?: AssignmentDraft[];
  saving?: boolean;
  onSubmit: (input: {
    email: string;
    displayName: string | null;
    assignments: AssignmentDraft[];
  }) => Promise<void> | void;
}

const ALL_PERMISSIONS = [...ORBITER_PERMISSIONS];

export function OrbiterAccessDialog({
  open,
  onOpenChange,
  mode,
  tournaments,
  events = [],
  subject,
  initialAssignments = [],
  saving = false,
  onSubmit,
}: OrbiterAccessDialogProps) {
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [drafts, setDrafts] = useState<Record<string, AssignmentDraft>>({});
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setEmail(subject?.email ?? "");
    setDisplayName(subject?.name ?? "");
    setErrors([]);
    // Keyed by target, so an existing direct tournament assignment is never
    // silently folded into (or replaced by) its event's assignment.
    setDrafts(
      Object.fromEntries(
        initialAssignments
          .map((a) => [targetKey(a), a] as const)
          .filter((entry): entry is readonly [string, AssignmentDraft] => entry[0] !== null),
      ),
    );
    // Re-seed whenever the dialog opens for a (possibly different) subject.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const assignments = useMemo(() => Object.values(drafts), [drafts]);

  const grouped = useMemo(
    () =>
      groupAccessOptions(
        events,
        tournaments.map((t) => ({
          id: t.id,
          name: t.name,
          academyId: t.academyId,
          eventId: t.eventId ?? null,
        })),
      ),
    [events, tournaments],
  );

  const toggleTarget = (target: AssignmentDraft, checked: boolean) => {
    const key = targetKey(target);
    if (!key) return;
    setDrafts((prev) => {
      const next = { ...prev };
      if (!checked) delete next[key];
      else next[key] = { ...target, permissions: ALL_PERMISSIONS, expiresAt: null };
      return next;
    });
  };

  const togglePermission = (key: string, permission: OrbiterPermission, checked: boolean) => {
    setDrafts((prev) => {
      const current = prev[key];
      if (!current) return prev;
      const permissions = checked
        ? [...new Set([...current.permissions, permission])]
        : current.permissions.filter((p) => p !== permission);
      return { ...prev, [key]: { ...current, permissions } };
    });
  };

  const setExpiry = (key: string, value: string) => {
    setDrafts((prev) => {
      const current = prev[key];
      if (!current) return prev;
      return { ...prev, [key]: { ...current, expiresAt: localInputToIso(value) } };
    });
  };

  /** One selectable row — identical for an event and a standalone tournament. */
  const renderTarget = ({
    key,
    target,
    name,
    detail,
  }: {
    key: string;
    target: AssignmentDraft;
    name: string;
    detail: string | null;
  }) => {
    const draft = drafts[key];
    const checked = Boolean(draft);
    return (
      <li key={key} className="rounded-md border border-border p-3">
        <label className="flex items-start gap-2">
          <Checkbox
            checked={checked}
            onCheckedChange={(value) => toggleTarget(target, value === true)}
            aria-label={`Assign ${name}`}
          />
          <span className="type-subheadline font-medium">{name}</span>
          {detail ? <span className="type-caption-1 text-muted-foreground">{detail}</span> : null}
        </label>

        {checked && draft ? (
          <div className="mt-3 space-y-3 pl-6">
            <div className="space-y-1.5">
              <Label htmlFor={`expiry-${key}`} className="type-caption-1">
                Access expires (leave empty for no expiry)
              </Label>
              <Input
                id={`expiry-${key}`}
                type="datetime-local"
                className="max-w-[15rem]"
                value={isoToLocalInput(draft.expiresAt)}
                onChange={(e) => setExpiry(key, e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <span className="type-caption-1 font-medium">Permissions</span>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {ALL_PERMISSIONS.map((permission) => (
                  <label key={permission} className="flex items-center gap-2 type-subheadline">
                    <Checkbox
                      checked={draft.permissions.includes(permission)}
                      onCheckedChange={(value) => togglePermission(key, permission, value === true)}
                      aria-label={`${ORBITER_PERMISSION_LABELS[permission]} for ${name}`}
                    />
                    {ORBITER_PERMISSION_LABELS[permission]}
                  </label>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </li>
    );
  };

  const handleSubmit = async () => {
    const result =
      mode === "create"
        ? validateOrbiterAccount({ email, assignments })
        : validateAssignments(assignments);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    await onSubmit({
      email,
      displayName: displayName.trim() ? displayName.trim() : null,
      assignments,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "Create Arbiter" : "Manage Arbiter access"}
          </DialogTitle>
          <DialogDescription>
            {mode === "create"
              ? "Create the operator's account now. You get a temporary password to hand over once; they must change it at first login. Access is limited to the tournaments and permissions you grant below."
              : "Tournament access, permissions and expiry are set per tournament. Unchecking a tournament revokes it and keeps the history."}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="pr-3">
          <div className="space-y-5">
            {mode === "create" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="orbiter-name">Name</Label>
                  <Input
                    id="orbiter-name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ravi Kumar"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="orbiter-email">Email</Label>
                  <Input
                    id="orbiter-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ravi@example.com"
                  />
                </div>
              </div>
            ) : (
              <div className="rounded-md border border-border p-3 type-subheadline">
                <p className="font-medium">{subject?.name ?? "Arbiter"}</p>
                <p className="text-muted-foreground">{subject?.email ?? "—"}</p>
              </div>
            )}

            <div className="space-y-4">
              <div>
                <h3 className="type-subheadline font-semibold">
                  {mode === "create" ? "Access" : "Event & tournament access"}
                </h3>
                <p className="type-caption-1 text-muted-foreground">
                  Selecting an event grants access to the tournaments that belong to it, now and
                  later. Only records in your academy are listed.
                </p>
              </div>

              {grouped.events.length === 0 && grouped.standalone.length === 0 ? (
                <p className="type-subheadline text-muted-foreground">
                  This academy has no events or tournaments yet.
                </p>
              ) : null}

              {grouped.events.length > 0 ? (
                <div className="space-y-2">
                  <p className="type-caption-1 font-semibold uppercase text-muted-foreground">
                    Events
                  </p>
                  <ul className="space-y-3">
                    {grouped.events.map((event) =>
                      renderTarget({
                        key: `event:${event.id}`,
                        target: { eventId: event.id, permissions: [], expiresAt: null },
                        name: event.name,
                        detail: tournamentCountLabel(event.tournamentCount),
                      }),
                    )}
                  </ul>
                </div>
              ) : null}

              {grouped.standalone.length > 0 ? (
                <div className="space-y-2">
                  <p className="type-caption-1 font-semibold uppercase text-muted-foreground">
                    Standalone tournaments
                  </p>
                  <ul className="space-y-3">
                    {grouped.standalone.map((tournament) =>
                      renderTarget({
                        key: `tournament:${tournament.id}`,
                        target: { tournamentId: tournament.id, permissions: [], expiresAt: null },
                        name: tournament.name,
                        detail: null,
                      }),
                    )}
                  </ul>
                </div>
              ) : null}
            </div>

            {errors.length > 0 ? (
              <ul className="space-y-1 type-subheadline text-destructive">
                {errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void handleSubmit()} disabled={saving} data-save-shortcut>
            {saving ? "Saving…" : mode === "create" ? "Create Arbiter" : "Save access"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Add/edit player dialog — bento panel layout matching the New player
// reference. Presentation only: the PlayerInput payload, validation schema
// and submit flow are unchanged.

import { useEffect, useMemo, useState } from "react";
import { Flag, IdCard, Loader2, Mail, Phone, User, Users } from "lucide-react";

import { ClubAvatar } from "@/components/clubs/ClubAvatar";
import { Button } from "@/components/ui/button";
import { SmartIdentifierField } from "@/components/player-lookup/SmartIdentifierField";
import { Input } from "@/components/ui/input";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { PlayerInput } from "@/services/player/players.schema";
import { playerInputSchema } from "@/services/player/players.schema";
import { FEDERATION_IDS, FEDERATION_ID_LABELS } from "@/lib/registration/federationIds";
import type { Player } from "@/services/player/players.functions";
import type { ClubOption } from "@/services/club/clubs.functions";

import "@/styles/player-form.css";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clubs: ClubOption[];
  initial?: Player | null;
  /** Pre-selects a club when creating a new player (e.g. from a club page). */
  defaultClubId?: string | null;
  onSubmit: (values: PlayerInput) => Promise<void> | void;
  submitting?: boolean;
  /**
   * Alternative ways to add players (e.g. Import players, Add existing
   * players). Rendered in the dialog footer so the organizer can switch
   * flows without hunting for the page-level dropdown.
   */
  alternativeActions?: { label: string; onSelect: () => void }[];
}

const UNASSIGNED = "__none__";

const AVATAR_GRADIENTS = [
  ["#ff9a5c", "#ff5a2e"],
  ["#6fa8ff", "#5b55e8"],
  ["#5fd0a5", "#17a053"],
  ["#ffb86b", "#f0603a"],
  ["#b79bff", "#7a56ee"],
  ["#ff8fb1", "#e0527a"],
] as const;

/** Initials + deterministic gradient for the live header preview. */
function avatarPreview(name: string): { initials: string; background?: string } {
  const n = name.trim();
  if (!n) return { initials: "" };
  let h = 0;
  for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [a, b] = AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
  return {
    initials: n
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase(),
    background: `linear-gradient(135deg,${a},${b})`,
  };
}

/** Whole years since a YYYY-MM-DD date of birth; null when invalid/future. */
function ageFromDob(dob: string | null | undefined): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  if (d > now || d.getFullYear() < 1900) return null;
  let y = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) y--;
  return y;
}

export function PlayerFormDialog({
  open,
  onOpenChange,
  clubs,
  initial,
  defaultClubId,
  onSubmit,
  submitting,
  alternativeActions,
}: Props) {
  const [values, setValues] = useState<PlayerInput>(() => defaults(initial, defaultClubId));
  // Raw text for the rating field so the user can clear it while typing;
  // an empty field means unrated (0) on submit.
  const [ratingText, setRatingText] = useState(() => String(initial?.rating ?? 0));
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      const d = defaults(initial, defaultClubId);
      setValues(d);
      setRatingText(String(d.rating));
      setErrors({});
    }
  }, [open, initial, defaultClubId]);

  const set = <K extends keyof PlayerInput>(key: K, value: PlayerInput[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  const avatar = useMemo(() => avatarPreview(values.name), [values.name]);
  const age = useMemo(() => ageFromDob(values.dob), [values.dob]);

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={
        <span className="player-form pf-head">
          <span
            className="pf-av"
            aria-hidden="true"
            style={avatar.background ? { background: avatar.background, color: "#fff" } : undefined}
          >
            {avatar.initials ? avatar.initials : <User />}
          </span>
          <span className="pf-tt">
            <h2>{initial ? "Edit player" : "New player"}</h2>
            <p>Fields marked with an asterisk are required.</p>
          </span>
        </span>
      }
      className="flex max-h-[85vh] w-[min(780px,calc(100vw-2rem))] max-w-none flex-col"
    >
      <form
        className="player-form"
        onSubmit={(e) => {
          e.preventDefault();
          // A second submit while the first is in flight would create a
          // duplicate player, so the in-flight state hard-blocks it.
          if (submitting) return;
          const parsed = playerInputSchema.safeParse(values);
          if (!parsed.success) {
            setErrors(
              Object.fromEntries(
                parsed.error.issues.map((issue) => [issue.path.join("."), issue.message]),
              ),
            );
            return;
          }
          setErrors({});
          void onSubmit(parsed.data);
        }}
      >
        <div className="pf-body">
          <section className="pf-pan pf-w">
            <div className="pf-ph">
              <span className="pf-ico" aria-hidden="true">
                <User />
              </span>
              Player
            </div>
            <div className="pf-fld">
              <label htmlFor="pname">
                Name <span className="pf-req">*</span>
              </label>
              <Input
                id="pname"
                className="pf-in"
                required
                autoComplete="off"
                placeholder="e.g. Viswanathan Anand"
                value={values.name}
                onChange={(e) => set("name", e.target.value)}
              />
            </div>
            <div className="pf-g2">
              <div className="pf-fld">
                <label htmlFor="prating">Rating</label>
                <Input
                  id="prating"
                  className="pf-in"
                  type="number"
                  min={0}
                  max={4000}
                  inputMode="numeric"
                  value={ratingText}
                  onChange={(e) => {
                    setRatingText(e.target.value);
                    set("rating", e.target.value === "" ? 0 : Number(e.target.value));
                  }}
                />
                <span className="pf-hint">0 means unrated.</span>
              </div>
              <div className="pf-fld pf-sel">
                <label>Type</label>
                <Select
                  value={values.player_type ?? "generic"}
                  onValueChange={(v) => set("player_type", v as PlayerInput["player_type"])}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="generic">Generic</SelectItem>
                    <SelectItem value="fide">FIDE</SelectItem>
                    <SelectItem value="cfc">CFC</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </section>

          <section className="pf-pan">
            <div className="pf-ph">
              <span className="pf-ico" aria-hidden="true">
                <Flag />
              </span>
              Federation &amp; ID
            </div>
            <div className="pf-fld">
              <label htmlFor="pfide">FIDE ID</label>
              <SmartIdentifierField
                provider="fide"
                preserveInvalidInput
                id="pfide"
                inputClassName="pf-in"
                value={values.fide_id ?? ""}
                invalid={Boolean(errors.fide_id)}
                onValueChange={(v) => set("fide_id", v)}
                onSelect={(r) => {
                  // Only fill empty fields; never overwrite what the
                  // organizer already entered.
                  if (!values.rating && r.ratings.standard) {
                    setRatingText(String(r.ratings.standard));
                  }
                  setValues((v) => ({
                    ...v,
                    name: v.name.trim() ? v.name : r.name,
                    federation: v.federation ? v.federation : r.federation,
                    rating: v.rating ? v.rating : (r.ratings.standard ?? v.rating),
                  }));
                }}
              />
              {errors.fide_id ? (
                <p role="alert" className="text-destructive type-caption-1">
                  {errors.fide_id}
                </p>
              ) : null}
            </div>
            {FEDERATION_IDS.filter((key) => key !== "fide_id").map((key) => (
              <div key={key} className="pf-fld">
                <label htmlFor={`p-${key}`}>{FEDERATION_ID_LABELS[key]}</label>
                <SmartIdentifierField
                  provider={key === "aicf_id" ? "aicf" : "ksca"}
                  preserveInvalidInput
                  id={`p-${key}`}
                  inputClassName="pf-in"
                  value={values[key] ?? ""}
                  invalid={Boolean(errors[key])}
                  onValueChange={(value) => set(key, value)}
                />
                {errors[key] ? (
                  <p role="alert" className="text-destructive type-caption-1">
                    {errors[key]}
                  </p>
                ) : null}
              </div>
            ))}
            <div className="pf-fld">
              <label htmlFor="pext">External ID</label>
              <Input
                id="pext"
                className="pf-in"
                autoComplete="off"
                value={values.external_id ?? ""}
                onChange={(e) => set("external_id", e.target.value || null)}
              />
            </div>
            <div className="pf-fld">
              <label htmlFor="pfed">Federation</label>
              <Input
                id="pfed"
                className="pf-in"
                autoComplete="off"
                placeholder="e.g. IND"
                maxLength={12}
                value={values.federation ?? ""}
                onChange={(e) => set("federation", e.target.value || null)}
              />
            </div>
          </section>

          <section className="pf-pan">
            <div className="pf-ph">
              <span className="pf-ico" aria-hidden="true">
                <IdCard />
              </span>
              Personal
            </div>
            <div className="pf-fld">
              <label htmlFor="pgender">Gender</label>
              <Input
                id="pgender"
                className="pf-in"
                autoComplete="off"
                list="pf-gender-options"
                value={values.gender ?? ""}
                onChange={(e) => set("gender", e.target.value || null)}
              />
              <datalist id="pf-gender-options">
                <option>Male</option>
                <option>Female</option>
                <option>Other</option>
              </datalist>
            </div>
            <div className="pf-fld">
              <label htmlFor="pdob">Date of birth</label>
              <Input
                id="pdob"
                className="pf-in"
                type="date"
                max={new Date().toISOString().slice(0, 10)}
                value={values.dob ?? ""}
                onChange={(e) => set("dob", e.target.value || null)}
              />
              {age != null ? <span className="pf-age">Age {age}</span> : null}
            </div>
          </section>

          <section className="pf-pan">
            <div className="pf-ph">
              <span className="pf-ico" aria-hidden="true">
                <Mail />
              </span>
              Contact
            </div>
            <div className="pf-fld pf-ig">
              <label htmlFor="pemail">Email</label>
              <Mail aria-hidden="true" />
              <Input
                id="pemail"
                className="pf-in"
                type="email"
                autoComplete="off"
                placeholder="name@example.com"
                value={values.email ?? ""}
                onChange={(e) => set("email", e.target.value || null)}
              />
            </div>
            <div className="pf-fld pf-ig">
              <label htmlFor="pphone">Phone</label>
              <Phone aria-hidden="true" />
              <Input
                id="pphone"
                className="pf-in"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                placeholder="+91 90000 00000"
                value={values.phone ?? ""}
                onChange={(e) => set("phone", e.target.value || null)}
              />
            </div>
          </section>

          <section className="pf-pan">
            <div className="pf-ph">
              <span className="pf-ico" aria-hidden="true">
                <Users />
              </span>
              Club
            </div>
            <div className="pf-fld pf-sel">
              <label>Club</label>
              <Select
                value={values.club_id ?? UNASSIGNED}
                onValueChange={(v) => set("club_id", v === UNASSIGNED ? null : v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Unassigned" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                  {clubs.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="flex min-w-0 items-center gap-2">
                        <ClubAvatar clubId={c.id} name={c.name} size={24} />
                        <span className="truncate">{c.name}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </section>
        </div>

        {alternativeActions && alternativeActions.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 type-footnote text-muted-foreground">
            <span>Or</span>
            {alternativeActions.map((action) => (
              <button
                key={action.label}
                type="button"
                className="cursor-pointer rounded font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                onClick={action.onSelect}
              >
                {action.label}
              </button>
            ))}
          </div>
        ) : null}

        <div className="pf-foot">
          <Button
            type="button"
            variant="outline"
            className={cn("pf-btn")}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="submit" className="pf-btn gap-2" disabled={submitting} data-save-shortcut>
            {submitting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {submitting ? (initial ? "Saving…" : "Creating…") : initial ? "Save" : "Create"}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}

function defaults(initial?: Player | null, defaultClubId?: string | null): PlayerInput {
  return {
    name: initial?.name ?? "",
    rating: initial?.rating ?? 0,
    player_type: initial?.player_type ?? "generic",
    external_id: initial?.external_id ?? null,
    fide_id: initial?.fide_id ?? null,
    aicf_id: initial?.aicf_id ?? null,
    ksca_id: initial?.ksca_id ?? null,
    gender: initial?.gender ?? null,
    dob: initial?.dob ?? null,
    phone: initial?.phone ?? null,
    email: initial?.email ?? null,
    federation: initial?.federation ?? null,
    club_id: initial?.club_id ?? defaultClubId ?? null,
  };
}

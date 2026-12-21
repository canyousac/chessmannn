import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normalizeUsername, usernameError, USERNAME_TAKEN_ERROR } from "@/lib/auth/username";
import { checkUsernameAvailable, claimUsername } from "@/services/auth/auth.functions";

const GENERIC_SAVE_ERROR = "Couldn't update username. Please try again.";

/**
 * Editable username row for the global Settings component.
 *
 * The write path is unchanged: `claimUsername` -> `set_my_username()`, so the
 * database stays authoritative and the browser never writes `profiles.username`
 * directly. Local validation reuses `usernameError()`/`normalizeUsername()`;
 * the on-blur availability probe is advisory only — `claimUsername` re-checks
 * server-side and the unique index settles concurrent claims.
 */
export function UsernameSetting({
  username,
  onUsernameChange,
}: {
  username: string | null;
  /** Called with the saved, normalized username so the profile can re-render. */
  onUsernameChange: (username: string) => void;
}) {
  const claim = useServerFn(claimUsername);
  const checkAvailable = useServerFn(checkUsernameAvailable);

  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(username ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const startEditing = () => {
    setValue(username ?? "");
    setError(null);
    setEditing(true);
  };

  const cancel = () => {
    // Purely local: restores the saved username, no backend request.
    setValue(username ?? "");
    setError(null);
    setEditing(false);
  };

  const normalized = normalizeUsername(value);
  const unchanged = username !== null && normalized === normalizeUsername(username);

  const checkOnBlur = async () => {
    if (normalized === "" || unchanged) return;
    const reason = usernameError(normalized);
    if (reason) {
      setError(reason);
      return;
    }
    try {
      const result = await checkAvailable({ data: { username: normalized } });
      setError(result.available ? null : (result.error ?? USERNAME_TAKEN_ERROR));
    } catch {
      // Advisory only — saving performs the authoritative check.
      setError(null);
    }
  };

  const save = async () => {
    if (saving) return;
    const reason = usernameError(normalized);
    if (reason) {
      setError(reason);
      return;
    }
    if (unchanged) {
      // No-op: nothing to write, so no username change is recorded.
      setError(null);
      setEditing(false);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await claim({ data: { username: normalized } });
      onUsernameChange(result.username);
      setEditing(false);
      toast.success("Username updated.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      setError(
        message === USERNAME_TAKEN_ERROR || /already taken/i.test(message)
          ? "That username is already taken."
          : (usernameError(normalized) ?? GENERIC_SAVE_ERROR),
      );
    } finally {
      setSaving(false);
    }
  };

  if (!editing) {
    return (
      <div className="flex items-center justify-between gap-4 border-t py-3 type-subheadline first:border-t-0">
        <span className="text-muted-foreground">Username</span>
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-right">{username ?? "Not set"}</span>
          <Button type="button" variant="outline" size="sm" onClick={startEditing}>
            Edit
          </Button>
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-2 border-t py-3 type-subheadline first:border-t-0">
      <label className="text-muted-foreground" htmlFor="settings-username">
        Username
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id="settings-username"
          ref={inputRef}
          value={value}
          disabled={saving}
          autoComplete="username"
          maxLength={30}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "settings-username-error" : undefined}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          onBlur={() => void checkOnBlur()}
          className="h-9 w-full sm:w-64"
        />
        <div className="flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={cancel} disabled={saving}>
            Cancel
          </Button>
          <Button
            data-save-shortcut
            type="button"
            size="sm"
            onClick={() => void save()}
            disabled={saving || normalized === "" || unchanged}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
      {error && (
        <p id="settings-username-error" className="type-caption-1 text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

import { useState } from "react";
import { toastError } from "@/lib/errors/toast";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { completeOrbiterPasswordChange } from "@/services/academy/academy.functions";
import {
  MIN_PASSWORD_LENGTH,
  validatePasswordChange,
} from "@/services/academy/orbiter-credentials";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";

export interface ForcePasswordChangeProps {
  /** The academy whose membership requires the change. */
  academyId: string;
  academyName: string | null;
  onCompleted: () => void;
}

/**
 * First-login screen for an Arbiter whose account was created by an admin with a
 * temporary password. It replaces the workspace until the password is changed,
 * then clears the membership flag for that academy only.
 */
export function ForcePasswordChange({
  academyId,
  academyName,
  onCompleted,
}: ForcePasswordChangeProps) {
  const complete = useServerFn(completeOrbiterPasswordChange);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);

  const validation = validatePasswordChange(password, confirmation);
  const touched = password.length > 0 || confirmation.length > 0;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!validation.ok) return;
    setSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw new Error(error.message);
      await complete({ data: { academyId } });
      toast.success("Password updated.");
      onCompleted();
    } catch (err) {
      toastError(err, "Could not update the password");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 type-callout">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            Set your password
          </CardTitle>
          <CardDescription>
            {academyName
              ? `${academyName} created this account with a temporary password.`
              : "This account was created with a temporary password."}{" "}
            Choose your own password to continue.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={submit}>
            <div className="space-y-1.5">
              <Label htmlFor="new-password">New password</Label>
              <PasswordInput
                id="new-password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-password">Confirm password</Label>
              <PasswordInput
                id="confirm-password"
                autoComplete="new-password"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                required
              />
            </div>
            {touched && !validation.ok ? (
              <ul className="space-y-1 type-subheadline text-destructive">
                {validation.errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            ) : null}
            <Button
              type="submit"
              className="w-full"
              disabled={!validation.ok || saving}
              data-save-shortcut
            >
              {saving ? "Saving…" : "Save password and continue"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { RecoveryLayout } from "@/components/auth/RecoveryLayout";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import {
  MIN_PASSWORD_LENGTH,
  validatePasswordChange,
} from "@/services/academy/orbiter-credentials";
import { cleanRecoveryUrl, hasRecoveryClaims } from "@/lib/auth/password-recovery";
import { clearRecoveryEvidence, readRecoveryEvidence } from "@/lib/auth/recovery-session";
import { completeRecoveryPasswordSetup } from "@/services/academy/academy.functions";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Reset password — ChessManager" },
      { name: "description", content: "Choose a new password for your ChessManager account." },
      { property: "og:title", content: "Reset password — ChessManager" },
      {
        property: "og:description",
        content: "Choose a new password for your ChessManager account.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: ResetPasswordPage,
});

async function verifyRecovery() {
  const evidence = readRecoveryEvidence();
  if (!evidence) return false;
  const { data: user, error: userError } = await supabase.auth.getUser();
  if (userError || !user.user) return false;
  const { data, error } = await supabase.auth.getClaims();
  return !error && Boolean(data && hasRecoveryClaims(data.claims, user.user.id, evidence));
}

function ResetPasswordPage() {
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "success">("checking");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [issue, setIssue] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const validation = validatePasswordChange(password, confirmation);

  useEffect(() => {
    let active = true;
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.slice(1));
    const callbackError = ["error", "error_code", "error_description"].some(
      (key) => url.searchParams.has(key) || hash.has(key),
    );
    void (async () => {
      try {
        // Await SDK automatic callback processing; never re-install fragment tokens.
        const initialized = await supabase.auth.initialize();
        if (callbackError || initialized.error) throw new Error("Invalid recovery callback");
        // Automatic PKCE processing also schedules recovery notification; let it finish
        // before considering an explicit exchange, avoiding consuming the code twice.
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        const code = url.searchParams.get("code");
        if (code && !readRecoveryEvidence()) {
          // Supports PKCE only when the existing SDK has its matching recovery verifier.
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        }
        // The implicit SDK emits PASSWORD_RECOVERY in the next task after initialization.
        await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        const valid = await verifyRecovery();
        if (!valid) clearRecoveryEvidence();
        if (active) setState(valid ? "ready" : "invalid");
      } catch {
        clearRecoveryEvidence();
        if (active) setState("invalid");
      } finally {
        window.history.replaceState(
          window.history.state,
          "",
          cleanRecoveryUrl(window.location.href),
        );
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting.current || state !== "ready") return;
    setIssue(null);
    if (!validation.ok) {
      setIssue(validation.errors.join(" "));
      return;
    }
    submitting.current = true;
    setSaving(true);
    try {
      if (!(await verifyRecovery())) {
        clearRecoveryEvidence();
        setState("invalid");
        return;
      }
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        if (error.status === 401 || error.status === 403 || error.code === "session_not_found") {
          clearRecoveryEvidence();
          setState("invalid");
        } else if (error.code === "weak_password") {
          setIssue("Choose a stronger password. Your account’s password policy must be satisfied.");
        } else if (error.code === "same_password") {
          setIssue("Choose a password different from your current password.");
        } else if (error.status === 429) {
          setIssue("Too many attempts. Please wait before trying again.");
        } else {
          setIssue("Could not update your password. Please try again.");
        }
        return;
      }
      // The user now owns a password nobody else knows: clear any temporary-password
      // requirement while the recovery session is still active. Best-effort only.
      try {
        await completeRecoveryPasswordSetup();
      } catch {
        // The first-login screen remains as the existing fallback.
      }
      clearRecoveryEvidence();
      setPassword("");
      setConfirmation("");
      setState("success");
      // End the temporary local recovery session; other-device policy remains Auth-owned.
      const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
      if (signOutError)
        setIssue(
          "Password updated, but sign-out could not finish. Please sign out before signing in again.",
        );
    } catch {
      setIssue("Could not update your password. Please try again.");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  return (
    <RecoveryLayout title={state === "success" ? "Password updated" : "Reset password"}>
      {state === "checking" && (
        <p role="status" className="text-sm text-muted-foreground">
          Checking your reset link…
        </p>
      )}
      {state === "invalid" && (
        <div className="space-y-5">
          <p role="alert" className="text-sm text-muted-foreground">
            This reset link is invalid, expired or already used. Request a new link to continue.
          </p>
          <Button asChild className="h-11 w-full">
            <Link to="/forgot-password">Request a new reset link</Link>
          </Button>
        </div>
      )}
      {state === "success" && (
        <p role="status" className="text-sm text-foreground">
          Your password has been updated. Sign in with your new password.
        </p>
      )}
      {state === "ready" && (
        <form onSubmit={submit} noValidate className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="new-password">New password</Label>
            <PasswordInput
              id="new-password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              className="h-11"
              value={password}
              disabled={saving}
              aria-describedby="password-requirements"
              onChange={(event) => {
                setPassword(event.target.value);
                setIssue(null);
              }}
            />
            <p id="password-requirements" className="text-xs text-muted-foreground">
              Use at least {MIN_PASSWORD_LENGTH} characters.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm-password">Confirm password</Label>
            <PasswordInput
              id="confirm-password"
              autoComplete="new-password"
              required
              className="h-11"
              value={confirmation}
              disabled={saving}
              onChange={(event) => {
                setConfirmation(event.target.value);
                setIssue(null);
              }}
            />
          </div>
          <Button type="submit" disabled={saving} className="h-11 w-full">
            {saving ? "Updating…" : "Update password"}
          </Button>
        </form>
      )}
      {issue && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {issue}
        </p>
      )}
    </RecoveryLayout>
  );
}

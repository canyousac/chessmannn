import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { RecoveryLayout } from "@/components/auth/RecoveryLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  recoveryEmailError,
  RESET_CONFIRMATION,
  RESET_PASSWORD_URL,
  RESEND_DELAY_SECONDS,
} from "@/lib/auth/password-recovery";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [
      { title: "Forgot password — ChessManager" },
      { name: "description", content: "Request a secure ChessManager password reset link." },
      { property: "og:title", content: "Forgot password — ChessManager" },
      { property: "og:description", content: "Request a secure ChessManager password reset link." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [issue, setIssue] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const submitting = useRef(false);
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting.current || cooldown > 0) return;
    const invalid = recoveryEmailError(email);
    setIssue(invalid);
    if (invalid) return;
    submitting.current = true;
    setLoading(true);
    try {
      // Do not expose account-specific errors or log email addresses.
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: RESET_PASSWORD_URL,
      });
      if (
        error &&
        (error.status === 429 ||
          error.code === "over_email_send_rate_limit" ||
          error.code === "over_request_rate_limit")
      ) {
        setIssue("Too many requests. Please wait before trying again.");
      } else if (
        error &&
        (error.status === 0 || error.status === undefined || error.status >= 500)
      ) {
        setIssue("Could not request a reset link. Please try again later.");
      } else {
        setSent(true);
      }
    } catch {
      setIssue("Could not request a reset link. Please try again later.");
    } finally {
      setCooldown(RESEND_DELAY_SECONDS);
      setLoading(false);
      submitting.current = false;
    }
  };

  return (
    <RecoveryLayout title="Forgot password?">
      <p className="mb-6 text-sm text-muted-foreground">
        Enter the email address for your ChessManager account.
      </p>
      {sent && (
        <p role="status" className="mb-6 text-sm text-foreground">
          {RESET_CONFIRMATION}
        </p>
      )}
      <form onSubmit={submit} noValidate className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="recovery-email">Email address</Label>
          <Input
            id="recovery-email"
            type="email"
            autoComplete="email"
            required
            className="h-11"
            value={email}
            disabled={loading}
            aria-invalid={Boolean(issue)}
            aria-describedby={issue ? "recovery-error" : undefined}
            onChange={(event) => {
              setEmail(event.target.value);
              setIssue(null);
              setSent(false);
            }}
          />
        </div>
        {issue && (
          <p id="recovery-error" role="alert" className="text-sm text-destructive">
            {issue}
          </p>
        )}
        <Button type="submit" disabled={loading || cooldown > 0} className="h-11 w-full">
          {loading
            ? "Sending…"
            : cooldown > 0
              ? `Try again in ${cooldown}s`
              : sent
                ? "Resend reset link"
                : "Send reset link"}
        </Button>
      </form>
    </RecoveryLayout>
  );
}

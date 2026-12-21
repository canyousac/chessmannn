import { useState } from "react";
import { AlertTriangle, Check, Copy, KeyRound, Mail } from "lucide-react";
import type { OrbiterEmailDelivery } from "@/services/academy/orbiter-email";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type { CredentialResult as OrbiterCredentials } from "@/services/academy/orbiter-credentials";
import type { CredentialResult as OrbiterCredentials } from "@/services/academy/orbiter-credentials";

/**
 * One-time hand-over screen. The temporary password is never stored by the app,
 * so this dialog is the only place it is ever shown.
 */
export function OrbiterCredentialsPanel({
  credentials,
  onClose,
  variant = "created",
  emailDelivery = null,
  onRetryEmail,
  retrying = false,
}: {
  /** Outcome of the automatic email; omitted for the password-reset hand-over. */
  emailDelivery?: OrbiterEmailDelivery | null;
  onRetryEmail?: () => void;
  retrying?: boolean;
  credentials: OrbiterCredentials | null;
  onClose: () => void;
  /** "reset" is the admin-generated temporary password hand-over. */
  variant?: "created" | "reset";
}) {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
    } catch {
      setCopied(null);
    }
  };

  return (
    <Dialog
      open={credentials !== null}
      onOpenChange={(open) => {
        if (!open) {
          setCopied(null);
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            {variant === "reset"
              ? "Temporary password generated"
              : credentials?.accountExisted
                ? "Access assigned"
                : "Arbiter account created"}
          </DialogTitle>
          <DialogDescription>
            {variant === "reset"
              ? "This password is shown once. Give it to the Arbiter securely. They must change it when they log in."
              : credentials?.accountExisted
                ? "Access has been granted to this existing account."
                : "Hand these credentials to the Arbiter. The temporary password is shown once and cannot be recovered — the Arbiter must change it at first login."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {(credentials?.accountExisted
            ? [{ label: "Email", value: credentials.email }]
            : [
                { label: "Email", value: credentials?.email ?? "" },
                { label: "Temporary password", value: credentials?.temporaryPassword ?? "" },
              ]
          ).map((field) => (
            <div key={field.label} className="space-y-1.5">
              <p className="type-caption-1 font-medium text-muted-foreground">{field.label}</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-md border border-border bg-muted/40 px-3 py-2 font-mono type-subheadline">
                  {field.value}
                </code>
                <Button
                  size="icon"
                  variant="outline"
                  aria-label={`Copy ${field.label.toLowerCase()}`}
                  onClick={() => void copy(field.label, field.value)}
                >
                  {copied === field.label ? (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                </Button>
              </div>
            </div>
          ))}
          {credentials?.accountExisted ? (
            <p className="type-subheadline text-muted-foreground">
              This person already has a ChessManager account. Their existing password was not
              changed.
            </p>
          ) : null}
          {variant === "created" && emailDelivery ? (
            emailDelivery.status === "accepted" ? (
              <p
                role="status"
                className="flex items-start gap-2 type-subheadline text-muted-foreground"
              >
                <Mail className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {emailDelivery.kind === "credentials"
                  ? `The credentials email was accepted by the email provider for ${credentials?.email ?? "this address"}.`
                  : `An access notification (no password) was accepted by the email provider for ${credentials?.email ?? "this address"}.`}
              </p>
            ) : (
              <div
                role="alert"
                className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3"
              >
                <p className="flex items-start gap-2 type-subheadline text-destructive">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  {credentials?.accountExisted
                    ? "Access was assigned, but the notification email was not sent."
                    : "The account was created, but the credentials email was not sent."}
                </p>
                {emailDelivery.error ? (
                  <p className="type-caption-1 text-muted-foreground">{emailDelivery.error}</p>
                ) : null}
                {onRetryEmail ? (
                  <Button size="sm" variant="outline" disabled={retrying} onClick={onRetryEmail}>
                    {retrying ? "Retrying…" : "Retry email"}
                  </Button>
                ) : null}
              </div>
            )
          ) : null}
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

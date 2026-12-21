// Phase 3.2 — payment proof uploader for the public payment experience.
//
// Client-side validation mirrors the engine (`validatePaymentProofFile`), adds a
// decode check so corrupt images are caught before upload, and lets the payer
// preview and replace the screenshot before submitting. The same engine rules
// run again server-side — the browser is never trusted.

import { useRef, useState } from "react";
import { AlertCircle, Check, Loader2, ShieldCheck, UploadIcon, XIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatBytes, useFileUpload } from "@/hooks/use-file-upload";
import { cn } from "@/lib/utils";
import { PROOF_ACCEPTED_TYPES, PROOF_MAX_BYTES, validatePaymentProofFile } from "@/lib/payment";

export interface PaymentProofUploaderProps {
  busy: boolean;
  /** Extra issues raised by the caller (upload failure, rate limit, server error). */
  externalIssues?: readonly string[];
  /** Organizer opt-in: shows the "I'll pay later" escape hatch. Off by default. */
  allowPayLater?: boolean;
  onSubmit: (input: { file: File; utr: string | null; notes: string | null }) => void;
  onSkip: () => void;
}

/** Resolves false when the bytes cannot be decoded as an image. */
async function isDecodableImage(file: File): Promise<boolean> {
  if (typeof window === "undefined") return true;
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<boolean>((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image.naturalWidth > 0 && image.naturalHeight > 0);
      image.onerror = () => resolve(false);
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function PaymentProofUploader({
  busy,
  externalIssues,
  allowPayLater = false,
  onSubmit,
  onSkip,
}: PaymentProofUploaderProps) {
  const [file, setFile] = useState<File | null>(null);
  const [utr, setUtr] = useState("");
  const [notes, setNotes] = useState("");
  const [issues, setIssues] = useState<readonly string[]>([]);
  const [checking, setChecking] = useState(false);
  const acceptRef = useRef<(picked: File) => Promise<void>>(async () => {});

  // ReUI single-file upload: `multiple: false` means a newly picked file always
  // replaces the previous one — there is never a queue.
  const [{ files, isDragging }, upload] = useFileUpload({
    multiple: false,
    maxSize: PROOF_MAX_BYTES,
    accept: PROOF_ACCEPTED_TYPES.join(","),
    onFilesAdded: (added) => {
      const picked = added[0]?.file;
      if (picked instanceof File) void acceptRef.current(picked);
    },
    onError: (errs) => setIssues(errs),
  });

  const selected = files[0] ?? null;
  const preview = selected?.preview ?? null;

  async function accept(picked: File) {
    const validation = validatePaymentProofFile({ type: picked.type, size: picked.size });
    if (!validation.ok) {
      setFile(null);
      upload.clearFiles();
      setIssues(validation.issues);
      return;
    }

    setChecking(true);
    const decodable = await isDecodableImage(picked);
    setChecking(false);
    if (!decodable) {
      setFile(null);
      upload.clearFiles();
      setIssues(["That file could not be read as an image. Please upload a valid screenshot."]);
      return;
    }

    setIssues([]);
    setFile(picked);
  }
  acceptRef.current = accept;

  function clear() {
    setFile(null);
    upload.clearFiles();
    setIssues([]);
  }

  function submit() {
    if (!file) {
      setIssues(["Attach your payment screenshot"]);
      return;
    }
    onSubmit({
      file,
      utr: utr.trim() === "" ? null : utr.trim(),
      notes: notes.trim() === "" ? null : notes.trim(),
    });
  }

  const shown = [...issues, ...(externalIssues ?? [])];
  const disabled = busy || checking;

  return (
    <Card className="rounded-2xl">
      <CardHeader className="gap-1 pb-3">
        <CardTitle className="type-callout font-semibold">Upload payment proof</CardTitle>
        <CardDescription className="type-caption-1">
          Upload a screenshot of your completed payment.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        {shown.length > 0 ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" className="size-4" />
            <AlertTitle>Check your upload</AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-4">
                {shown.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : null}

        <input
          {...upload.getInputProps({
            className: "sr-only",
            "aria-label": "Payment screenshot",
            disabled,
          } as React.InputHTMLAttributes<HTMLInputElement>)}
        />

        {selected && file ? (
          <div className="border-border bg-card flex items-center gap-3 rounded-xl border p-3">
            {preview ? (
              <img
                src={preview}
                alt="Preview of the payment screenshot you selected"
                className="border-border size-14 shrink-0 rounded-lg border object-cover"
              />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="truncate type-subheadline font-medium">{file.name}</p>
              <p className="text-muted-foreground type-caption-1">{formatBytes(file.size)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => upload.openFileDialog()}
                  disabled={disabled}
                >
                  Replace
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clear}
                  disabled={disabled}
                  aria-label="Remove payment screenshot"
                >
                  <XIcon aria-hidden="true" className="size-4" />
                  Remove
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div
            role="button"
            tabIndex={0}
            aria-label="Upload payment screenshot"
            onClick={() => !disabled && upload.openFileDialog()}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                if (!disabled) upload.openFileDialog();
              }
            }}
            onDragEnter={upload.handleDragEnter}
            onDragLeave={upload.handleDragLeave}
            onDragOver={upload.handleDragOver}
            onDrop={upload.handleDrop}
            className={cn(
              "focus-visible:ring-ring flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-5 text-center transition-colors focus-visible:ring-2 focus-visible:outline-none",
              isDragging
                ? "border-primary bg-primary/5"
                : "border-muted-foreground/25 hover:border-muted-foreground/50 bg-muted/20 hover:bg-muted/40",
            )}
          >
            <div
              className={cn(
                "flex size-10 items-center justify-center rounded-full",
                isDragging ? "bg-primary/10" : "bg-muted",
              )}
            >
              {checking ? (
                <Loader2 aria-hidden="true" className="text-muted-foreground size-5 animate-spin" />
              ) : (
                <UploadIcon
                  aria-hidden="true"
                  className={cn("size-5", isDragging ? "text-primary" : "text-muted-foreground")}
                />
              )}
            </div>
            <div className="space-y-1">
              <p className="type-subheadline font-medium">Drag and drop, or click to browse</p>
              <p className="text-muted-foreground type-caption-1">PNG, JPG, WEBP · Max 5MB</p>
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="payment-utr" className="type-caption-1">
              Transaction ID (optional)
            </Label>
            <Input
              id="payment-utr"
              value={utr}
              onChange={(event) => setUtr(event.target.value)}
              placeholder="123456789012"
              inputMode="text"
              autoComplete="off"
              className="min-h-10"
              disabled={disabled}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="payment-notes" className="type-caption-1">
              Notes (optional)
            </Label>
            <Textarea
              id="payment-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={2}
              maxLength={1000}
              placeholder="Anything the organizer should know"
              className="min-h-10 resize-none"
              disabled={disabled}
            />
          </div>
        </div>

        <div className="space-y-3">
          <Button
            type="button"
            className="min-h-11 w-full font-semibold"
            onClick={submit}
            disabled={disabled}
          >
            {busy ? (
              <>
                <Loader2 aria-hidden="true" className="mr-2 size-4 animate-spin" />
                Submitting payment…
              </>
            ) : (
              "Submit payment proof"
            )}
          </Button>
          {allowPayLater ? (
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full"
              onClick={onSkip}
              disabled={disabled}
            >
              I&apos;ll Pay Later
            </Button>
          ) : null}
        </div>

        <section aria-label="What happens next" className="space-y-2 type-caption-1">
          <h3 className="type-subheadline font-medium">What happens next?</h3>
          <ul className="text-muted-foreground space-y-1.5">
            {[
              "Organizer reviews your payment",
              "You'll get a registration number once confirmed",
              "Pairings unlock before Round 1",
            ].map((line) => (
              <li key={line} className="flex items-start gap-2">
                <Check aria-hidden="true" className="text-primary mt-0.5 size-3.5 shrink-0" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </section>

        <p className="text-muted-foreground flex items-start gap-2 type-caption-2">
          <ShieldCheck aria-hidden="true" className="text-primary mt-0.5 size-3.5 shrink-0" />
          Your payment screenshot is stored securely. Only tournament organizers can view it.
        </p>
      </CardContent>
    </Card>
  );
}

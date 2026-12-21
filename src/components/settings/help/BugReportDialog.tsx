import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toastError } from "@/lib/errors/toast";
import { BUG_SCREENSHOT_BUCKET, submitBugReport } from "@/services/support/bugReports.functions";

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPTED = ["image/png", "image/jpeg", "image/webp"];

type Errors = Partial<Record<"whatHappened" | "expected" | "feature" | "screenshot", string>>;

export function BugReportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const submit = useServerFn(submitBugReport);
  const [whatHappened, setWhatHappened] = useState("");
  const [expected, setExpected] = useState("");
  const [feature, setFeature] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setWhatHappened("");
    setExpected("");
    setFeature("");
    setFile(null);
    setErrors({});
  };

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null;
    if (f && !ACCEPTED.includes(f.type)) {
      setErrors((x) => ({ ...x, screenshot: "Use a PNG, JPG or WebP image." }));
      e.target.value = "";
      return;
    }
    if (f && f.size > MAX_BYTES) {
      setErrors((x) => ({ ...x, screenshot: "Screenshot must be 5 MB or smaller." }));
      e.target.value = "";
      return;
    }
    setErrors((x) => ({ ...x, screenshot: undefined }));
    setFile(f);
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Errors = {};
    if (!whatHappened.trim()) next.whatHappened = "Describe what happened.";
    if (!expected.trim()) next.expected = "Describe what you expected.";
    if (!feature.trim()) next.feature = "Name the page or feature.";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      const first = Object.keys(next)[0];
      document.getElementById(`bug-${first}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      let screenshotPath: string | null = null;
      if (file) {
        const { data: auth } = await supabase.auth.getUser();
        const uid = auth.user?.id;
        if (!uid) throw new Error("Please sign in again.");
        const ext =
          file.type === "image/jpeg" ? "jpg" : file.type === "image/webp" ? "webp" : "png";
        const path = `${uid}/${Date.now()}.${ext}`;
        const { error } = await supabase.storage
          .from(BUG_SCREENSHOT_BUCKET)
          .upload(path, file, { contentType: file.type });
        if (error) throw new Error("Could not upload the screenshot.");
        screenshotPath = path;
      }
      await submit({
        data: {
          whatHappened: whatHappened.trim(),
          expected: expected.trim(),
          feature: feature.trim(),
          pageUrl: typeof window !== "undefined" ? window.location.href.slice(0, 1000) : null,
          userAgent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 500) : null,
          screenshotPath,
        },
      });
      toast.success("Bug report sent. Thank you!");
      reset();
      onOpenChange(false);
    } catch (err) {
      toastError(err, "Could not send your report");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(o) => {
        if (!busy) onOpenChange(o);
      }}
      title="Report a bug"
      description="Tell us what went wrong. Your account and organization are attached automatically."
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="bug-report-form" disabled={busy}>
            {busy ? "Sending…" : "Submit"}
          </Button>
        </div>
      }
    >
      <form id="bug-report-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field id="bug-whatHappened" label="What happened?" error={errors.whatHappened}>
          <Textarea
            id="bug-whatHappened"
            value={whatHappened}
            onChange={(e) => setWhatHappened(e.target.value)}
            maxLength={4000}
            rows={4}
            aria-invalid={!!errors.whatHappened}
            placeholder="e.g. Generating round 3 showed an error"
          />
        </Field>
        <Field id="bug-expected" label="What did you expect?" error={errors.expected}>
          <Textarea
            id="bug-expected"
            value={expected}
            onChange={(e) => setExpected(e.target.value)}
            maxLength={4000}
            rows={3}
            aria-invalid={!!errors.expected}
            placeholder="e.g. Pairings for round 3 to appear"
          />
        </Field>
        <Field id="bug-feature" label="Page / feature" error={errors.feature}>
          <Input
            id="bug-feature"
            value={feature}
            onChange={(e) => setFeature(e.target.value)}
            maxLength={200}
            aria-invalid={!!errors.feature}
            placeholder="e.g. Tournament → Rounds"
          />
        </Field>
        <Field
          id="bug-screenshot"
          label="Screenshot (optional)"
          error={errors.screenshot}
          helper="PNG, JPG or WebP, up to 5 MB."
        >
          <input
            ref={fileRef}
            id="bug-screenshot"
            type="file"
            accept={ACCEPTED.join(",")}
            onChange={pick}
            className="block w-full type-subheadline text-muted-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-foreground"
          />
        </Field>
      </form>
    </ResponsiveDialog>
  );
}

function Field({
  id,
  label,
  error,
  helper,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  helper?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p role="alert" className="type-footnote text-destructive">
          {error}
        </p>
      ) : helper ? (
        <p className="type-footnote text-muted-foreground">{helper}</p>
      ) : null}
    </div>
  );
}

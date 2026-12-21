import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { organizationNameError } from "@/services/organization/organization-identity";

const EXAMPLES = [
  "Springfield Chess Academy",
  "Kings Chess Club",
  "Hyderabad Chess Academy",
  "Ananya Chess School",
];

export function OrganizationOnboardingDialog({
  open,
  onSave,
  onSkip,
}: {
  open: boolean;
  onSave: (name: string) => Promise<void>;
  onSkip: () => void;
}) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = organizationNameError(name);
    if (validation) {
      setError(validation);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave(name);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !saving && onSkip()}>
      <DialogContent className="sm:max-w-md" onPointerDownOutside={(e) => e.preventDefault()}>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>What should players know your academy or club as?</DialogTitle>
            <DialogDescription>
              This name becomes your workspace brand across ChessManager. It's optional — you can
              set it anytime in Settings.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-4">
            <Label htmlFor="organization-name">Organization name</Label>
            <Input
              id="organization-name"
              value={name}
              autoFocus
              placeholder="Kings Chess Academy"
              onChange={(e) => setName(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby="organization-name-help"
            />
            <p id="organization-name-help" className="type-caption-1 text-muted-foreground">
              {error ?? `For example: ${EXAMPLES.join(", ")}.`}
            </p>
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button type="button" variant="ghost" onClick={onSkip} disabled={saving}>
              Skip for now
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Creating…" : "Create Organization"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

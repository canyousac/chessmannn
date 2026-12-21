import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { orbiterDetailsSchema } from "@/services/academy/orbiter-details";

export function OrbiterDetailsDialog({
  subject,
  saving,
  onClose,
  onSubmit,
}: {
  subject: { userId: string; name: string | null; email: string | null } | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (input: { userId: string; email: string; displayName: string | null }) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    setName(subject?.name ?? "");
    setEmail(subject?.email ?? "");
    setError("");
  }, [subject]);
  return (
    <Dialog
      open={subject !== null}
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Arbiter details</DialogTitle>
          <DialogDescription>
            Contact email only. The verified sign-in account, assignments, permissions and expiry
            remain unchanged.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!subject || saving) return;
            const result = orbiterDetailsSchema.safeParse({
              userId: subject.userId,
              email,
              displayName: name.trim() || null,
            });
            if (!result.success) {
              setError("Enter a valid email address and a name of at most 120 characters.");
              return;
            }
            setError("");
            onSubmit(result.data);
          }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="arbiter-contact-name">Name</Label>
            <Input
              id="arbiter-contact-name"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
              disabled={saving}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="arbiter-contact-email">Contact email</Label>
            <Input
              id="arbiter-contact-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={saving}
            />
          </div>
          {error ? (
            <p role="alert" className="text-destructive type-subheadline">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save details"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

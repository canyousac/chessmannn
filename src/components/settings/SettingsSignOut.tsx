import { useState } from "react";
import { LogOut } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Sign-out control for the reusable Settings shell. Clicking never signs out
 * directly: it opens a confirmation dialog. The actual sign-out (and its
 * redirect) stays entirely in the caller-provided handler.
 */
export function SettingsSignOut({
  onSignOut,
  variant = "sidebar",
}: {
  onSignOut: () => void | Promise<void>;
  variant?: "sidebar" | "inline";
}) {
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const confirm = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await onSignOut();
      setOpen(false);
    } catch {
      toast.error("Could not sign you out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "flex items-center gap-3 rounded-xl px-4 py-2.5 text-left type-subheadline text-destructive transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-destructive",
          variant === "sidebar" && "w-full px-3",
          variant === "inline" && "border border-border hover:border-destructive/30",
        )}
      >
        {variant === "sidebar" && <LogOut className="h-4 w-4" />}
        Log out
      </button>

      <AlertDialog open={open} onOpenChange={(next) => !signingOut && setOpen(next)}>
        <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-sm rounded-2xl sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Sign out?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to sign out of ChessManager?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel disabled={signingOut} className="min-h-11">
              Cancel
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={signingOut}
              className="min-h-11"
              onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                e.preventDefault();
                void confirm();
              }}
            >
              {signingOut ? "Signing out..." : "Sign out"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

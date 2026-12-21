// Automatically offer the live feedback form when the invitation RPC confirms
// completion and availability. Closing stays local to this page visit; once
// this browser has submitted the form it is never offered again.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { Button } from "@/components/ui/button";
import { PublicFeedbackForm } from "./PublicFeedbackForm";
import {
  getPublicFeedbackForm,
  getPublicFeedbackInvitation,
} from "@/services/feedback/publicFeedback.functions";
import { useFeedbackSubmitted } from "@/lib/feedback/submitted";

interface PublicFeedbackPromptProps {
  kind: "event" | "tournament";
  slug: string;
}

export function PublicFeedbackPrompt({ kind, slug }: PublicFeedbackPromptProps) {
  const [dismissedToken, setDismissedToken] = useState<string | null>(null);
  // Set when the submission happens in this dialog, so its thank-you stays visible.
  const [submittedHere, setSubmittedHere] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: ["feedback-invitation", kind, slug],
    queryFn: () => getPublicFeedbackInvitation({ data: { kind, slug } }),
    staleTime: 60_000,
    refetchInterval: 30_000,
  });

  const token = data?.available ? data.token : undefined;
  const alreadySubmitted = useFeedbackSubmitted(token);
  const hidden = alreadySubmitted && submittedHere !== token;
  const { data: form } = useQuery({
    queryKey: ["public-feedback-form", token],
    queryFn: () => (token ? getPublicFeedbackForm({ data: { token } }) : null),
    enabled: Boolean(token && token !== dismissedToken && !hidden),
    staleTime: 60_000,
  });

  if (!token || !form || hidden) return null;
  const close = () => setDismissedToken(token);

  return (
    <ResponsiveDialog
      open={dismissedToken !== token}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title="Share your feedback"
      showCloseButton={false}
      className="max-h-[90dvh] max-w-2xl overflow-y-auto"
      footer={
        <Button type="button" variant="outline" onClick={close}>
          Close
        </Button>
      }
    >
      <PublicFeedbackForm key={token} form={form} onSubmitted={() => setSubmittedHere(token)} />
    </ResponsiveDialog>
  );
}

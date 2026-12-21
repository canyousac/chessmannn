// Page body shared by every public feedback URL (token link and the
// event/tournament-named links), so they render and behave identically.

import { PublicFeedbackForm } from "./PublicFeedbackForm";
import { CenterEmptyState } from "@/components/registration/center/CenterSection";
import type { PublicFeedbackForm as PublicFeedbackFormData } from "@/services/feedback/publicFeedback.functions";

export function PublicFeedbackPage({ form }: { form: PublicFeedbackFormData | null }) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10">
      {form ? (
        <PublicFeedbackForm form={form} />
      ) : (
        <CenterEmptyState
          title="This feedback form is not available"
          description="It may be closed, still a draft, or the event has not finished yet."
        />
      )}
    </main>
  );
}

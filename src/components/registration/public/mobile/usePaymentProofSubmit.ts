// Shared payment-proof upload for the desktop and mobile payment steps.
//
// Extracted verbatim from `PaymentStep` so both presentations run exactly the
// same logic: the shared client-side rate limiter, the private `payment-proofs`
// upload under this registration's own prefix, then the anonymous payment
// server function through `onSubmit`.

import { useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import { evaluateProofRateLimit, formatRetryAfter, proofObjectPath } from "@/lib/payment";
import type { PublicPaymentContext } from "@/services/payment/payment.types";

export interface PaymentProofSubmitInput {
  file: File;
  utr: string | null;
  notes: string | null;
}

export function usePaymentProofSubmit(
  context: PublicPaymentContext,
  onSubmit: (input: { screenshotPath: string; utr: string | null; notes: string | null }) => void,
) {
  const [issues, setIssues] = useState<readonly string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [attempts, setAttempts] = useState<readonly number[]>([]);

  async function submitProof(input: PaymentProofSubmitInput) {
    // Client-side half of the shared limiter; the server enforces the same rule.
    const limit = evaluateProofRateLimit(attempts, Date.now());
    setAttempts(limit.attempts);
    if (!limit.allowed) {
      setIssues([
        `Too many payment submissions. Please wait ${formatRetryAfter(limit.retryAfterMs)} and try again.`,
      ]);
      return;
    }

    setUploading(true);
    setIssues([]);
    try {
      const [organizationId, registrationToken] = context.uploadPrefix.split("/");
      const path = proofObjectPath({
        organizationId: organizationId!,
        registrationToken: registrationToken!,
        contentType: input.file.type,
      });
      // No upsert: the path already carries a timestamp, so every submission
      // writes a new object.
      const { error: uploadError } = await supabase.storage
        .from(context.proofBucket)
        .upload(path, input.file, { contentType: input.file.type, upsert: false });
      if (uploadError) throw new Error(uploadError.message);
      onSubmit({ screenshotPath: path, utr: input.utr, notes: input.notes });
    } catch (err) {
      setIssues([err instanceof Error ? err.message : "Could not upload the screenshot"]);
    } finally {
      setUploading(false);
    }
  }

  return { issues, setIssues, uploading, submitProof };
}

// Mobile payment screen (screen 3 of the approved mobile reference).
//
// Real payment behaviour only: the amount, UPI details, QR image, instructions
// and proof requirement all come from the server-resolved
// `PublicPaymentContext`, the screenshot goes into the private `payment-proofs`
// bucket through the shared `usePaymentProofSubmit` hook, and the recorded path
// is submitted through the existing anonymous payment server function.

import { useRef, useState } from "react";
import { CheckCircle2, Copy, Lock, Upload } from "lucide-react";

import { MobileNotice, MobilePrimaryButton, MobileScreen, MobileTopBar } from "./MobileScreen";
import { usePaymentProofSubmit } from "./usePaymentProofSubmit";
import { supabase } from "@/integrations/supabase/client";
import { PaymentQrImage } from "@/components/payment/PaymentQrImage";
import {
  PROOF_ACCEPTED_TYPES,
  isUtr,
  needsPaymentReupload,
  normalizeUtr,
  validatePaymentProofFile,
} from "@/lib/payment";
import type { ReviewRow } from "@/lib/registration/submission";
import type { PublicPaymentContext } from "@/services/payment/payment.types";

export interface MobilePaymentProps {
  context: PublicPaymentContext;
  submitting: boolean;
  error: string | null;
  onSubmit: (input: { screenshotPath: string; utr: string | null; notes: string | null }) => void;
  onBack?: () => void;
  /** Recap of the submitted answers, from `buildReviewRows`. */
  detailRows?: readonly ReviewRow[];
}

const PAYMENT_APPS = ["Google Pay", "PhonePe", "Paytm", "BHIM", "Any UPI app"];

export function MobilePayment({
  context,
  submitting,
  error,
  onSubmit,
  onBack,
  detailRows = [],
}: MobilePaymentProps) {
  const { requirement, instructions, registration } = context;
  const { issues, setIssues, uploading, submitProof } = usePaymentProofSubmit(context, onSubmit);

  const fileInput = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [utr, setUtr] = useState("");
  const [notes, setNotes] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  const reuploadRequested =
    context.payment !== null &&
    needsPaymentReupload(context.payment.status, {
      reuploadRequestedAt: context.payment.reuploadRequestedAt,
      hasScreenshot: context.payment.hasScreenshot,
    });

  const qrUrl =
    instructions?.qrImagePath != null
      ? supabase.storage.from(context.qrBucket).getPublicUrl(instructions.qrImagePath).data
          .publicUrl
      : null;

  const utrValue = normalizeUtr(utr);
  const utrInvalid = utrValue !== null && !isUtr(utrValue);
  const busy = uploading || submitting;

  function pick(picked: File | null) {
    if (!picked) return;
    const validation = validatePaymentProofFile({ type: picked.type, size: picked.size });
    if (!validation.ok) {
      setIssues(validation.issues);
      return;
    }
    setIssues([]);
    setFile(picked);
    setPreviewUrl(picked.type.startsWith("image/") ? URL.createObjectURL(picked) : null);
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      setIssues(["Could not copy. Please note the details manually."]);
    }
  }

  function handleSubmit() {
    if (busy) return;
    if (!file) {
      setIssues(["Attach a screenshot of your payment to continue."]);
      return;
    }
    if (utrInvalid) {
      setIssues(["Enter a valid transaction / UTR reference, or leave it empty."]);
      return;
    }
    void submitProof({ file, utr: utrValue, notes: notes.trim() === "" ? null : notes.trim() });
  }

  return (
    <MobileScreen
      footer={
        <MobilePrimaryButton
          label={busy ? "Submitting…" : "Submit Payment Proof"}
          onClick={handleSubmit}
          disabled={busy || !file}
          footnote={
            <>
              <Lock aria-hidden="true" size={11} />
              Your screenshot is shared only with the organizer
            </>
          }
        />
      }
    >
      <MobileTopBar backLabel="Back" onBack={onBack} />

      <div className="rm-page-head">
        <h1 className="rm-page-title">Payment</h1>
        <p className="rm-page-sub">
          Pay {requirement.formattedAmount} and upload the confirmation screenshot. The organizer
          verifies it manually.
        </p>
      </div>

      {error ? (
        <div style={{ marginTop: 12 }}>
          <MobileNotice title="Payment not recorded" body={error} tone="error" />
        </div>
      ) : null}
      {issues.length > 0 ? (
        <div style={{ marginTop: 12 }}>
          <MobileNotice title="Check your payment details" body={issues.join("\n")} tone="error" />
        </div>
      ) : null}
      {reuploadRequested ? (
        <div style={{ marginTop: 12 }}>
          <MobileNotice
            title="New screenshot requested"
            body="The organizer asked for a clearer payment screenshot. Your registration is still active."
          />
        </div>
      ) : null}

      <p className="rm-group-label">Order summary</p>
      <div className="rm-group">
        {registration.tournamentName ? (
          <div className="rm-row">
            <span className="rm-row-main">
              <span className="rm-row-title">{registration.tournamentName}</span>
              <span className="rm-row-desc">Ref {registration.reference}</span>
            </span>
          </div>
        ) : null}
        <div className="rm-row">
          <span className="rm-row-main">
            <span className="rm-row-title">Amount due</span>
          </span>
          <span className="rm-row-value rm-strong">{requirement.formattedAmount}</span>
        </div>
      </div>

      <p className="rm-group-label">Pay with any UPI app</p>
      <div className="rm-card">
        <div className="rm-chip-row">
          {PAYMENT_APPS.map((app) => (
            <span className="rm-app-chip" key={app}>
              {app}
            </span>
          ))}
        </div>

        {qrUrl ? (
          <PaymentQrImage
            mobile
            qrUrl={qrUrl}
            alt="Payment QR code"
            reference={registration.reference}
            amount={requirement.formattedAmount}
            caption={instructions?.upiId ?? instructions?.organizationName ?? "the organizer"}
          />
        ) : null}

        {instructions?.upiId ? (
          <div className="rm-row" style={{ paddingLeft: 0, paddingRight: 0 }}>
            <span className="rm-row-main">
              <span className="rm-row-title">{instructions.upiId}</span>
              <span className="rm-row-desc">
                {instructions.accountHolderName ?? instructions.organizationName}
                {instructions.mobileNumber ? ` · ${instructions.mobileNumber}` : ""}
              </span>
            </span>
            <button
              type="button"
              className="rm-link-btn"
              onClick={() => void copy(instructions.upiId!, "upi")}
            >
              <Copy aria-hidden="true" size={14} />
              {copied === "upi" ? "Copied" : "Copy"}
            </button>
          </div>
        ) : null}

        {instructions?.mobileNumber && !instructions.upiId ? (
          <div className="rm-row" style={{ paddingLeft: 0, paddingRight: 0 }}>
            <span className="rm-row-main">
              <span className="rm-row-title">{instructions.mobileNumber}</span>
              <span className="rm-row-desc">
                UPI mobile · {instructions.accountHolderName ?? instructions.organizationName}
              </span>
            </span>
            <button
              type="button"
              className="rm-link-btn"
              onClick={() => void copy(instructions.mobileNumber!, "mobile")}
            >
              <Copy aria-hidden="true" size={14} />
              {copied === "mobile" ? "Copied" : "Copy"}
            </button>
          </div>
        ) : null}

        <div className="rm-row" style={{ paddingLeft: 0, paddingRight: 0, borderBottom: "none" }}>
          <span className="rm-row-main">
            <span className="rm-row-title">Reference</span>
            <span className="rm-row-desc">Add this to your payment note</span>
          </span>
          <button
            type="button"
            className="rm-link-btn"
            onClick={() => void copy(registration.reference, "ref")}
          >
            <Copy aria-hidden="true" size={14} />
            {copied === "ref" ? "Copied" : registration.reference}
          </button>
        </div>

        {instructions && instructions.text.length > 0 ? (
          <div style={{ marginTop: 6 }}>
            {instructions.text.map((line) => (
              <p className="rm-hint" key={line}>
                {line}
              </p>
            ))}
          </div>
        ) : null}
      </div>

      <p className="rm-group-label">Payment screenshot</p>
      <div className="rm-card">
        <input
          ref={fileInput}
          type="file"
          className="sr-only"
          accept={PROOF_ACCEPTED_TYPES.join(",")}
          onChange={(event) => pick(event.target.files?.[0] ?? null)}
        />
        {previewUrl ? (
          <img className="rm-upload-preview" src={previewUrl} alt="Payment screenshot preview" />
        ) : null}
        <button
          type="button"
          className="rm-upload-zone"
          style={{ marginTop: previewUrl ? 10 : 0 }}
          onClick={() => fileInput.current?.click()}
          disabled={busy}
        >
          <span className="rm-upload-ic">
            <Upload aria-hidden="true" size={16} />
          </span>
          <span className="rm-upload-title">
            {file ? "Replace screenshot" : "Upload payment screenshot"}
          </span>
          <span className="rm-upload-hint">
            {file ? file.name : "JPG, PNG, WebP or PDF · up to 5 MB"}
          </span>
        </button>
      </div>

      <div className="rm-field-block" style={{ marginTop: 10 }}>
        <label className="rm-field-label" htmlFor="rm-utr">
          Transaction / UTR reference <span className="rm-optional">(optional)</span>
        </label>
        <input
          id="rm-utr"
          className="rm-input"
          value={utr}
          inputMode="text"
          autoCapitalize="characters"
          disabled={busy}
          onChange={(event) => setUtr(event.target.value)}
        />
        {utrInvalid ? (
          <p className="rm-error">Enter the reference exactly as your payment app shows it.</p>
        ) : (
          <p className="rm-hint">Helps the organizer match your payment faster.</p>
        )}
      </div>

      <div className="rm-field-block" style={{ marginTop: 10 }}>
        <label className="rm-field-label" htmlFor="rm-notes">
          Note to organizer <span className="rm-optional">(optional)</span>
        </label>
        <textarea
          id="rm-notes"
          className="rm-textarea"
          value={notes}
          disabled={busy}
          onChange={(event) => setNotes(event.target.value)}
        />
      </div>

      <p className="rm-group-label">What happens next</p>
      <div className="rm-card">
        <p className="rm-checklist-item">
          <span className="rm-ck">
            <CheckCircle2 aria-hidden="true" size={14} />
          </span>
          The organizer reviews your payment screenshot.
        </p>
        <p className="rm-checklist-item">
          <span className="rm-ck">
            <CheckCircle2 aria-hidden="true" size={14} />
          </span>
          You receive a confirmation once it is approved.
        </p>
        <p className="rm-checklist-item rm-secure">
          <span className="rm-ck">
            <Lock aria-hidden="true" size={13} />
          </span>
          Keep reference {registration.reference} for any follow-up.
        </p>
      </div>

      {detailRows.length > 0 ? (
        <>
          <p className="rm-group-label">Your details</p>
          <div className="rm-group">
            {detailRows.map((row) => (
              <div className="rm-row" key={row.key}>
                <span className="rm-row-main">
                  <span className="rm-row-title">{row.label}</span>
                </span>
                <span className="rm-row-value">{row.display}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}

      <div style={{ height: 20 }} />
    </MobileScreen>
  );
}

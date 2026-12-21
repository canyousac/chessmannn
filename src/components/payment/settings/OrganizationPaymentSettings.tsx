import { FloatingSaveBar } from "@/components/ui/floating-save-bar";
// Phase 3.1 configuration surface — organization payment settings.
//
// Presentation only. Every rule already lives in the engine and in
// `saveOrganizationPaymentMethod`: this form collects the fields, uploads the
// QR image into the public `payment-qr` bucket under the organization's own
// prefix and hands the values over unchanged.

import { useEffect, useRef, useState } from "react";
import { toastError } from "@/lib/errors/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CaretDown, Copy, UploadSimple } from "@phosphor-icons/react";

import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Crop } from "lucide-react";
import { QrImageEditor } from "./QrImageEditor";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/hooks/useOrganization";
import {
  listAvailablePaymentProviders,
  readUpiMobileNumber,
  stripPaymentDirectives,
  withUpiMobileNumber,
  type PaymentProviderId,
} from "@/lib/payment";
import { PAYMENT_QR_BUCKET } from "@/services/payment/payment.repo";
import {
  getOrganizationPaymentMethod,
  saveOrganizationPaymentMethod,
} from "@/services/payment/organizationPayment.functions";

const QR_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_QR_BYTES = 5 * 1024 * 1024;

const INSTRUCTION_CHIPS = [
  "Add the player's name in the payment note.",
  "Mention the tournament name in the payment note.",
  "Upload your payment screenshot after paying.",
];

interface FormState {
  id: string | null;
  organizationName: string;
  provider: PaymentProviderId;
  qrImagePath: string | null;
  upiId: string;
  accountHolderName: string;
  mobileNumber: string;
  instructions: string;
  active: boolean;
}

const EMPTY: FormState = {
  id: null,
  organizationName: "",
  provider: "qr_upi",
  qrImagePath: null,
  upiId: "",
  accountHolderName: "",
  mobileNumber: "",
  instructions: "",
  active: true,
};

function snapshot(form: FormState): string {
  return JSON.stringify([
    form.organizationName,
    form.provider,
    form.qrImagePath,
    form.upiId,
    form.accountHolderName,
    form.mobileNumber,
    form.instructions,
    form.active,
  ]);
}

export function OrganizationPaymentSettings() {
  const qc = useQueryClient();
  const { organization } = useOrganization();
  const loadFn = useServerFn(getOrganizationPaymentMethod);
  const saveFn = useServerFn(saveOrganizationPaymentMethod);
  const fileRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState<FormState>(EMPTY);
  const [saved, setSaved] = useState<string>(snapshot(EMPTY));
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [editorSource, setEditorSource] = useState<string | null>(null);
  useEffect(
    () => () => {
      if (editorSource) URL.revokeObjectURL(editorSource);
    },
    [editorSource],
  );
  const providers = listAvailablePaymentProviders();

  const method = useQuery({
    queryKey: ["organization-payment-method"],
    queryFn: () => loadFn(),
  });

  useEffect(() => {
    const row = method.data;
    if (!row) {
      setForm((current) => ({
        ...current,
        organizationName: current.organizationName || (organization?.name ?? ""),
      }));
      return;
    }
    const loaded: FormState = {
      id: row.id,
      organizationName: row.organization_name,
      provider: row.provider,
      qrImagePath: row.qr_image_path,
      upiId: row.upi_id ?? "",
      accountHolderName: row.account_holder_name ?? "",
      mobileNumber: readUpiMobileNumber(row.instructions) ?? "",
      instructions: stripPaymentDirectives(row.instructions),
      active: row.active,
    };
    setForm(loaded);
    setSaved(snapshot(loaded));
  }, [method.data, organization?.name]);

  const save = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          id: form.id,
          organizationName: form.organizationName,
          provider: form.provider,
          qrImagePath: form.qrImagePath,
          upiId: form.upiId.trim() === "" ? null : form.upiId,
          accountHolderName: form.accountHolderName.trim() === "" ? null : form.accountHolderName,
          instructions: withUpiMobileNumber(form.instructions, form.mobileNumber),
          active: form.active,
        },
      }),
    onSuccess: () => {
      toast.success("Payment settings saved");
      setSaved(snapshot(form));
      void qc.invalidateQueries({ queryKey: ["organization-payment-method"] });
    },
    onError: (error: unknown) => toastError(error, "Could not save payment settings"),
  });

  const dirty = snapshot(form) !== saved;

  const qrUrl = form.qrImagePath
    ? supabase.storage.from(PAYMENT_QR_BUCKET).getPublicUrl(form.qrImagePath).data.publicUrl
    : null;

  const takeFile = (file: File) => {
    if (!organization) return;
    if (!QR_TYPES.includes(file.type)) {
      setQrError("Please choose a PNG, JPG or WebP image.");
      return;
    }
    if (file.size > MAX_QR_BYTES) {
      setQrError("That image is over 5 MB. Please choose a smaller one.");
      return;
    }
    setQrError(null);
    setEditorSource(URL.createObjectURL(file));
  };

  const uploadQr = async (file: File) => {
    if (!organization) throw new Error("Your organization is not available.");
    if (file.size > MAX_QR_BYTES)
      throw new Error("The selected image is over 5 MB. Please select a smaller area.");
    setUploading(true);
    try {
      const extension =
        file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `${organization.id}/qr-${Date.now()}.${extension}`;
      const { error } = await supabase.storage
        .from(PAYMENT_QR_BUCKET)
        .upload(path, file, { contentType: file.type, upsert: true });
      if (error) throw new Error(error.message);
      setForm((current) => ({ ...current, qrImagePath: path }));
      setEditorSource(null);
      toast.success("QR code uploaded — remember to save.");
    } finally {
      setUploading(false);
    }
  };

  const adjustQr = async () => {
    if (!qrUrl) return;
    setUploading(true);
    try {
      const response = await fetch(qrUrl);
      if (!response.ok) throw new Error("Couldn't load the QR image.");
      setEditorSource(URL.createObjectURL(await response.blob()));
    } catch (error) {
      toastError(error, "Could not open the QR image");
    } finally {
      setUploading(false);
    }
  };

  const pickQr = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) takeFile(file);
  };

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const copy = (text: string) => {
    try {
      void navigator.clipboard.writeText(text).catch(() => {});
    } catch {
      // clipboard unavailable — the toast still confirms intent
    }
    toast.success("Copied");
  };

  const needsQrOrUpi = !form.qrImagePath && form.upiId.trim() === "";

  if (method.isPending) {
    return <Skeleton className="h-96 w-full rounded-[28px]" />;
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      {editorSource ? (
        <QrImageEditor
          key={editorSource}
          source={editorSource}
          onClose={() => setEditorSource(null)}
          onApply={uploadQr}
        />
      ) : null}
      <div className="pp-grid">
        <div className="pp-sl">
          {/* Payer-facing details */}
          <section className="pp-card">
            <div className="pp-chd">
              <h2 className="pp-ct">Payer-facing details</h2>
              <span className="pp-gp">Shown at checkout</span>
            </div>
            <div className="pp-r2">
              <div className="pp-fld">
                <label htmlFor="payment-org-name">
                  Name shown to payers <span className="pp-req">*</span>
                </label>
                <input
                  className="pp-in"
                  id="payment-org-name"
                  autoComplete="off"
                  required
                  maxLength={160}
                  value={form.organizationName}
                  onChange={(event) => set("organizationName", event.target.value)}
                />
              </div>
              <div className="pp-fld">
                <label htmlFor="payment-provider">Provider</label>
                <div className="pp-sel">
                  <select
                    className="pp-in"
                    id="payment-provider"
                    value={form.provider}
                    onChange={(event) => set("provider", event.target.value as PaymentProviderId)}
                  >
                    {providers.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.label}
                      </option>
                    ))}
                  </select>
                  <CaretDown aria-hidden="true" className="pp-i" />
                </div>
              </div>
            </div>
            <div className="pp-r2">
              <div className="pp-fld">
                <label htmlFor="payment-upi">UPI ID</label>
                <input
                  className="pp-in"
                  id="payment-upi"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="academy@upi"
                  maxLength={120}
                  value={form.upiId}
                  onChange={(event) => set("upiId", event.target.value)}
                />
              </div>
              <div className="pp-fld">
                <label htmlFor="payment-mobile">
                  UPI mobile number <small>(optional)</small>
                </label>
                <input
                  className="pp-in"
                  id="payment-mobile"
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="10-digit mobile number"
                  maxLength={20}
                  value={form.mobileNumber}
                  onChange={(event) => set("mobileNumber", event.target.value)}
                />
                <span className="pp-hint">
                  Shown to players with a copy button, as a fallback way to pay.
                </span>
              </div>
            </div>
            <div className="pp-fld">
              <label htmlFor="payment-holder">Account holder</label>
              <input
                className="pp-in"
                id="payment-holder"
                autoComplete="off"
                maxLength={120}
                value={form.accountHolderName}
                onChange={(event) => set("accountHolderName", event.target.value)}
              />
            </div>
          </section>

          {/* QR code */}
          <section className="pp-card">
            <div className="pp-chd">
              <h2 className="pp-ct">QR code</h2>
              <span className="pp-gp">{form.qrImagePath ? "Uploaded" : "Not added"}</span>
            </div>
            {qrUrl ? (
              <div className="pp-qrow">
                <div className="pp-qth">
                  <img src={qrUrl} alt="Payment QR code" />
                </div>
                <div className="pp-qin">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={uploading}
                    onClick={() => void adjustQr()}
                  >
                    <Crop className="size-4" aria-hidden="true" />
                    Adjust QR image
                  </Button>
                  <button
                    type="button"
                    className="pp-btn o"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                  >
                    <UploadSimple aria-hidden="true" className="pp-i" />
                    {uploading ? "Uploading…" : "Replace QR code"}
                  </button>
                  <button
                    type="button"
                    className="pp-link dg"
                    onClick={() => set("qrImagePath", null)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ) : (
              <div
                className={`pp-dz${dragOver ? " over" : ""}`}
                tabIndex={0}
                role="button"
                aria-label="Upload QR code image"
                onClick={() => fileRef.current?.click()}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    fileRef.current?.click();
                  }
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragOver(false);
                  const file = event.dataTransfer.files[0];
                  if (file) takeFile(file);
                }}
              >
                <span className="pp-ico">
                  <UploadSimple aria-hidden="true" className="pp-i" />
                </span>
                <b>{uploading ? "Uploading…" : "Drop your QR image here, or browse"}</b>
                <small>PNG, JPG or WebP · up to 5 MB</small>
              </div>
            )}
            <input ref={fileRef} type="file" accept={QR_TYPES.join(",")} hidden onChange={pickQr} />
            <p className={`pp-hint${qrError ? " err" : ""}`} style={{ margin: "12px 0 0" }}>
              {qrError ?? "A UPI QR code or a UPI ID is required. Payers need something to act on."}
            </p>
          </section>

          {/* Instructions */}
          <section className="pp-card">
            <div className="pp-chd">
              <h2 className="pp-ct">Instructions for payers</h2>
            </div>
            <div className="pp-fld">
              <label htmlFor="payment-instructions" className="sr-only">
                Instructions for payers
              </label>
              <textarea
                className="pp-in"
                id="payment-instructions"
                placeholder="Add the player's name in the payment note."
                maxLength={2000}
                value={form.instructions}
                onChange={(event) => set("instructions", event.target.value)}
              />
            </div>
            <div className="pp-chips">
              {INSTRUCTION_CHIPS.map((text) => (
                <button
                  key={text}
                  type="button"
                  onClick={() => {
                    if (form.instructions.includes(text)) return;
                    set(
                      "instructions",
                      (form.instructions.trim() ? `${form.instructions.trim()} ` : "") + text,
                    );
                  }}
                >
                  + {text.replace(/\.$/, "")}
                </button>
              ))}
            </div>
          </section>
        </div>

        <div className="pp-sr">
          {/* Checkout preview */}
          <section className={`pp-pv${form.active ? "" : " paused"}`} aria-label="Checkout preview">
            <div className="pp-pvh">
              <span>Checkout preview</span>
              <span className="pp-bp">Players see this</span>
            </div>
            <div className="pp-pvn">{form.organizationName.trim() || "Your organization"}</div>
            <div className={`pp-pvq${qrUrl ? "" : " none"}`}>
              {qrUrl ? <img src={qrUrl} alt="Payment QR code" /> : "Add a QR code or UPI ID"}
            </div>
            <div className="pp-pvs">
              {form.upiId.trim() ? (
                <div className="pp-cp">
                  <div>
                    <small>UPI ID</small>
                    <b>{form.upiId.trim()}</b>
                  </div>
                  <button
                    type="button"
                    aria-label="Copy UPI ID"
                    onClick={() => copy(form.upiId.trim())}
                  >
                    <Copy aria-hidden="true" className="pp-i" />
                  </button>
                </div>
              ) : null}
              {form.mobileNumber.trim() ? (
                <div className="pp-cp">
                  <div>
                    <small>UPI mobile number</small>
                    <b>{form.mobileNumber.trim()}</b>
                  </div>
                  <button
                    type="button"
                    aria-label="Copy UPI mobile number"
                    onClick={() => copy(form.mobileNumber.trim())}
                  >
                    <Copy aria-hidden="true" className="pp-i" />
                  </button>
                </div>
              ) : null}
              {form.accountHolderName.trim() ? (
                <div className="pp-cp">
                  <div>
                    <small>Account holder</small>
                    <b>{form.accountHolderName.trim()}</b>
                  </div>
                </div>
              ) : null}
              {form.instructions.trim() ? (
                <div className="pp-ins">{form.instructions.trim()}</div>
              ) : null}
            </div>
            <p className="pp-pvf">
              Players send proof of payment. You verify every payment by hand.
            </p>
          </section>

          {/* Accept payments */}
          <section className={`pp-card pp-acc2${form.active ? "" : " off"}`}>
            <div className="pp-atx">
              <b>Accept payments</b>
              <small>
                Turn off to stop collecting entry fees without deleting this configuration.
              </small>
            </div>
            <button
              type="button"
              className="pp-swb"
              role="switch"
              aria-checked={form.active}
              aria-label="Accept payments"
              onClick={() => set("active", !form.active)}
            />
          </section>
        </div>
      </div>

      {dirty ? (
        <FloatingSaveBar
          discardLabel="Cancel"
          onDiscard={() => {
            setForm(EMPTY);
            // Re-apply the last saved snapshot.
            const row = method.data;
            if (row) {
              setForm({
                id: row.id,
                organizationName: row.organization_name,
                provider: row.provider,
                qrImagePath: row.qr_image_path,
                upiId: row.upi_id ?? "",
                accountHolderName: row.account_holder_name ?? "",
                mobileNumber: readUpiMobileNumber(row.instructions) ?? "",
                instructions: stripPaymentDirectives(row.instructions),
                active: row.active,
              });
            }
            setQrError(null);
          }}
          saveLabel="Save payment settings"
          saving={save.isPending}
          saveDisabled={uploading || needsQrOrUpi}
        />
      ) : null}
    </form>
  );
}

/**
 * Save state a fee panel reports to its host, so the single workspace header
 * Save button can persist the fee together with the registration rules.
 * The panel keeps owning the mutation; this is only a handle to trigger it.
 */
export interface FeeSaveHandle {
  /** Resolves true only when the server confirms the save. */
  save: () => Promise<boolean>;
  /** Reverts unsaved fee edits to the latest server-confirmed settings. */
  discard: () => void;
  dirty: boolean;
  saving: boolean;
}

import { Info } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { formatPaymentAmount, type PaymentProviderId } from "@/lib/payment";

export interface EntryFeeState {
  provider: PaymentProviderId | "none";
  entryFee: string;
  currency: string;
  customInstructions: string;
  allowFreeRegistration: boolean;
}
interface Props {
  form: EntryFeeState;
  patch: (value: Partial<EntryFeeState>) => void;
  providers: readonly { id: PaymentProviderId; label: string }[];
  scope: "event" | "tournament";
}

/** Presentation only: the owning panel retains reads, validation and saving. */
export function EntryFeeEditor({ form, patch, providers, scope }: Props) {
  const fee = Number(form.entryFee) || 0;
  const amount = formatPaymentAmount(fee, form.currency);
  const symbol =
    new Intl.NumberFormat("en", {
      style: "currency",
      currency: /^[A-Z]{3}$/.test(form.currency) ? form.currency : "INR",
      currencyDisplay: "narrowSymbol",
    })
      .formatToParts(0)
      .find((part) => part.type === "currency")?.value ?? form.currency;
  const provider = providers.find((entry) => entry.id === form.provider)?.label ?? "No payment";
  const currencies = Array.from(new Set(["INR", "USD", "EUR", form.currency])).filter(Boolean);
  return (
    <div className="ef-layout">
      <div className="ef-fields">
        <div className="ef-money-fields">
          <div className="ef-field">
            <Label htmlFor={`${scope}-entry-fee`}>Entry fee</Label>
            <div className="ef-prefix">
              <span aria-hidden="true">{symbol}</span>
              <Input
                id={`${scope}-entry-fee`}
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={form.entryFee}
                onChange={(event) => patch({ entryFee: event.target.value })}
              />
            </div>
          </div>
          <div className="ef-field">
            <Label htmlFor={`${scope}-entry-currency`}>Currency</Label>
            <Select
              value={form.currency}
              onValueChange={(currency) => {
                if (!currency || currency === form.currency) return;
                patch({ currency });
              }}
            >
              <SelectTrigger id={`${scope}-entry-currency`}>
                <SelectValue>{form.currency}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {currencies.map((currency) => (
                  <SelectItem key={currency} value={currency}>
                    {currency}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="ef-field">
            <Label htmlFor={`${scope}-entry-provider`}>Provider</Label>
            <Select
              value={form.provider || "none"}
              onValueChange={(value) => {
                // Radix's hidden native select can emit "" while items are
                // still mounting; that must never wipe the saved provider.
                if (!value || value === form.provider) return;
                patch({ provider: value as EntryFeeState["provider"] });
              }}
            >
              <SelectTrigger id={`${scope}-entry-provider`}>
                {/* Explicit label: Radix leaves the value blank when the matching
                    item mounts after the saved value (async provider list). */}
                <SelectValue placeholder={provider}>{provider}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No payment</SelectItem>
                {providers.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {entry.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <p className="ef-ask" data-free={fee === 0} role="status">
          <Info size={18} aria-hidden="true" />
          {fee > 0
            ? `Players will be asked for ${amount}.`
            : "Free entry. Players skip the payment step."}
        </p>
        {form.provider === "qr_upi" && (
          <div className="ef-field">
            <Label htmlFor={`${scope}-entry-instructions`}>Instructions for this {scope}</Label>
            <Textarea
              id={`${scope}-entry-instructions`}
              rows={3}
              maxLength={2000}
              value={form.customInstructions}
              placeholder="Shown above the QR code on the payment step."
              onChange={(event) => patch({ customInstructions: event.target.value })}
            />
          </div>
        )}
        <div className="ef-switch-row">
          <div>
            <p>Allow &quot;Pay Later&quot;</p>
            <small>
              Off by default. When on, players see an &quot;I&apos;ll Pay Later&quot; option on the
              payment screen and the organizer decides afterwards.
            </small>
          </div>
          <Switch
            checked={form.allowFreeRegistration}
            aria-label={'Allow "Pay Later"'}
            onCheckedChange={(allowFreeRegistration) => patch({ allowFreeRegistration })}
          />
        </div>
      </div>
    </div>
  );
}

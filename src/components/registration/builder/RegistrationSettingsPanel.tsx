import { Clock, MessageCircle, ShieldCheck, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { DateTimeField } from "@/components/ui/date-time-field";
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
import {
  validateCouponConfiguration,
  type FormSettingsInput,
} from "@/services/registration/registrationForms.schema";

export interface RegistrationSettingsPanelProps {
  settings: FormSettingsInput;
  entryFee?: number;
  onChange: (patch: Partial<FormSettingsInput>) => void;
}

/** Converts an ISO timestamp to the value shape `datetime-local` expects. */
export function isoToLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function localInputToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function RegistrationSettingsPanel({
  settings,
  entryFee = 0,
  onChange,
}: RegistrationSettingsPanelProps) {
  const couponError = validateCouponConfiguration(
    {
      coupon_enabled: settings.coupon_enabled,
      coupon_code: settings.coupon_code,
      coupon_discount: settings.coupon_discount,
    },
    entryFee,
  );

  return (
    <div className="ef-rules-grid">
      <section className="ef-rule-group">
        <h3 className="ef-rule-heading">
          <span className="ef-icon">
            <Clock size={16} aria-hidden="true" />
          </span>
          Registration window
        </h3>
        <div className="ef-field">
          <Label htmlFor="form-opens">Opens at</Label>
          <DateTimeField
            id="form-opens"
            value={isoToLocalInput(settings.opens_at)}
            onChange={(value) => onChange({ opens_at: localInputToIso(value) })}
          />
          <small>Leave empty to open straight away.</small>
        </div>
        <div className="ef-field">
          <Label htmlFor="form-closes">Closes at</Label>
          <DateTimeField
            id="form-closes"
            value={isoToLocalInput(settings.closes_at)}
            onChange={(value) => onChange({ closes_at: localInputToIso(value) })}
          />
        </div>
      </section>
      <section className="ef-rule-group">
        <h3 className="ef-rule-heading">
          <span className="ef-icon">
            <Users size={16} aria-hidden="true" />
          </span>
          Capacity
        </h3>
        <div className="ef-field">
          <Label htmlFor="form-capacity">Capacity</Label>
          <Input
            id="form-capacity"
            type="number"
            min={1}
            placeholder="Unlimited"
            value={settings.capacity ?? ""}
            onChange={(event) => {
              const raw = event.target.value;
              onChange({ capacity: raw === "" ? null : Math.max(1, Number(raw)) });
            }}
          />
          <small>
            Seat accounting and waitlist promotion are handled by the registration engine.
          </small>
        </div>
        <div className="ef-switch-row">
          <div>
            <Label htmlFor="form-waitlist">Waiting list enabled</Label>
            <p className="ef-hint">Extra registrations wait for a free seat.</p>
          </div>
          <Switch
            id="form-waitlist"
            checked={settings.waitlist_enabled}
            onCheckedChange={(checked) => onChange({ waitlist_enabled: checked })}
          />
        </div>
      </section>
      <section className="ef-rule-group">
        <h3 className="ef-rule-heading">
          <span className="ef-icon">
            <ShieldCheck size={16} aria-hidden="true" />
          </span>
          Approval &amp; duplicates
        </h3>
        <div className="ef-field">
          <Label htmlFor="form-approval">Approval mode</Label>
          <Select
            value={settings.approval_mode}
            onValueChange={(value) =>
              onChange({ approval_mode: value as FormSettingsInput["approval_mode"] })
            }
          >
            <SelectTrigger id="form-approval">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="manual">Manual review</SelectItem>
              <SelectItem value="auto">Auto approve</SelectItem>
            </SelectContent>
          </Select>
          <small>
            {settings.approval_mode === "auto"
              ? "Registrations are confirmed straight away."
              : "You approve each registration before it is confirmed."}
          </small>
        </div>
        <div className="ef-field">
          <Label htmlFor="form-duplicates">Duplicate policy</Label>
          <Select
            value={settings.duplicate_policy}
            onValueChange={(value) =>
              onChange({ duplicate_policy: value as FormSettingsInput["duplicate_policy"] })
            }
          >
            <SelectTrigger id="form-duplicates">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="block">Block duplicates</SelectItem>
              <SelectItem value="warn">Warn organizer</SelectItem>
              <SelectItem value="allow">Allow</SelectItem>
            </SelectContent>
          </Select>
          <small>
            {settings.duplicate_policy === "warn"
              ? "Possible duplicates are flagged for you to review."
              : settings.duplicate_policy === "block"
                ? "A repeat registration is rejected automatically."
                : "Duplicate registrations are accepted."}
          </small>
        </div>
      </section>
      <section className="ef-rule-group">
        <h3 className="ef-rule-heading">Coupon</h3>
        <div className="ef-switch-row">
          <div>
            <Label htmlFor="form-coupon-enabled">Enable coupon</Label>
            <p className="ef-hint">Set a fixed discount for this registration form.</p>
          </div>
          <Switch
            id="form-coupon-enabled"
            checked={settings.coupon_enabled}
            onCheckedChange={(checked) =>
              onChange(
                checked
                  ? { coupon_enabled: true }
                  : { coupon_enabled: false, coupon_code: null, coupon_discount: null },
              )
            }
          />
        </div>
        {settings.coupon_enabled ? (
          <div className="space-y-3 pt-3">
            <div className="ef-field">
              <Label htmlFor="form-coupon-code">Coupon code</Label>
              <Input
                id="form-coupon-code"
                maxLength={64}
                placeholder="WELCOME50"
                value={settings.coupon_code ?? ""}
                onChange={(event) => onChange({ coupon_code: event.currentTarget.value || null })}
              />
            </div>
            <div className="ef-field">
              <Label htmlFor="form-coupon-discount">Fixed discount amount (₹)</Label>
              <Input
                id="form-coupon-discount"
                type="number"
                min="0.01"
                max="1000000"
                step="0.01"
                value={settings.coupon_discount ?? ""}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  onChange({ coupon_discount: value === "" ? null : Number(value) });
                }}
              />
            </div>
            {couponError ? (
              <p role="alert" className="text-destructive type-caption-1">
                {couponError}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>
      <section className="ef-rule-group ef-rule-wide">
        <h3 className="ef-rule-heading">
          <span className="ef-icon">
            <MessageCircle size={16} aria-hidden="true" />
          </span>
          Confirmation message
        </h3>
        <Textarea
          id="form-confirmation"
          aria-label="Confirmation message"
          value={settings.confirmation_message ?? ""}
          maxLength={2000}
          placeholder="Shown to a registrant after submitting."
          onChange={(event) => onChange({ confirmation_message: event.target.value || null })}
        />
      </section>
    </div>
  );
}

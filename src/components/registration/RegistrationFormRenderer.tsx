// Phase 2.3 — the shared registration form renderer (ADR-0027 §2, §3).
//
// Registry-driven: the only switch on field behaviour is on
// `entry.renderer.control`. Visibility and conditional requirement come from the
// engine (`visibleFields`, `isFieldRequired`), never from local logic, so the
// organizer preview and the future public form behave identically.

import { useId } from "react";
import { FederationIdsField } from "./FederationIdsField";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { RegistrationPhotoField } from "@/components/registration/RegistrationPhotoField";
import { SmartIdentifierField } from "@/components/player-lookup/SmartIdentifierField";
import { providerForFieldKey } from "@/lib/player-lookup/types";
import { getFieldEntry, type NormalizedField } from "@/lib/registration/fieldRegistry";
import { isPhotoField } from "@/lib/registration/photo";
import {
  normalizeRegistrationPhoneInput,
  registrationPhonePlaceholder,
} from "@/lib/registration/phone";
import type { FieldOption, FieldValue } from "@/lib/registration/fieldTypes";
import {
  isFieldRequired,
  visibleFields,
  type RegistrationAnswers,
} from "@/lib/registration/validation";

export interface RegistrationFormRendererProps {
  fields: readonly NormalizedField[];
  answers: RegistrationAnswers;
  onChange: (key: string, value: FieldValue) => void;
  /** Field key → message, typically from `validateRegistrationAnswers`. */
  errors?: Readonly<Record<string, string>>;
  disabled?: boolean;
  className?: string;
  /**
   * Presentation only: lays short controls (phone, email, number, date,
   * select) two-per-row on desktop while long controls stay full width.
   */
  twoColumn?: boolean;
}

function asString(value: FieldValue | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return "";
}

function asArray(value: FieldValue | undefined): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function options(field: NormalizedField): readonly FieldOption[] {
  return field.config.options ?? [];
}

export function RegistrationFormRenderer({
  fields,
  answers,
  onChange,
  errors,
  disabled = false,
  className,
  twoColumn = false,
}: RegistrationFormRendererProps) {
  const prefix = useId();
  const visible = visibleFields(fields, answers);

  return (
    <div
      className={className ?? (twoColumn ? "grid grid-cols-1 gap-4 sm:grid-cols-2" : "space-y-6")}
    >
      {visible.map((field) => {
        const entry = getFieldEntry(field.type, field.key);
        const controlId = `${prefix}-${field.key}`;
        const required = isFieldRequired(field, answers);
        const error = errors?.[field.key];
        const describedBy = [
          field.helpText ? `${controlId}-help` : null,
          error ? `${controlId}-error` : null,
        ]
          .filter(Boolean)
          .join(" ");

        const compact =
          twoColumn &&
          (["number", "date", "select", "rating"].includes(entry.renderer.control) ||
            (entry.renderer.control === "input" &&
              ["phone", "email", "number"].includes(field.type)));

        const cellClass = twoColumn
          ? compact
            ? "space-y-1.5 min-w-0"
            : "space-y-1.5 min-w-0 sm:col-span-2"
          : "space-y-2";

        if (entry.renderer.control === "heading") {
          return (
            <div
              key={field.key}
              className={twoColumn ? "border-b pb-2 pt-2 sm:col-span-2" : "border-b pb-2 pt-2"}
            >
              <h3 className="type-callout font-semibold">{field.label}</h3>
              {field.helpText ? (
                <p className="text-muted-foreground type-subheadline">{field.helpText}</p>
              ) : null}
            </div>
          );
        }

        return (
          <div key={field.key} className={cellClass}>
            <Label htmlFor={controlId} className="type-subheadline font-medium">
              {field.label}
              {required ? (
                <span aria-hidden="true" className="text-destructive ml-1">
                  *
                </span>
              ) : null}
            </Label>
            {field.helpText && !twoColumn ? (
              <p id={`${controlId}-help`} className="text-muted-foreground type-caption-1">
                {field.helpText}
              </p>
            ) : null}
            {(() => {
              if (field.type === "player_federation_ids") {
                return (
                  <FederationIdsField
                    field={field}
                    value={answers[field.key]}
                    id={controlId}
                    disabled={disabled}
                    errors={errors}
                    onChange={(value) => onChange(field.key, value)}
                    onSelect={(result) => {
                      for (const [key, value] of [
                        ["full_name", result.name],
                        ["federation", result.federation],
                        ["rating", result.ratings.standard],
                      ] as const) {
                        if (
                          fields.some((candidate) => candidate.key === key) &&
                          !answers[key] &&
                          value != null
                        )
                          onChange(key, value);
                      }
                    }}
                  />
                );
              }
              const provider =
                entry.renderer.control === "input" ? providerForFieldKey(field.key) : null;
              if (!provider) {
                return (
                  <FieldControl
                    field={field}
                    controlId={controlId}
                    value={answers[field.key]}
                    required={required}
                    disabled={disabled}
                    describedBy={describedBy || undefined}
                    invalid={Boolean(error)}
                    onChange={onChange}
                  />
                );
              }
              return (
                <SmartIdentifierField
                  provider={provider}
                  preserveInvalidInput={provider !== "fide"}
                  required={required}
                  id={controlId}
                  value={asString(answers[field.key])}
                  disabled={disabled}
                  invalid={Boolean(error)}
                  describedBy={describedBy || undefined}
                  inputClassName={CONTROL_CLASS}
                  onValueChange={(v) => onChange(field.key, v)}
                  onSelect={(r) => {
                    // Fill only empty answers so nothing the registrant typed
                    // is overwritten by the lookup.
                    const present = new Set(fields.map((f) => f.key));
                    const fill = (key: string, v: FieldValue) => {
                      if (present.has(key) && !asString(answers[key]) && v != null)
                        onChange(key, v);
                    };
                    fill(present.has("full_name") ? "full_name" : "name", r.name);
                    fill("federation", r.federation);
                    if (r.ratings.standard) fill("rating", r.ratings.standard);
                  }}
                />
              );
            })()}
            {field.helpText && twoColumn ? (
              <p id={`${controlId}-help`} className="text-muted-foreground type-caption-1">
                {field.helpText}
              </p>
            ) : null}
            {error ? (
              <p id={`${controlId}-error`} role="alert" className="text-destructive type-caption-1">
                {error}
              </p>
            ) : null}
          </div>
        );
      })}
      {visible.length === 0 ? (
        <p
          className={
            twoColumn
              ? "text-muted-foreground type-subheadline sm:col-span-2"
              : "text-muted-foreground type-subheadline"
          }
        >
          This form has no visible fields yet.
        </p>
      ) : null}
    </div>
  );
}

interface ControlProps {
  field: NormalizedField;
  controlId: string;
  value: FieldValue | undefined;
  required: boolean;
  disabled: boolean;
  describedBy: string | undefined;
  invalid: boolean;
  onChange: (key: string, value: FieldValue) => void;
}

const CONTROL_CLASS = "min-h-11";

/**
 * Phone layout: the "+91" chip is 54px wide with its divider on the right
 * edge, and the registrant's own text — caret, placeholder, typed digits —
 * starts 14px past that. Both are inline styles because the registration
 * shell's scoped rule flattens every field-grid input to `padding: 0 18px`,
 * which a utility class cannot beat.
 */
const PHONE_PREFIX_WIDTH = "54px";
const PHONE_TEXT_INSET = "68px";

function FieldControl({
  field,
  controlId,
  value,
  required,
  disabled,
  describedBy,
  invalid,
  onChange,
}: ControlProps) {
  const entry = getFieldEntry(field.type, field.key);
  const control = entry.renderer.control;
  const shared = {
    id: controlId,
    "aria-describedby": describedBy,
    "aria-invalid": invalid || undefined,
    "aria-required": required || undefined,
    disabled,
  };

  switch (control) {
    case "textarea":
      return (
        <Textarea
          {...shared}
          className="min-h-24"
          placeholder={field.config.placeholder}
          maxLength={field.config.maxLength}
          value={asString(value)}
          onChange={(event) => onChange(field.key, event.target.value)}
        />
      );

    case "number":
    case "rating":
      return (
        <Input
          {...shared}
          className={CONTROL_CLASS}
          type="number"
          inputMode="numeric"
          placeholder={field.config.placeholder}
          min={field.config.min}
          max={field.config.max}
          step={field.config.step}
          value={value === null || value === undefined ? "" : String(value)}
          onChange={(event) => {
            const raw = event.target.value;
            onChange(field.key, raw === "" ? null : Number(raw));
          }}
        />
      );

    case "date":
      return (
        <Input
          {...shared}
          className={CONTROL_CLASS}
          type="date"
          min={field.config.minDate}
          max={field.config.maxDate}
          value={asString(value)}
          onChange={(event) => onChange(field.key, event.target.value || null)}
        />
      );

    case "select":
      return (
        <Select
          value={asString(value) || undefined}
          disabled={disabled}
          onValueChange={(next) => onChange(field.key, next)}
        >
          <SelectTrigger
            id={controlId}
            className={CONTROL_CLASS}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
          >
            <SelectValue placeholder={field.config.placeholder ?? "Select an option"} />
          </SelectTrigger>
          <SelectContent>
            {options(field).map((option) => (
              <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );

    case "radio":
      return (
        <RadioGroup
          value={asString(value)}
          disabled={disabled}
          onValueChange={(next) => onChange(field.key, next)}
          aria-describedby={describedBy}
          aria-label={field.label}
        >
          {options(field).map((option) => (
            <div key={option.value} className="flex min-h-11 items-center gap-3">
              <RadioGroupItem
                id={`${controlId}-${option.value}`}
                value={option.value}
                disabled={disabled || option.disabled}
              />
              <Label
                htmlFor={`${controlId}-${option.value}`}
                className="type-subheadline font-normal"
              >
                {option.label}
              </Label>
            </div>
          ))}
        </RadioGroup>
      );

    case "multiselect": {
      const selected = asArray(value);
      return (
        <div role="group" aria-label={field.label} aria-describedby={describedBy}>
          {options(field).map((option) => (
            <div key={option.value} className="flex min-h-11 items-center gap-3">
              <Checkbox
                id={`${controlId}-${option.value}`}
                checked={selected.includes(option.value)}
                disabled={disabled || option.disabled}
                onCheckedChange={(checked) => {
                  const next = checked
                    ? [...selected, option.value]
                    : selected.filter((item) => item !== option.value);
                  onChange(field.key, next);
                }}
              />
              <Label
                htmlFor={`${controlId}-${option.value}`}
                className="type-subheadline font-normal"
              >
                {option.label}
              </Label>
            </div>
          ))}
        </div>
      );
    }

    case "checkbox":
      return (
        <div className="flex min-h-11 items-center gap-3">
          <Checkbox
            id={controlId}
            checked={value === true}
            disabled={disabled}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            onCheckedChange={(checked) => onChange(field.key, checked === true)}
          />
          <Label htmlFor={controlId} className="type-subheadline font-normal">
            {field.config.placeholder ?? "Yes"}
          </Label>
        </div>
      );

    case "switch":
      return (
        <div className="flex min-h-11 items-center gap-3">
          <Switch
            id={controlId}
            checked={value === true}
            disabled={disabled}
            aria-describedby={describedBy}
            onCheckedChange={(checked) => onChange(field.key, checked)}
          />
          <Label htmlFor={controlId} className="type-subheadline font-normal">
            {value === true ? "Yes" : "No"}
          </Label>
        </div>
      );

    case "combobox": {
      const list = options(field);
      if (list.length > 0) {
        return (
          <Select
            value={asString(value) || undefined}
            disabled={disabled}
            onValueChange={(next) => onChange(field.key, next)}
          >
            <SelectTrigger id={controlId} className={CONTROL_CLASS} aria-describedby={describedBy}>
              <SelectValue placeholder={field.config.placeholder ?? "Select an option"} />
            </SelectTrigger>
            <SelectContent>
              {list.map((option) => (
                <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      }
      return (
        <Input
          {...shared}
          className={CONTROL_CLASS}
          placeholder={field.config.placeholder}
          maxLength={field.config.maxLength}
          value={asString(value)}
          onChange={(event) => onChange(field.key, event.target.value || null)}
        />
      );
    }

    case "file":
      if (isPhotoField(field)) {
        return (
          <RegistrationPhotoField
            field={field}
            controlId={controlId}
            value={value}
            disabled={disabled}
            describedBy={describedBy}
            invalid={invalid}
            onChange={onChange}
          />
        );
      }
      return (
        <Input
          {...shared}
          className={CONTROL_CLASS}
          type="file"
          accept={field.config.allowedExtensions?.map((ext) => `.${ext}`).join(",")}
          onChange={(event) => {
            const file = event.target.files?.[0];
            onChange(
              field.key,
              file ? { path: file.name, name: file.name, size: file.size } : null,
            );
          }}
        />
      );

    case "input":
    default:
      if (field.type === "phone") {
        // "+91" is a fixed chip sitting over the field, not part of the input:
        // it cannot be focused, typed into or selected, and nothing the
        // registrant types can reach it. Pasted "+91 …", "91 …" or "0…"
        // formats are normalized on the way in, so the stored answer stays the
        // 10-digit national number.
        return (
          <div className="relative">
            <span
              aria-hidden="true"
              style={{ width: PHONE_PREFIX_WIDTH }}
              className="text-muted-foreground border-border pointer-events-none absolute inset-y-0 left-0 flex items-center justify-center border-r text-sm select-none"
            >
              +91
            </span>
            <Input
              {...shared}
              style={{ paddingLeft: PHONE_TEXT_INSET }}
              className={CONTROL_CLASS}
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder={registrationPhonePlaceholder(field.config.placeholder)}
              maxLength={14}
              value={asString(value)}
              onChange={(event) =>
                onChange(field.key, normalizeRegistrationPhoneInput(event.target.value))
              }
            />
          </div>
        );
      }
      return (
        <Input
          {...shared}
          className={CONTROL_CLASS}
          type={entry.renderer.inputType ?? "text"}
          autoComplete={entry.renderer.autoComplete}
          placeholder={field.config.placeholder}
          maxLength={field.config.maxLength}
          pattern={field.config.pattern}
          value={asString(value)}
          onChange={(event) => onChange(field.key, event.target.value)}
        />
      );
  }
}

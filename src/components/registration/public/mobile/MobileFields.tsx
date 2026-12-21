// Mobile renderer for the organizer-built registration fields.
//
// Registry-driven exactly like the desktop `RegistrationFormRenderer`: field
// visibility comes from `visibleFields`, required-ness from `isFieldRequired`
// and the control choice from the field registry. Only the presentation (the
// card-per-field layout from the approved mobile reference) differs.

import { useId } from "react";

import { getFieldEntry, type NormalizedField } from "@/lib/registration/fieldRegistry";
import type { FieldOption, FieldValue } from "@/lib/registration/fieldTypes";
import {
  isFieldRequired,
  visibleFields,
  type RegistrationAnswers,
} from "@/lib/registration/validation";

export interface MobileFieldsProps {
  fields: readonly NormalizedField[];
  answers: RegistrationAnswers;
  onChange: (key: string, value: FieldValue) => void;
  errors?: Readonly<Record<string, string>>;
  disabled?: boolean;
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

function optionsOf(field: NormalizedField): readonly FieldOption[] {
  return field.config.options ?? [];
}

export function MobileFields({
  fields,
  answers,
  onChange,
  errors,
  disabled = false,
}: MobileFieldsProps) {
  const prefix = useId();
  const visible = visibleFields(fields, answers);

  return (
    <>
      {visible.map((field) => {
        const entry = getFieldEntry(field.type, field.key);
        const control = entry.renderer.control;
        const controlId = `${prefix}-${field.key}`;
        const required = isFieldRequired(field, answers);
        const error = errors?.[field.key];
        const value = answers[field.key];

        if (control === "heading") {
          return (
            <p className="rm-group-label" key={field.key}>
              {field.label}
            </p>
          );
        }

        const describedBy =
          [field.helpText ? `${controlId}-help` : null, error ? `${controlId}-error` : null]
            .filter(Boolean)
            .join(" ") || undefined;

        let input;
        if (control === "textarea") {
          input = (
            <textarea
              id={controlId}
              className="rm-textarea"
              value={asString(value)}
              disabled={disabled}
              aria-describedby={describedBy}
              aria-invalid={error ? true : undefined}
              placeholder={field.config.placeholder ?? ""}
              onChange={(event) => onChange(field.key, event.target.value)}
            />
          );
        } else if (control === "select" || control === "combobox") {
          input = (
            <select
              id={controlId}
              className="rm-select"
              value={asString(value)}
              disabled={disabled}
              aria-describedby={describedBy}
              aria-invalid={error ? true : undefined}
              onChange={(event) => onChange(field.key, event.target.value)}
            >
              <option value="">Select an option</option>
              {optionsOf(field).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          );
        } else if (control === "radio") {
          input = (
            <div role="radiogroup" aria-labelledby={`${controlId}-label`}>
              {optionsOf(field).map((option) => (
                <label className="rm-choice-row" key={option.value}>
                  <input
                    type="radio"
                    name={controlId}
                    value={option.value}
                    checked={asString(value) === option.value}
                    disabled={disabled}
                    onChange={() => onChange(field.key, option.value)}
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          );
        } else if (control === "multiselect") {
          const selected = asArray(value);
          input = (
            <div>
              {optionsOf(field).map((option) => (
                <label className="rm-choice-row" key={option.value}>
                  <input
                    type="checkbox"
                    checked={selected.includes(option.value)}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange(
                        field.key,
                        event.target.checked
                          ? [...selected, option.value]
                          : selected.filter((item) => item !== option.value),
                      )
                    }
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          );
        } else if (control === "checkbox" || control === "switch") {
          input = (
            <label className="rm-choice-row">
              <input
                id={controlId}
                type="checkbox"
                checked={value === true}
                disabled={disabled}
                aria-describedby={describedBy}
                onChange={(event) => onChange(field.key, event.target.checked)}
              />
              <span>{field.config.placeholder ?? "Yes"}</span>
            </label>
          );
        } else if (control === "rating") {
          input = (
            <input
              id={controlId}
              className="rm-input"
              type="number"
              inputMode="numeric"
              value={asString(value)}
              disabled={disabled}
              aria-describedby={describedBy}
              aria-invalid={error ? true : undefined}
              onChange={(event) =>
                onChange(field.key, event.target.value === "" ? null : Number(event.target.value))
              }
            />
          );
        } else {
          const inputType = control === "date" ? "date" : (entry.renderer.inputType ?? "text");
          input = (
            <input
              id={controlId}
              className="rm-input"
              type={inputType}
              inputMode={inputType === "tel" ? "tel" : inputType === "email" ? "email" : undefined}
              autoComplete={entry.renderer.autoComplete}
              value={asString(value)}
              disabled={disabled}
              aria-describedby={describedBy}
              aria-invalid={error ? true : undefined}
              placeholder={field.config.placeholder ?? ""}
              onChange={(event) =>
                onChange(
                  field.key,
                  inputType === "number"
                    ? event.target.value === ""
                      ? null
                      : Number(event.target.value)
                    : event.target.value,
                )
              }
            />
          );
        }

        return (
          <div className="rm-field-block" key={field.key} style={{ marginBottom: 10 }}>
            <label className="rm-field-label" id={`${controlId}-label`} htmlFor={controlId}>
              {field.label}{" "}
              {required ? (
                <span className="rm-req">*</span>
              ) : (
                <span className="rm-optional">(optional)</span>
              )}
            </label>
            {input}
            {field.helpText ? (
              <p className="rm-hint" id={`${controlId}-help`}>
                {field.helpText}
              </p>
            ) : null}
            {error ? (
              <p className="rm-error" id={`${controlId}-error`}>
                {error}
              </p>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

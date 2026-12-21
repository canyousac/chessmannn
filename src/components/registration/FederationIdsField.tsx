import { Label } from "@/components/ui/label";
import { SmartIdentifierField } from "@/components/player-lookup/SmartIdentifierField";
import { FEDERATION_IDS, FEDERATION_ID_LABELS } from "@/lib/registration/federationIds";
import type { NormalizedField } from "@/lib/registration/fieldRegistry";
import type { FieldValue } from "@/lib/registration/fieldTypes";
import type { PlayerLookupResult } from "@/lib/player-lookup/types";

export function FederationIdsField({
  field,
  value,
  id,
  disabled,
  errors,
  onChange,
  onSelect,
}: {
  field: NormalizedField;
  value: FieldValue | undefined;
  id: string;
  disabled: boolean;
  errors?: Readonly<Record<string, string>>;
  onChange: (value: FieldValue) => void;
  onSelect: (result: PlayerLookupResult) => void;
}) {
  const ids = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return (
    <div
      role="group"
      aria-label={field.label}
      className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-3"
    >
      {FEDERATION_IDS.map((key) => {
        const inputId = `${id}-${key}`;
        const error = errors?.[`${field.key}.${key}`];
        const current = typeof ids[key] === "string" ? ids[key] : "";
        return (
          <div key={key} className="min-w-0 space-y-1.5">
            <Label htmlFor={inputId}>
              {FEDERATION_ID_LABELS[key]}
              {field.config.requiredIds?.[key] ? " *" : ""}
            </Label>
            {key === "fide_id" ? (
              <SmartIdentifierField
                provider="fide"
                preserveInvalidInput
                required={field.config.requiredIds?.fide_id}
                id={inputId}
                value={current}
                disabled={disabled}
                invalid={Boolean(error)}
                onSelect={onSelect}
                describedBy={error ? `${inputId}-error` : undefined}
                onValueChange={(next) => onChange({ ...ids, [key]: next })}
              />
            ) : (
              <SmartIdentifierField
                provider={key === "aicf_id" ? "aicf" : "ksca"}
                preserveInvalidInput
                id={inputId}
                value={current}
                disabled={disabled}
                invalid={Boolean(error)}
                required={field.config.requiredIds?.[key]}
                describedBy={`${inputId}-help${error ? ` ${inputId}-error` : ""}`}
                onValueChange={(next) => onChange({ ...ids, [key]: next })}
              />
            )}
            <p id={`${inputId}-help`} className="text-muted-foreground type-caption-1">
              {key === "fide_id"
                ? "International FIDE identification number"
                : key === "aicf_id"
                  ? "All India Chess Federation · not verified"
                  : "Karnataka State Chess Association · not verified"}
            </p>
            {error ? (
              <p id={`${inputId}-error`} role="alert" className="text-destructive type-caption-1">
                {error}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

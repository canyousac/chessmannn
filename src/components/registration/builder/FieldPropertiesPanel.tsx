import { Button } from "@/components/ui/button";
import { FEDERATION_IDS, FEDERATION_ID_LABELS } from "@/lib/registration/federationIds";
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
import { editableConfigKeys, isValidFieldKey, type BuilderField } from "@/lib/registration/builder";
import { getFieldEntry } from "@/lib/registration/fieldRegistry";
import type {
  ConditionOperator,
  FieldCondition,
  FieldConditionClause,
  FieldConfig,
  FieldOption,
  RegistrationJson,
} from "@/lib/registration/fieldTypes";

export interface FieldPropertiesPanelProps {
  field: BuilderField | null;
  fields: readonly BuilderField[];
  /** "basic" shows label/required/options only; "advanced" shows the rest. */
  variant?: "all" | "basic" | "advanced";
  onPatch: (patch: Partial<Pick<BuilderField, "label" | "required" | "helpText">>) => void;
  onConfigPatch: (patch: Partial<FieldConfig>) => void;
  onRenameKey: (key: string) => void;
}

const OPERATORS: readonly { value: ConditionOperator; label: string; valueless?: boolean }[] = [
  { value: "equals", label: "equals" },
  { value: "not_equals", label: "does not equal" },
  { value: "contains", label: "contains" },
  { value: "gt", label: "is greater than" },
  { value: "gte", label: "is at least" },
  { value: "lt", label: "is less than" },
  { value: "lte", label: "is at most" },
  { value: "is_empty", label: "is empty", valueless: true },
  { value: "is_not_empty", label: "is answered", valueless: true },
];

function numberOrUndefined(raw: string): number | undefined {
  if (raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

/** Field property editor. Every change is applied immediately in state. */
export function FieldPropertiesPanel({
  field,
  fields,
  variant = "all",
  onPatch,
  onConfigPatch,
  onRenameKey,
}: FieldPropertiesPanelProps) {
  if (!field) {
    return (
      <p className="text-muted-foreground type-subheadline">
        Select a field to edit its properties.
      </p>
    );
  }

  const entry = getFieldEntry(field.type, field.key);
  const editable = editableConfigKeys(field.type);
  const basic = variant !== "advanced";
  const adv = variant !== "basic";
  const shows = (key: string) => adv && editable.includes(key);
  const config = field.config;

  return (
    <div className="space-y-5">
      {basic ? (
        <div className="space-y-2">
          <Label htmlFor="prop-label">Label</Label>
          <Input
            id="prop-label"
            className="min-h-11"
            value={field.label}
            onChange={(event) => onPatch({ label: event.target.value })}
          />
        </div>
      ) : null}

      {basic && entry.editor.supportsRequired ? (
        <div className="flex min-h-11 items-center justify-between gap-4">
          <Label htmlFor="prop-required">Required</Label>
          <Switch
            id="prop-required"
            checked={field.key === "email" ? true : field.required}
            disabled={config.hidden === true || field.key === "email"}
            onCheckedChange={(checked) => onPatch({ required: checked })}
          />
        </div>
      ) : null}

      {variant === "basic" && editable.includes("options") ? (
        <OptionsEditor
          options={config.options ?? []}
          required={entry.editor.requiresOptions}
          onChange={(options) =>
            onConfigPatch({ options: options.length > 0 ? options : undefined })
          }
        />
      ) : null}

      {basic && field.type === "player_federation_ids"
        ? FEDERATION_IDS.map((key) => (
            <div key={key} className="flex min-h-11 items-center justify-between gap-4">
              <Label htmlFor={`required-${key}`}>{FEDERATION_ID_LABELS[key]} required</Label>
              <Switch
                id={`required-${key}`}
                checked={config.requiredIds?.[key] === true}
                onCheckedChange={(checked) =>
                  onConfigPatch({ requiredIds: { ...config.requiredIds, [key]: checked } })
                }
              />
            </div>
          ))
        : null}

      {adv ? (
        <div className="space-y-2">
          <Label htmlFor="prop-key">Field key</Label>
          <Input
            id="prop-key"
            className="min-h-11 font-mono type-caption-1"
            value={field.key}
            disabled={field.system}
            aria-invalid={!isValidFieldKey(field.key) || undefined}
            onChange={(event) => onRenameKey(event.target.value)}
          />
          <p className="text-muted-foreground type-caption-1">
            {field.system
              ? "System fields keep a fixed key so answers map to typed columns."
              : "Lowercase letters, digits and underscores. Used as the answer key."}
          </p>
        </div>
      ) : null}

      {adv ? (
        <div className="space-y-2">
          <Label htmlFor="prop-help">Help text</Label>
          <Textarea
            id="prop-help"
            value={field.helpText ?? ""}
            maxLength={500}
            onChange={(event) => onPatch({ helpText: event.target.value || null })}
          />
        </div>
      ) : null}

      {adv ? (
        <div className="flex min-h-11 items-center justify-between gap-4">
          <Label htmlFor="prop-hidden">Hidden</Label>
          <Switch
            id="prop-hidden"
            checked={config.hidden === true}
            disabled={field.key === "email"}
            onCheckedChange={(checked) => onConfigPatch({ hidden: checked ? true : undefined })}
          />
        </div>
      ) : null}

      {adv && (shows("placeholder") || entry.renderer.control === "checkbox") ? (
        <div className="space-y-2">
          <Label htmlFor="prop-placeholder">
            {entry.renderer.control === "checkbox" ? "Checkbox text" : "Placeholder"}
          </Label>
          <Input
            id="prop-placeholder"
            className="min-h-11"
            value={config.placeholder ?? ""}
            onChange={(event) => onConfigPatch({ placeholder: event.target.value || undefined })}
          />
        </div>
      ) : null}

      {adv && entry.renderer.collectsValue && field.type !== "player_federation_ids" ? (
        <div className="space-y-2">
          <Label htmlFor="prop-default">Default value</Label>
          <Input
            id="prop-default"
            className="min-h-11"
            value={config.defaultValue === undefined ? "" : String(config.defaultValue)}
            placeholder={entry.renderer.control === "switch" ? "true / false" : "Prefilled answer"}
            onChange={(event) =>
              onConfigPatch({
                defaultValue: parseDefault(event.target.value, entry.renderer.control),
              })
            }
          />
        </div>
      ) : null}

      {shows("minLength") || shows("maxLength") ? (
        <div className="grid grid-cols-2 gap-3">
          <NumberProp
            id="prop-minlength"
            label="Min length"
            value={config.minLength}
            onChange={(value) => onConfigPatch({ minLength: value })}
          />
          <NumberProp
            id="prop-maxlength"
            label="Max length"
            value={config.maxLength}
            onChange={(value) => onConfigPatch({ maxLength: value })}
          />
        </div>
      ) : null}

      {shows("pattern") ? (
        <div className="space-y-2">
          <Label htmlFor="prop-pattern">Pattern (regex)</Label>
          <Input
            id="prop-pattern"
            className="min-h-11 font-mono type-caption-1"
            value={config.pattern ?? ""}
            onChange={(event) => onConfigPatch({ pattern: event.target.value || undefined })}
          />
        </div>
      ) : null}

      {shows("min") || shows("max") ? (
        <div className="grid grid-cols-2 gap-3">
          <NumberProp
            id="prop-min"
            label="Minimum"
            value={config.min}
            onChange={(value) => onConfigPatch({ min: value })}
          />
          <NumberProp
            id="prop-max"
            label="Maximum"
            value={config.max}
            onChange={(value) => onConfigPatch({ max: value })}
          />
        </div>
      ) : null}

      {shows("step") ? (
        <NumberProp
          id="prop-step"
          label="Step"
          value={config.step}
          onChange={(value) => onConfigPatch({ step: value })}
        />
      ) : null}

      {shows("integer") ? (
        <div className="flex min-h-11 items-center justify-between gap-4">
          <Label htmlFor="prop-integer">Whole numbers only</Label>
          <Switch
            id="prop-integer"
            checked={config.integer === true}
            onCheckedChange={(checked) => onConfigPatch({ integer: checked ? true : undefined })}
          />
        </div>
      ) : null}

      {shows("minDate") || shows("maxDate") ? (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="prop-mindate">Earliest date</Label>
            <Input
              id="prop-mindate"
              type="date"
              className="min-h-11"
              value={config.minDate ?? ""}
              onChange={(event) => onConfigPatch({ minDate: event.target.value || undefined })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="prop-maxdate">Latest date</Label>
            <Input
              id="prop-maxdate"
              type="date"
              className="min-h-11"
              value={config.maxDate ?? ""}
              onChange={(event) => onConfigPatch({ maxDate: event.target.value || undefined })}
            />
          </div>
        </div>
      ) : null}

      {shows("minSelections") || shows("maxSelections") ? (
        <div className="grid grid-cols-2 gap-3">
          <NumberProp
            id="prop-minsel"
            label="Min selections"
            value={config.minSelections}
            onChange={(value) => onConfigPatch({ minSelections: value })}
          />
          <NumberProp
            id="prop-maxsel"
            label="Max selections"
            value={config.maxSelections}
            onChange={(value) => onConfigPatch({ maxSelections: value })}
          />
        </div>
      ) : null}

      {shows("mustAccept") ? (
        <div className="flex min-h-11 items-center justify-between gap-4">
          <Label htmlFor="prop-mustaccept">Must be accepted</Label>
          <Switch
            id="prop-mustaccept"
            checked={config.mustAccept === true}
            onCheckedChange={(checked) => onConfigPatch({ mustAccept: checked ? true : undefined })}
          />
        </div>
      ) : null}

      {shows("allowedExtensions") ? (
        <div className="space-y-2">
          <Label htmlFor="prop-ext">Allowed file types</Label>
          <Input
            id="prop-ext"
            className="min-h-11"
            placeholder="pdf, png, jpg"
            value={(config.allowedExtensions ?? []).join(", ")}
            onChange={(event) => {
              const list = event.target.value
                .split(",")
                .map((item) => item.trim().replace(/^\./, "").toLowerCase())
                .filter(Boolean);
              onConfigPatch({ allowedExtensions: list.length > 0 ? list : undefined });
            }}
          />
        </div>
      ) : null}

      {shows("maxSizeBytes") ? (
        <NumberProp
          id="prop-maxsize"
          label="Max size (bytes)"
          value={config.maxSizeBytes}
          onChange={(value) => onConfigPatch({ maxSizeBytes: value })}
        />
      ) : null}

      {variant === "all" && editable.includes("options") ? (
        <OptionsEditor
          options={config.options ?? []}
          required={entry.editor.requiresOptions}
          onChange={(options) =>
            onConfigPatch({ options: options.length > 0 ? options : undefined })
          }
        />
      ) : null}

      {adv ? (
        <>
          <ConditionEditor
            title="Visible when"
            condition={config.visibleWhen}
            fields={fields.filter((other) => other.id !== field.id)}
            onChange={(condition) => onConfigPatch({ visibleWhen: condition })}
          />
          <ConditionEditor
            title="Required when"
            condition={config.requiredWhen}
            fields={fields.filter((other) => other.id !== field.id)}
            onChange={(condition) => onConfigPatch({ requiredWhen: condition })}
          />
        </>
      ) : null}
    </div>
  );
}

function parseDefault(raw: string, control: string): RegistrationJson | undefined {
  const value = raw.trim();
  if (value === "") return undefined;
  if (control === "switch" || control === "checkbox") {
    if (value === "true") return true;
    if (value === "false") return false;
    return undefined;
  }
  if (control === "number" || control === "rating") {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : undefined;
  }
  if (control === "multiselect") {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return value;
}

function NumberProp({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        className="min-h-11"
        value={value ?? ""}
        onChange={(event) => onChange(numberOrUndefined(event.target.value))}
      />
    </div>
  );
}

function OptionsEditor({
  options,
  required,
  onChange,
}: {
  options: readonly FieldOption[];
  required: boolean;
  onChange: (options: FieldOption[]) => void;
}) {
  const update = (index: number, patch: Partial<FieldOption>) => {
    onChange(options.map((option, i) => (i === index ? { ...option, ...patch } : option)));
  };
  return (
    <div className="space-y-2">
      <Label>Options</Label>
      <div className="space-y-2">
        {options.map((option, index) => (
          <div key={`${option.value}-${index}`} className="flex items-center gap-2">
            <Input
              className="min-h-11"
              aria-label={`Option ${index + 1} label`}
              value={option.label}
              onChange={(event) => update(index, { label: event.target.value })}
            />
            <Input
              className="min-h-11 w-28 font-mono type-caption-1"
              aria-label={`Option ${index + 1} value`}
              value={option.value}
              onChange={(event) =>
                update(index, { value: event.target.value.trim().replace(/\s+/g, "_") })
              }
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 shrink-0"
              aria-label={`Remove option ${index + 1}`}
              disabled={required && options.length <= 1}
              onClick={() => onChange(options.filter((_, i) => i !== index))}
            >
              ×
            </Button>
          </div>
        ))}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-11"
        onClick={() =>
          onChange([
            ...options,
            { value: `option_${options.length + 1}`, label: `Option ${options.length + 1}` },
          ])
        }
      >
        Add option
      </Button>
    </div>
  );
}

function ConditionEditor({
  title,
  condition,
  fields,
  onChange,
}: {
  title: string;
  condition: FieldCondition | undefined;
  fields: readonly BuilderField[];
  onChange: (condition: FieldCondition | undefined) => void;
}) {
  const isGroup = Boolean(condition && ("all" in condition || "any" in condition));
  const clause: FieldConditionClause | undefined =
    condition && !isGroup ? (condition as FieldConditionClause) : undefined;

  const operator = (clause?.operator ?? "equals") as ConditionOperator;
  const valueless = OPERATORS.find((item) => item.value === operator)?.valueless === true;

  if (isGroup) {
    return (
      <div className="space-y-2 rounded-md border p-3">
        <p className="type-subheadline font-medium">{title}</p>
        <p className="text-muted-foreground type-caption-1">
          This field uses an advanced multi-clause condition. Clear it to edit here.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11"
          onClick={() => onChange(undefined)}
        >
          Clear condition
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-md border p-3">
      <p className="type-subheadline font-medium">{title}</p>
      <Select
        value={clause?.field ?? "__none"}
        onValueChange={(next) => {
          if (next === "__none") {
            onChange(undefined);
            return;
          }
          onChange({ field: next, operator, value: valueless ? undefined : (clause?.value ?? "") });
        }}
      >
        <SelectTrigger className="min-h-11" aria-label={`${title} field`}>
          <SelectValue placeholder="Always" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__none">Always</SelectItem>
          {fields.map((other) => (
            <SelectItem key={other.id} value={other.key}>
              {other.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {clause ? (
        <div className="flex gap-2">
          <Select
            value={operator}
            onValueChange={(next) => {
              const nextValueless =
                OPERATORS.find((item) => item.value === next)?.valueless === true;
              onChange({
                field: clause.field,
                operator: next as ConditionOperator,
                value: nextValueless ? undefined : (clause.value ?? ""),
              });
            }}
          >
            <SelectTrigger className="min-h-11" aria-label={`${title} operator`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {OPERATORS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!valueless ? (
            <Input
              className="min-h-11"
              aria-label={`${title} value`}
              value={
                clause.value === undefined || clause.value === null ? "" : String(clause.value)
              }
              onChange={(event) => {
                const raw = event.target.value;
                const parsed: RegistrationJson =
                  raw === "true" ? true : raw === "false" ? false : raw;
                onChange({ field: clause.field, operator, value: parsed });
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

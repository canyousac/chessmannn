import { useState } from "react";
import { ArrowLeft, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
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
import { CUSTOM_FIELD_TYPES, type CustomFieldInput } from "@/lib/registration/builder";

const SUGGESTIONS = ["School name", "School registration ID", "Grade / Class", "Parent's name"];

/** Lets the organizer name a field the palette does not offer (e.g. "School name"). */
export function CustomFieldForm({
  onBack,
  onAdd,
  backLabel = "All field types",
}: {
  onBack: () => void;
  onAdd: (input: CustomFieldInput) => void;
  backLabel?: string;
}) {
  const [label, setLabel] = useState("");
  const [type, setType] = useState("text");
  const [required, setRequired] = useState(true);
  const valid = label.trim().length > 0;

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) onAdd({ label: label.trim(), type, required });
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="custom-field-name">Field name</Label>
        <Input
          id="custom-field-name"
          autoFocus
          maxLength={200}
          placeholder="e.g. School name"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((suggestion) => (
            <Button
              key={suggestion}
              type="button"
              size="sm"
              variant="secondary"
              className="rounded-full"
              onClick={() => setLabel(suggestion)}
            >
              {suggestion}
            </Button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="custom-field-type">Answer type</Label>
        <Select value={type} onValueChange={setType}>
          <SelectTrigger id="custom-field-type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {CUSTOM_FIELD_TYPES.map((option) => (
              <SelectItem key={option.type} value={option.type}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {CUSTOM_FIELD_TYPES.find((option) => option.type === type)?.hasChoices ? (
          <p className="text-muted-foreground type-caption-1">
            You can edit the choices in the form editor after adding the field.
          </p>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="custom-field-required">Required</Label>
        <Switch id="custom-field-required" checked={required} onCheckedChange={setRequired} />
      </div>

      <div className="flex justify-between gap-2">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ArrowLeft className="size-4" /> {backLabel}
        </Button>
        <Button type="submit" disabled={!valid}>
          <Plus className="size-4" /> Add field
        </Button>
      </div>
    </form>
  );
}

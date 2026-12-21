// Wizard-only simple field list: a plain list of the questions players answer,
// plus a dropdown of ready-made fields. All state operations reuse the existing
// pure builder helpers, so the produced fields are identical to the full builder.

import { useState } from "react";
import { PencilLine, Plus, X } from "lucide-react";

import { CustomFieldForm } from "@/components/registration/builder/CustomFieldForm";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  addCustomField,
  canDeleteField,
  createBuilderField,
  removeField,
  type BuilderField,
} from "@/lib/registration/builder";
import { cn } from "@/lib/utils";

interface CatalogEntry {
  key: string;
  label: string;
  type: string;
  required?: boolean;
}

/** Ready-made questions, named the way organizers talk about them. */
const QUICK_FIELD_CATALOG: readonly CatalogEntry[] = [
  { key: "full_name", label: "Full name", type: "text", required: true },
  { key: "phone", label: "Phone", type: "phone", required: true },
  { key: "email", label: "Email", type: "email" },
  { key: "dob", label: "Date of birth", type: "date" },
  { key: "rating", label: "Rating", type: "rating" },
  { key: "fide_id", label: "FIDE ID", type: "text" },
  { key: "federation", label: "Federation", type: "federation" },
  { key: "guardian_name", label: "Guardian name", type: "text" },
  { key: "guardian_phone", label: "Guardian phone", type: "phone" },
  { key: "club", label: "Club / academy", type: "text" },
  { key: "school", label: "School", type: "text" },
  { key: "notes", label: "Notes", type: "textarea" },
];

export interface QuickFieldListProps {
  fields: readonly BuilderField[];
  onChange: (fields: readonly BuilderField[]) => void;
}

export function QuickFieldList({ fields, onChange }: QuickFieldListProps) {
  const usedKeys = new Set(fields.map((field) => field.key));
  const [customOpen, setCustomOpen] = useState(false);

  const add = (entry: CatalogEntry) => {
    const created = createBuilderField(entry.type, fields, {
      key: entry.key,
      label: entry.label,
      required: entry.required ?? false,
    });
    onChange([...fields, created]);
  };

  const menu = (trigger: React.ReactNode) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-64 overflow-y-auto">
        {QUICK_FIELD_CATALOG.map((entry) => {
          const added = usedKeys.has(entry.key);
          return (
            <DropdownMenuItem
              key={entry.key}
              disabled={added}
              onSelect={(event) => {
                event.preventDefault();
                if (!added) add(entry);
              }}
              className={cn("justify-between", added ? "opacity-50" : "")}
            >
              {entry.label}
              {added ? <span className="type-caption-2 text-text-muted">Added</span> : null}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setCustomOpen(true)} className="font-medium">
          <PencilLine className="size-4" />
          Custom field…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const customDialog = (
    <Dialog open={customOpen} onOpenChange={setCustomOpen}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Add custom field</DialogTitle>
        </DialogHeader>
        {customOpen ? (
          <CustomFieldForm
            backLabel="Cancel"
            onBack={() => setCustomOpen(false)}
            onAdd={(input) => {
              onChange(addCustomField(fields, input).fields);
              setCustomOpen(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );

  if (fields.length === 0) {
    return (
      <>
        {menu(
          <button
            type="button"
            className="group flex w-full flex-col items-center gap-3 rounded-block border border-dashed border-border px-4 py-8 text-center type-footnote text-text-secondary transition-colors hover:border-primary hover:text-primary"
          >
            <span className="grid size-9 place-items-center rounded-full bg-control text-text-secondary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
              <Plus className="size-4.5" />
            </span>
            No fields yet — click to add one.
          </button>,
        )}
        {customDialog}
      </>
    );
  }

  return (
    <div className="space-y-2">
      <ul className="space-y-2" aria-label="Form fields">
        {fields.map((field) => (
          <li
            key={field.id}
            className="flex items-center gap-2 rounded-block border border-border bg-surface-0 px-3 py-2.5"
          >
            <span className="min-w-0 flex-1 truncate text-[0.875rem] font-medium">
              {field.label}
            </span>
            {field.required ? (
              <span className="type-caption-2 text-text-muted">Required</span>
            ) : null}
            {!canDeleteField(field) ? (
              <span className="type-caption-2 text-text-muted">System</span>
            ) : (
              <button
                type="button"
                aria-label={`Remove ${field.label}`}
                onClick={() => onChange(removeField(fields, field.id))}
                className="grid size-7 shrink-0 place-items-center rounded-full text-text-muted transition-colors hover:bg-control hover:text-text-primary"
              >
                <X className="size-3.5" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {menu(
        <Button type="button" variant="outline" size="sm" className="min-h-9">
          <Plus className="mr-1.5 size-3.5" /> Add field
        </Button>,
      )}
      {customDialog}
    </div>
  );
}

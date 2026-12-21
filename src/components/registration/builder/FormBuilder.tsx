import { useState } from "react";
import { Plus } from "lucide-react";

import { BuilderCanvas } from "@/components/registration/builder/BuilderCanvas";
import { CustomFieldForm } from "@/components/registration/builder/CustomFieldForm";
import { FieldPalette } from "@/components/registration/builder/FieldPalette";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import "@/components/feedback/feedback.css";
import {
  CUSTOM_PRESET,
  addCustomField,
  addField,
  duplicateField,
  moveField,
  removeField,
  renameFieldKey,
  reorderFields,
  updateField,
  updateFieldConfig,
  type BuilderField,
  type BuilderIssue,
} from "@/lib/registration/builder";
import type { FieldConfig } from "@/lib/registration/fieldTypes";

export interface FormBuilderProps {
  fields: readonly BuilderField[];
  issues?: readonly BuilderIssue[];
  onChange: (fields: readonly BuilderField[]) => void;
}

/**
 * Registration fields share the feedback builder's question presentation.
 * Field behavior remains in the existing registration engine.
 */
export function FormBuilder({ fields, issues = [], onChange }: FormBuilderProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [openPalette, setOpenPalette] = useState(false);
  const [customStep, setCustomStep] = useState(false);

  const handleAdd = (type: string) => {
    if (type === CUSTOM_PRESET) {
      setCustomStep(true);
      return;
    }
    const result = addField(fields, type);
    onChange(result.fields);
    setExpandedId(result.added.id);
    setOpenPalette(false);
  };

  const handleDelete = (id: string) => {
    onChange(removeField(fields, id));
    if (expandedId === id) setExpandedId(null);
  };

  return (
    <div className="feedback-editor registration-form-builder">
      <section className="feedback-editor-section" aria-labelledby="registration-questions-heading">
        <div className="feedback-heading-row">
          <h3 id="registration-questions-heading">
            Questions{" "}
            <span className="text-base font-normal text-muted-foreground">{fields.length}</span>
          </h3>
        </div>

        <BuilderCanvas
          fields={fields}
          expandedId={expandedId}
          issues={issues}
          onToggle={(id) => setExpandedId((current) => (current === id ? null : id))}
          onPatch={(id, patch) => onChange(updateField(fields, id, patch))}
          onConfigPatch={(id, patch: Partial<FieldConfig>) =>
            onChange(updateFieldConfig(fields, id, patch))
          }
          onRenameKey={(id, key) => onChange(renameFieldKey(fields, id, key))}
          onDuplicate={(id) => {
            const result = duplicateField(fields, id);
            onChange(result.fields);
            setExpandedId(result.added.id);
          }}
          onDelete={handleDelete}
          onMove={(id, delta) => onChange(moveField(fields, id, delta))}
          onReorder={(from, to) => onChange(reorderFields(fields, from, to))}
        />

        <Button
          type="button"
          variant="outline"
          className="feedback-add-block"
          onClick={() => setOpenPalette(true)}
        >
          <Plus className="size-5" /> Add field
        </Button>
      </section>
      <Dialog
        open={openPalette}
        onOpenChange={(open) => {
          setOpenPalette(open);
          if (!open) setCustomStep(false);
        }}
      >
        <DialogContent
          className="feedback-block-dialog max-h-[85dvh] overflow-y-auto"
          aria-describedby={undefined}
        >
          <DialogHeader>
            <DialogTitle>{customStep ? "Add custom field" : "Choose field type"}</DialogTitle>
          </DialogHeader>
          {customStep ? (
            <CustomFieldForm
              onBack={() => setCustomStep(false)}
              onAdd={(input) => {
                const result = addCustomField(fields, input);
                onChange(result.fields);
                setExpandedId(result.added.id);
                setCustomStep(false);
                setOpenPalette(false);
              }}
            />
          ) : (
            <FieldPalette onAdd={handleAdd} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

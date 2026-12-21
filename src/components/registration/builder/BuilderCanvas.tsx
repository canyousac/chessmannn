import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Copy,
  Lock,
  MoreHorizontal,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";

import { FieldPropertiesPanel } from "@/components/registration/builder/FieldPropertiesPanel";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { builderFieldIcon } from "./fieldIcons";
import { canDeleteField, type BuilderField, type BuilderIssue } from "@/lib/registration/builder";
import { getFieldEntry } from "@/lib/registration/fieldRegistry";
import type { FieldConfig } from "@/lib/registration/fieldTypes";
import { cn } from "@/lib/utils";

export interface BuilderCanvasProps {
  fields: readonly BuilderField[];
  expandedId: string | null;
  issues?: readonly BuilderIssue[];
  onToggle: (id: string) => void;
  onPatch: (
    id: string,
    patch: Partial<Pick<BuilderField, "label" | "required" | "helpText">>,
  ) => void;
  onConfigPatch: (id: string, patch: Partial<FieldConfig>) => void;
  onRenameKey: (id: string, key: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onMove: (id: string, delta: number) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
}

/**
 * Expandable field rows. Reordering works three ways so it stays usable on
 * touch and with a keyboard: drag-and-drop, the move buttons, and Alt+Arrow.
 */
export function BuilderCanvas({
  fields,
  expandedId,
  issues = [],
  onToggle,
  onPatch,
  onConfigPatch,
  onRenameKey,
  onDuplicate,
  onDelete,
  onMove,
  onReorder,
}: BuilderCanvasProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  if (fields.length === 0) {
    return <div className="feedback-empty">No questions yet</div>;
  }

  return (
    <ol className="space-y-2" aria-label="Form fields">
      {fields.map((field, index) => {
        const entry = getFieldEntry(field.type, field.key);
        const Icon = builderFieldIcon(field);
        const fieldIssues = issues.filter((issue) => issue.fieldId === field.id);
        const expanded = field.id === expandedId;
        return (
          <li
            key={field.id}
            draggable
            onDragStart={(event) => {
              setDragIndex(index);
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", String(index));
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setOverIndex(index);
            }}
            onDrop={(event) => {
              event.preventDefault();
              const from = dragIndex ?? Number(event.dataTransfer.getData("text/plain"));
              if (Number.isInteger(from) && from !== index) onReorder(from, index);
              setDragIndex(null);
              setOverIndex(null);
            }}
            onDragEnd={() => {
              setDragIndex(null);
              setOverIndex(null);
            }}
            onKeyDown={(event) => {
              if (!event.altKey) return;
              if (event.key === "ArrowUp") {
                event.preventDefault();
                onMove(field.id, -1);
              }
              if (event.key === "ArrowDown") {
                event.preventDefault();
                onMove(field.id, 1);
              }
            }}
            className={cn(
              "feedback-question-block transition-colors",
              expanded && "is-open",
              overIndex === index && dragIndex !== null && dragIndex !== index
                ? "border-primary"
                : "",
              fieldIssues.length > 0 ? "border-destructive" : "",
            )}
          >
            <div className="feedback-question-header">
              <Button
                type="button"
                variant="ghost"
                aria-expanded={expanded}
                aria-controls={`registration-editor-${field.id}`}
                onClick={() => {
                  setAdvancedOpen(false);
                  onToggle(field.id);
                }}
                className="feedback-question-toggle"
              >
                <span className="feedback-question-number">{index + 1}</span>
                <Icon
                  className="size-5 shrink-0 text-muted-foreground"
                  aria-label={entry.editor.paletteLabel}
                />
                <span className="truncate">{field.label || "Untitled question"}</span>
                {field.system && (
                  <Lock
                    className="size-3 shrink-0 text-muted-foreground"
                    aria-label="System field"
                  />
                )}
                {field.config.hidden && (
                  <span className="text-muted-foreground type-caption-2">Hidden</span>
                )}
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "ml-auto text-muted-foreground size-4 shrink-0 transition-transform",
                    !expanded && "-rotate-90",
                  )}
                />
              </Button>

              {entry.editor.supportsRequired && (
                <Button
                  type="button"
                  variant="ghost"
                  aria-pressed={field.required}
                  aria-label={`Required: ${field.label}`}
                  title={field.required ? "Required" : "Optional"}
                  disabled={field.config.hidden === true}
                  onClick={() => onPatch(field.id, { required: !field.required })}
                  className={cn("feedback-required-badge", field.required && "is-required")}
                >
                  {field.required ? "Required" : "Optional"}
                </Button>
              )}

              <div className="feedback-question-tools">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Move ${field.label} up`}
                  title="Move field up"
                  disabled={index === 0}
                  onClick={() => onMove(field.id, -1)}
                >
                  <ArrowUp className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Move ${field.label} down`}
                  title="Move field down"
                  disabled={index === fields.length - 1}
                  onClick={() => onMove(field.id, 1)}
                >
                  <ArrowDown className="size-4" />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`More actions for ${field.label}`}
                      title="More actions"
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => onDuplicate(field.id)}>
                      <Copy className="size-4" />
                      Duplicate field
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!canDeleteField(field)}
                      onSelect={() => onDelete(field.id)}
                      className="text-destructive"
                    >
                      <Trash2 className="size-4" />
                      Remove field
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            {fieldIssues.length > 0 ? (
              <ul className="text-destructive px-4 pb-2 type-caption-1">
                {fieldIssues.map((issue) => (
                  <li key={issue.message}>{issue.message}</li>
                ))}
              </ul>
            ) : null}

            {expanded ? (
              <div
                id={`registration-editor-${field.id}`}
                className="feedback-question-editor space-y-4"
              >
                <FieldPropertiesPanel
                  variant="basic"
                  field={field}
                  fields={fields}
                  onPatch={(patch) => onPatch(field.id, patch)}
                  onConfigPatch={(patch) => onConfigPatch(field.id, patch)}
                  onRenameKey={(key) => onRenameKey(field.id, key)}
                />

                <div>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-expanded={advancedOpen}
                    onClick={() => setAdvancedOpen((value) => !value)}
                    className="min-h-11 justify-start gap-2 px-0 text-muted-foreground type-caption-1"
                  >
                    <SlidersHorizontal className="size-4" />
                    Advanced settings
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "text-muted-foreground size-4 transition-transform",
                        advancedOpen ? "rotate-180" : "",
                      )}
                    />
                  </Button>
                  {advancedOpen ? (
                    <div className="space-y-5 pt-3">
                      <FieldPropertiesPanel
                        variant="advanced"
                        field={field}
                        fields={fields}
                        onPatch={(patch) => onPatch(field.id, patch)}
                        onConfigPatch={(patch) => onConfigPatch(field.id, patch)}
                        onRenameKey={(key) => onRenameKey(field.id, key)}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="min-h-11"
                          onClick={() => onDuplicate(field.id)}
                        >
                          <Copy className="mr-2 size-4" /> Duplicate field
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="text-destructive min-h-11"
                          disabled={!canDeleteField(field)}
                          title={canDeleteField(field) ? undefined : "The name field is required"}
                          onClick={() => onDelete(field.id)}
                        >
                          <Trash2 className="mr-2 size-4" /> Remove field
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

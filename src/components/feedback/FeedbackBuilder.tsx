// Organizer feedback form builder.
//
// Layout and interactions are adapted from FormsLab's SurveyCreator
// (https://github.com/Ryczko/FormsLab), MIT License, Copyright (c) 2022
// Konrad Ryczko: inline title, template picker, display options and preview
// in the header; compact collapsible question blocks; an "Add new block"
// type picker. Only patterns are reused — branding stays ChessManager.

import { useState, type ComponentType, type ReactNode } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Heading,
  ListChecks,
  ListFilter,
  Plus,
  Smile,
  SlidersHorizontal,
  Star,
  ToggleLeft,
  Trash2,
  Type,
  X,
  CircleDot,
  Copy,
  MoreHorizontal,
  PanelsTopLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PublicFeedbackForm } from "./PublicFeedbackForm";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import "./feedback.css";
import {
  FEEDBACK_BLOCK_KINDS,
  FEEDBACK_BLOCK_LABELS,
  blockKindOf,
  changeFieldKind,
  defaultConfigFor,
  isAnswerableType,
  newFieldKey,
  storedTypeOf,
  type FeedbackBlockKind,
  type FeedbackDisplayOptions,
  type FeedbackField,
  type FeedbackFieldConfig,
  type FeedbackFormSettings,
} from "@/lib/feedback/fields";
import {
  FEEDBACK_TEMPLATES,
  getFeedbackTemplate,
  type FeedbackTemplateId,
} from "@/lib/feedback/templates";

export interface FeedbackBuilderValue {
  settings: FeedbackFormSettings;
  fields: FeedbackField[];
  displayOptions: FeedbackDisplayOptions;
}

interface FeedbackBuilderProps {
  value: FeedbackBuilderValue;
  onChange: (next: FeedbackBuilderValue) => void;
  onPreview?: () => void;
  /** True when the draft has unsaved edits (templates warn before replacing). */
  dirty?: boolean;
  settingsActions?: ReactNode;
}

const BLOCK_ICONS: Record<FeedbackBlockKind, ComponentType<{ className?: string }>> = {
  short_text: Type,
  single_choice: CircleDot,
  rating: Star,
  emoji: Smile,
  long_text: AlignLeft,
  multiple_choice: ListChecks,
  dropdown: ListFilter,
  yes_no: ToggleLeft,
  section_heading: Heading,
};

function newBlock(kind: FeedbackBlockKind): FeedbackField {
  return {
    key: newFieldKey(),
    label: "",
    type: storedTypeOf(kind),
    required: kind !== "section_heading",
    config: defaultConfigFor(kind),
  };
}

/* ------------------------------------------------------------------------ */

function ListEditor({
  values,
  onChange,
  emoji = false,
}: {
  values: string[];
  onChange: (next: string[]) => void;
  emoji?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= values.length) return;
    const next = values.slice();
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };
  const add = () => {
    const v = draft.trim();
    if (!v || values.includes(v)) return;
    onChange([...values, v]);
    setDraft("");
  };

  if (emoji) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {values.map((value, index) => (
            <div
              key={`${value}-${index}`}
              className="group relative flex h-12 w-12 items-center justify-center rounded-lg border border-border text-2xl"
            >
              {value}
              <button
                type="button"
                aria-label={`Remove ${value}`}
                onClick={() => onChange(values.filter((_, i) => i !== index))}
                className="absolute -right-1.5 -top-1.5 rounded-full border border-border bg-background p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
        {values.length < 8 && (
          <div className="flex gap-2">
            <Input
              value={draft}
              maxLength={8}
              placeholder="Paste an emoji"
              aria-label="New emoji"
              className="h-9 w-36"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                }
              }}
            />
            <Button type="button" size="sm" variant="outline" onClick={add}>
              Add emoji
            </Button>
          </div>
        )}
        <p className="text-xs text-muted-foreground">Between 2 and 8 emojis.</p>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {values.map((value, index) => (
        <div key={index} className="flex items-center gap-1">
          <Input
            value={value}
            maxLength={200}
            aria-label={`Option ${index + 1}`}
            className="h-9"
            onChange={(e) => {
              const next = values.slice();
              next[index] = e.target.value;
              onChange(next);
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            aria-label={`Move option ${index + 1} up`}
            disabled={index === 0}
            onClick={() => move(index, -1)}
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            aria-label={`Remove option ${index + 1}`}
            onClick={() => onChange(values.filter((_, i) => i !== index))}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-8 px-2 text-primary"
        onClick={() => onChange([...values, `Option ${values.length + 1}`])}
      >
        <Plus className="mr-1 h-3.5 w-3.5" /> Add option
      </Button>
    </div>
  );
}

/* ------------------------------------------------------------------------ */

interface QuestionBlockProps {
  field: FeedbackField;
  index: number;
  total: number;
  expanded: boolean;
  onToggle: () => void;
  onChange: (next: FeedbackField) => void;
  onMove: (delta: -1 | 1) => void;
  onDelete: () => void;
  onDuplicate: () => void;
}

function QuestionBlock({
  field,
  index,
  total,
  expanded,
  onToggle,
  onChange,
  onMove,
  onDelete,
  onDuplicate,
}: QuestionBlockProps) {
  const kind = blockKindOf(field);
  const Icon = BLOCK_ICONS[kind];
  const patchConfig = (patch: Partial<FeedbackFieldConfig>) =>
    onChange({ ...field, config: { ...field.config, ...patch } });
  const answerable = isAnswerableType(field.type);

  return (
    <div
      className={cn("feedback-question-block", expanded && "is-open")}
      data-testid="feedback-block"
      data-kind={kind}
    >
      <div className="feedback-question-header">
        <Button
          type="button"
          variant="ghost"
          className="feedback-question-toggle"
          aria-expanded={expanded}
          aria-controls={`editor-${field.key}`}
          aria-label={expanded ? "Collapse question" : "Expand question"}
          onClick={onToggle}
        >
          <span className="feedback-question-number">{index + 1}</span>
          <Icon className="size-5 shrink-0 text-muted-foreground" />
          <span className="truncate">
            {field.label.trim() || (answerable ? "Untitled question" : "Untitled heading")}
          </span>
          <ChevronDown
            className={cn(
              "ml-auto size-4 shrink-0 transition-transform",
              !expanded && "-rotate-90",
            )}
          />
        </Button>
        {answerable && (
          <Button
            type="button"
            variant="ghost"
            aria-pressed={field.required}
            aria-label="Required"
            title={field.required ? "Required" : "Optional"}
            onClick={() => onChange({ ...field, required: !field.required })}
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
            aria-label="Move question up"
            title="Move question up"
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            <ArrowUp className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Move question down"
            title="Move question down"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
          >
            <ArrowDown className="size-4" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`More actions for question ${index + 1}`}
                title="More actions"
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onDuplicate}>
                <Copy className="size-4" />
                Duplicate
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onDelete} className="text-destructive">
                <Trash2 className="size-4" />
                Delete question
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {expanded && (
        <div id={`editor-${field.key}`} className="feedback-question-editor space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor={`label-${field.key}`}>{answerable ? "Question" : "Heading"}</Label>
            <Input
              id={`label-${field.key}`}
              value={field.label}
              maxLength={300}
              aria-label={`Question ${index + 1}`}
              onChange={(event) => onChange({ ...field, label: event.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Question type</Label>
            <Select
              value={kind}
              onValueChange={(v) => {
                onChange(changeFieldKind(field, v as FeedbackBlockKind));
              }}
            >
              <SelectTrigger className="h-9 w-48" aria-label="Question type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(BLOCK_ICONS) as FeedbackBlockKind[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {FEEDBACK_BLOCK_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {(kind === "single_choice" || kind === "multiple_choice" || kind === "dropdown") && (
            <ListEditor
              values={field.config.options ?? []}
              onChange={(options) => patchConfig({ options })}
            />
          )}
          {kind === "emoji" && (
            <ListEditor
              emoji
              values={field.config.options ?? []}
              onChange={(options) => patchConfig({ options })}
            />
          )}
          {kind === "rating" && (
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Scale</Label>
                <Select
                  value={String(field.config.scale ?? 5)}
                  onValueChange={(v) => patchConfig({ scale: Number(v) })}
                >
                  <SelectTrigger className="h-9 w-24" aria-label="Rating scale">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        1 – {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Style</Label>
                <Select
                  value={field.config.display === "numbers" ? "numbers" : "stars"}
                  onValueChange={(v) => patchConfig({ display: v as "stars" | "numbers" })}
                >
                  <SelectTrigger className="h-9 w-28" aria-label="Rating style">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="stars">Stars</SelectItem>
                    <SelectItem value="numbers">Numbers</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-32 flex-1 space-y-1">
                <Label className="text-xs" htmlFor={`min-${field.key}`}>
                  Low label
                </Label>
                <Input
                  id={`min-${field.key}`}
                  className="h-9"
                  value={field.config.minLabel ?? ""}
                  maxLength={60}
                  placeholder="Poor"
                  onChange={(e) => patchConfig({ minLabel: e.target.value })}
                />
              </div>
              <div className="min-w-32 flex-1 space-y-1">
                <Label className="text-xs" htmlFor={`max-${field.key}`}>
                  High label
                </Label>
                <Input
                  id={`max-${field.key}`}
                  className="h-9"
                  value={field.config.maxLabel ?? ""}
                  maxLength={60}
                  placeholder="Excellent"
                  onChange={(e) => patchConfig({ maxLabel: e.target.value })}
                />
              </div>
            </div>
          )}

          <details className="group rounded-md">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
              <SlidersHorizontal className="h-3.5 w-3.5" /> Advanced settings
              <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">Question type</Label>
                <Select
                  value={kind}
                  onValueChange={(v) => onChange(changeFieldKind(field, v as FeedbackBlockKind))}
                >
                  <SelectTrigger className="h-9" aria-label="Question type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FEEDBACK_BLOCK_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {FEEDBACK_BLOCK_LABELS[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {answerable && (
                <div className="space-y-1">
                  <Label className="text-xs" htmlFor={`help-${field.key}`}>
                    Help text
                  </Label>
                  <Input
                    id={`help-${field.key}`}
                    className="h-9"
                    value={field.helpText ?? ""}
                    maxLength={500}
                    placeholder="Optional hint under the question"
                    onChange={(e) => onChange({ ...field, helpText: e.target.value })}
                  />
                </div>
              )}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Changing the type keeps compatible options and resets the rest.
            </p>
          </details>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------ */

export function FeedbackBuilder({
  value,
  onChange,
  dirty = false,
  settingsActions,
}: FeedbackBuilderProps) {
  const { settings, fields, displayOptions } = value;
  const [expanded, setExpanded] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState<FeedbackTemplateId | null>(null);
  const [side, setSide] = useState<"edit" | "preview">("edit");
  // Phones keep the editor only: the Edit/Preview switch is not rendered and
  // the side is pinned to "edit" so a stale "preview" can never hide the form.
  const isMobile = useIsMobile();
  const update = (patch: Partial<FeedbackBuilderValue>) => onChange({ ...value, ...patch });
  const setSettings = (patch: Partial<FeedbackFormSettings>) =>
    update({ settings: { ...settings, ...patch } });
  const setDisplay = (patch: Partial<FeedbackDisplayOptions>) =>
    update({ displayOptions: { ...displayOptions, ...patch } });
  const moveField = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= fields.length) return;
    const list = fields.slice();
    [list[index], list[target]] = [list[target], list[index]];
    update({ fields: list });
  };
  const addBlock = (kind: FeedbackBlockKind) => {
    const block = newBlock(kind);
    update({ fields: [...fields, block] });
    setExpanded(block.key);
    setPickerOpen(false);
  };
  const applyTemplate = (id: FeedbackTemplateId) => {
    const template = getFeedbackTemplate(id);
    onChange({
      ...value,
      settings: { ...settings, title: template.title },
      fields: template.fields(),
    });
    setExpanded(null);
    setPendingTemplate(null);
    setTemplatesOpen(false);
  };
  return (
    <div className="feedback-builder-layout" data-side={isMobile ? "edit" : side}>
      {!isMobile && (
        <div className="feedback-view-switch" role="group" aria-label="Feedback view">
          <Button
            type="button"
            variant="ghost"
            aria-pressed={side === "edit"}
            onClick={() => setSide("edit")}
          >
            Edit
          </Button>
          <Button
            type="button"
            variant="ghost"
            aria-pressed={side === "preview"}
            onClick={() => setSide("preview")}
          >
            Preview
          </Button>
        </div>
      )}
      <div className="feedback-editor">
        <section className="feedback-editor-section" aria-labelledby="feedback-form-heading">
          <div className="feedback-heading-row">
            <h3 id="feedback-form-heading">Form</h3>
            <Popover open={templatesOpen} onOpenChange={setTemplatesOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="secondary"
                  aria-label="Templates"
                  className="feedback-template-trigger"
                >
                  <PanelsTopLeft className="size-4" />
                  Use a template
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="feedback-template-menu">
                {FEEDBACK_TEMPLATES.map((template) => (
                  <Button
                    key={template.id}
                    type="button"
                    variant="ghost"
                    onClick={() =>
                      fields.length > 0 && dirty
                        ? setPendingTemplate(template.id)
                        : applyTemplate(template.id)
                    }
                  >
                    {template.name}
                  </Button>
                ))}
              </PopoverContent>
            </Popover>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="feedback-title">Title</Label>
            <Input
              id="feedback-title"
              aria-label="Form title"
              className="feedback-title-input"
              value={settings.title}
              maxLength={120}
              onChange={(event) => setSettings({ title: event.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="feedback-description">
              Description <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea
              id="feedback-description"
              rows={2}
              value={settings.description ?? ""}
              maxLength={2000}
              onChange={(event) => setSettings({ description: event.target.value })}
              placeholder="Tell participants what this feedback is used for."
            />
          </div>
        </section>
        <section className="feedback-editor-section" aria-labelledby="feedback-questions-heading">
          <div className="feedback-heading-row">
            <h3 id="feedback-questions-heading">
              Questions{" "}
              <span className="text-base font-normal text-muted-foreground">{fields.length}</span>
            </h3>
          </div>
          <div className="space-y-2">
            {fields.map((field, index) => (
              <QuestionBlock
                key={field.key}
                field={field}
                index={index}
                total={fields.length}
                expanded={expanded === field.key}
                onToggle={() =>
                  setExpanded((current) => (current === field.key ? null : field.key))
                }
                onChange={(next) =>
                  update({ fields: fields.map((item, i) => (i === index ? next : item)) })
                }
                onMove={(delta) => moveField(index, delta)}
                onDelete={() => {
                  update({ fields: fields.filter((_, i) => i !== index) });
                  if (expanded === field.key) setExpanded(null);
                }}
                onDuplicate={() => {
                  const duplicate = {
                    ...field,
                    key: newFieldKey(),
                    label: field.label ? `${field.label} (copy)` : "",
                    config: {
                      ...field.config,
                      ...(field.config.options ? { options: [...field.config.options] } : {}),
                    },
                  };
                  const list = fields.slice();
                  list.splice(index + 1, 0, duplicate);
                  update({ fields: list });
                  setExpanded(duplicate.key);
                }}
              />
            ))}
          </div>
          {fields.length === 0 && <div className="feedback-empty">No questions yet</div>}
          <Button
            type="button"
            variant="outline"
            aria-label="Add new block"
            className="feedback-add-block"
            onClick={() => setPickerOpen(true)}
          >
            <Plus className="size-5" />
            Add question
          </Button>
        </section>
        <section className="feedback-editor-section" aria-labelledby="feedback-settings-heading">
          <div className="feedback-heading-row">
            <h3 id="feedback-settings-heading">Settings</h3>
          </div>
          <div className="feedback-setting-row">
            <Label htmlFor="opt-title">Display title</Label>
            <Switch
              id="opt-title"
              checked={displayOptions.displayTitle}
              onCheckedChange={(displayTitle) => setDisplay({ displayTitle })}
            />
          </div>
          <div className="feedback-setting-row">
            <Label htmlFor="opt-step">One question per step</Label>
            <Switch
              id="opt-step"
              checked={displayOptions.oneQuestionPerStep}
              onCheckedChange={(oneQuestionPerStep) =>
                setDisplay({ oneQuestionPerStep, hideProgressBar: false })
              }
            />
          </div>
          {displayOptions.oneQuestionPerStep && (
            <div className="feedback-setting-row">
              <Label htmlFor="opt-progress">Hide progress bar</Label>
              <Switch
                id="opt-progress"
                checked={displayOptions.hideProgressBar}
                onCheckedChange={(hideProgressBar) => setDisplay({ hideProgressBar })}
              />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="feedback-thanks">Thank-you message</Label>
            <Input
              id="feedback-thanks"
              value={settings.thankYouMessage ?? ""}
              maxLength={1000}
              onChange={(event) => setSettings({ thankYouMessage: event.target.value })}
              placeholder="Thanks for helping us improve!"
            />
          </div>
          {settingsActions}
        </section>
      </div>
      <aside className="feedback-live-preview" aria-label="Participant preview">
        <PublicFeedbackForm
          preview
          form={{
            token: "0".repeat(32),
            title: settings.title,
            description: settings.description || null,
            thank_you_message: settings.thankYouMessage || null,
            is_anonymous: true,
            fields,
            display_options: displayOptions,
          }}
        />
      </aside>
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="feedback-block-dialog" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>Choose question type</DialogTitle>
          </DialogHeader>
          <div className="feedback-type-grid">
            {(
              [
                "emoji",
                "rating",
                "short_text",
                "long_text",
                "single_choice",
                "multiple_choice",
                "dropdown",
                "yes_no",
                "section_heading",
              ] as const
            ).map((kind) => {
              const Icon = BLOCK_ICONS[kind];
              return (
                <Button
                  key={kind}
                  type="button"
                  variant="secondary"
                  className="feedback-kind-tile"
                  aria-label={FEEDBACK_BLOCK_LABELS[kind]}
                  onClick={() => addBlock(kind)}
                >
                  <Icon className="size-5" />
                  <span>{FEEDBACK_BLOCK_LABELS[kind]}</span>
                </Button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={pendingTemplate !== null}
        onOpenChange={(open) => !open && setPendingTemplate(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace your current questions?</AlertDialogTitle>
            <AlertDialogDescription>
              You have unsaved changes. Using this template replaces the title and every question.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={() => pendingTemplate && applyTemplate(pendingTemplate)}>
              Replace
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// Participant-facing feedback form. The organizer preview and the public
// /feedback/$token page render through this one component, so both follow the
// same question rendering and display options (adapted from FormsLab's
// SurveyDisplay, MIT License, Copyright (c) 2022 Konrad Ryczko).
// Server-side RPC validation stays authoritative; this only mirrors it.

import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { Star, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  blockKindOf,
  buildSteps,
  feedbackFieldSchema,
  isAnswerableType,
  readDisplayOptions,
  validateFeedbackAnswers,
  type FeedbackField,
} from "@/lib/feedback/fields";
import { submitFeedbackResponse } from "@/services/feedback/publicFeedback.functions";
import {
  appendSuggestion,
  drawSuggestions,
  isImprovementField,
  replaceSuggestion,
  SUGGESTION_CHIP_COUNT,
} from "@/lib/feedback/suggestions";
import { markFeedbackSubmitted, useFeedbackSubmitted } from "@/lib/feedback/submitted";
import type { PublicFeedbackForm as PublicFeedbackFormData } from "@/services/feedback/publicFeedback.functions";

import "./feedback.css";

const CLIENT_TOKEN_KEY = "cm-feedback-client-token";

/** Stable per-browser token for best-effort anonymous dedupe. */
function clientToken(): string {
  const existing = window.localStorage.getItem(CLIENT_TOKEN_KEY);
  if (existing && /^[0-9a-f-]{36}$/.test(existing)) return existing;
  const next = crypto.randomUUID();
  window.localStorage.setItem(CLIENT_TOKEN_KEY, next);
  return next;
}

function RatingInput({
  field,
  value,
  onChange,
}: {
  field: FeedbackField;
  value: number | undefined;
  onChange: (next: number) => void;
}) {
  const scale = field.config.scale ?? 5;
  const numbers = field.config.display === "numbers";
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label={field.label}>
        {Array.from({ length: scale }, (_, i) => i + 1).map((n) => (
          <Button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} of ${scale}`}
            onClick={() => onChange(n)}
            className={cn(
              "rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              numbers
                ? "h-10 min-w-10 border border-border px-2 text-sm font-medium"
                : "p-1 hover:bg-accent",
              numbers && value === n && "border-primary bg-primary text-primary-foreground",
              numbers && value !== n && "hover:bg-accent",
            )}
          >
            {numbers ? (
              n
            ) : (
              <Star
                className={cn(
                  "h-7 w-7",
                  value !== undefined && n <= value
                    ? "fill-primary text-primary"
                    : "text-muted-foreground",
                )}
              />
            )}
          </Button>
        ))}
      </div>
      {(field.config.minLabel || field.config.maxLabel) && (
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{field.config.minLabel}</span>
          <span>{field.config.maxLabel}</span>
        </div>
      )}
    </div>
  );
}

function EmojiInput({
  field,
  value,
  onChange,
}: {
  field: FeedbackField;
  value: string | undefined;
  onChange: (next: string) => void;
}) {
  return (
    <div className="feedback-emoji-row" role="radiogroup" aria-label={field.label}>
      {(field.config.options ?? []).map((emoji) => (
        <Button
          key={emoji}
          type="button"
          role="radio"
          aria-checked={value === emoji}
          aria-label={emoji}
          onClick={() => onChange(emoji)}
          className={cn(
            "feedback-emoji",
            value === emoji ? "feedback-emoji-selected" : "feedback-emoji-unselected",
          )}
        >
          {emoji}
        </Button>
      ))}
    </div>
  );
}

/** One participant-facing question. Shared by every feedback surface. */
export function FeedbackQuestion({
  field,
  value,
  error,
  onChange,
}: {
  field: FeedbackField;
  value: unknown;
  error?: string;
  onChange: (value: unknown) => void;
}) {
  // Chips are drawn after mount: a random pick made during render would differ
  // between the server pass and hydration and force React to rebuild the form.
  const [chips, setChips] = useState<string[]>([]);
  useEffect(() => {
    setChips(drawSuggestions(new Set(), SUGGESTION_CHIP_COUNT));
  }, []);
  if (field.type === "section_heading") {
    return <h2 className="pt-2 text-base font-semibold text-foreground">{field.label}</h2>;
  }
  const kind = blockKindOf(field);
  const id = `answer-${field.key}`;
  return (
    <div
      className={cn("feedback-question space-y-2", kind === "emoji" && "feedback-emoji-question")}
      data-testid={`question-${field.key}`}
    >
      <Label htmlFor={id} className="text-sm font-medium">
        {field.label}
        {field.required && <span className="ml-0.5 text-destructive">*</span>}
      </Label>
      {field.helpText && <p className="text-xs text-muted-foreground">{field.helpText}</p>}

      {kind === "short_text" && (
        <Input
          id={id}
          value={typeof value === "string" ? value : ""}
          maxLength={2000}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {kind === "long_text" && (
        <>
          <Textarea
            id={id}
            rows={4}
            value={typeof value === "string" ? value : ""}
            maxLength={5000}
            onChange={(event) => onChange(event.target.value)}
          />
          {isImprovementField(field) && chips.length > 0 && (
            <div className="feedback-suggestions" role="group" aria-label="Suggestions">
              <p className="feedback-suggestions-label">Tap to add:</p>
              {chips.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="feedback-suggestion-chip"
                  onClick={() => {
                    onChange(appendSuggestion(typeof value === "string" ? value : "", suggestion));
                    setChips((current) => replaceSuggestion(current, suggestion));
                  }}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {kind === "emoji" && (
        <EmojiInput
          field={field}
          value={typeof value === "string" ? value : undefined}
          onChange={onChange}
        />
      )}
      {kind === "single_choice" && (
        <RadioGroup value={typeof value === "string" ? value : ""} onValueChange={onChange}>
          {(field.config.options ?? []).map((option) => (
            <div key={option} className="flex items-center gap-2">
              <RadioGroupItem value={option} id={`${id}-${option}`} />
              <Label htmlFor={`${id}-${option}`} className="font-normal">
                {option}
              </Label>
            </div>
          ))}
        </RadioGroup>
      )}
      {kind === "multiple_choice" && (
        <div className="space-y-2">
          {(field.config.options ?? []).map((option) => {
            const selected = Array.isArray(value) ? (value as string[]) : [];
            return (
              <div key={option} className="flex items-center gap-2">
                <Checkbox
                  id={`${id}-${option}`}
                  checked={selected.includes(option)}
                  onCheckedChange={(next) =>
                    onChange(
                      next ? [...selected, option] : selected.filter((item) => item !== option),
                    )
                  }
                />
                <Label htmlFor={`${id}-${option}`} className="font-normal">
                  {option}
                </Label>
              </div>
            );
          })}
        </div>
      )}
      {kind === "dropdown" && (
        <Select value={typeof value === "string" ? value : ""} onValueChange={onChange}>
          <SelectTrigger id={id}>
            <SelectValue placeholder="Choose…" />
          </SelectTrigger>
          <SelectContent>
            {(field.config.options ?? []).map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {kind === "rating" && (
        <RatingInput
          field={field}
          value={typeof value === "number" ? value : undefined}
          onChange={onChange}
        />
      )}
      {kind === "yes_no" && (
        <div className="flex gap-2">
          {([true, false] as const).map((option) => (
            <Button
              key={String(option)}
              type="button"
              variant={value === option ? "default" : "outline"}
              size="sm"
              onClick={() => onChange(option)}
            >
              {option ? "Yes" : "No"}
            </Button>
          ))}
        </div>
      )}

      {error && (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

interface PublicFeedbackFormProps {
  form: PublicFeedbackFormData;
  /** Organizer preview: validates locally but never submits. */
  preview?: boolean;
  onClose?: () => void;
  /** Called once a real (non-preview) submission is confirmed. */
  onSubmitted?: () => void;
}

export function PublicFeedbackForm({
  form,
  preview = false,
  onClose,
  onSubmitted,
}: PublicFeedbackFormProps) {
  const fields = useMemo(() => {
    if (preview) return form.fields;
    const parsed = z.array(feedbackFieldSchema).safeParse(form.fields);
    return parsed.success ? parsed.data : [];
  }, [form.fields, preview]);
  const display = readDisplayOptions(form.display_options);
  const steps = useMemo(
    () => (display.oneQuestionPerStep ? buildSteps(fields) : [fields as FeedbackField[]]),
    [fields, display.oneQuestionPerStep],
  );

  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  // Remembered per browser: refreshes and new tabs show the thank-you instead.
  const submittedBefore = useFeedbackSubmitted(preview ? null : form.token) && !submitted;

  const currentStep = Math.min(step, Math.max(steps.length - 1, 0));
  const stepFields = steps[currentStep] ?? [];
  const isLast = currentStep >= steps.length - 1;

  const setAnswer = (key: string, value: unknown) => {
    setAnswers((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const reset = () => {
    setAnswers({});
    setErrors({});
    setStep(0);
    setSubmitted(false);
  };

  const next = () => {
    const problems = validateFeedbackAnswers(stepFields, answers);
    if (Object.keys(problems).length > 0) {
      setErrors(problems);
      return;
    }
    setStep(currentStep + 1);
  };

  const submit = async () => {
    const problems = validateFeedbackAnswers(fields, answers);
    if (Object.keys(problems).length > 0) {
      setErrors(problems);
      if (display.oneQuestionPerStep) {
        const firstBad = steps.findIndex((s) => s.some((f) => problems[f.key]));
        if (firstBad >= 0) setStep(firstBad);
      }
      return;
    }
    if (preview) {
      setSubmitted(true);
      return;
    }
    setSubmitting(true);
    try {
      const result = await submitFeedbackResponse({
        data: { token: form.token, answers, clientToken: clientToken() },
      });
      if (result.ok) {
        setSubmitted(true);
        onSubmitted?.();
        markFeedbackSubmitted(form.token);
      } else {
        toast.error(result.error ?? "Could not submit your feedback. Please try again.");
      }
    } catch {
      toast.error("Could not submit your feedback. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const previewToolbar = preview ? (
    <div className="feedback-preview-toolbar">
      <span>PARTICIPANT VIEW</span>
      <Button type="button" variant="outline" onClick={reset}>
        Restart <RotateCcw />
      </Button>
      {onClose && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Close preview"
          title="Close preview"
        >
          <X />
        </Button>
      )}
    </div>
  ) : null;

  if (submitted || submittedBefore) {
    return (
      <div className="feedback-survey">
        {previewToolbar}
        <div className="feedback-survey-body">
          <div className="feedback-question text-center">
            <h2 className="text-lg font-semibold text-foreground">Thank you!</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {submittedBefore
                ? "You've already shared your feedback for this form."
                : form.thank_you_message || "Your feedback has been recorded."}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="feedback-survey">
      {previewToolbar}
      <div className="feedback-survey-body space-y-6">
        {(display.displayTitle || form.description || form.is_anonymous) && (
          <div>
            {display.displayTitle && (
              <h1 className="text-xl font-semibold text-foreground">{form.title}</h1>
            )}
            {form.description && (
              <p className="mt-1 text-sm text-muted-foreground">{form.description}</p>
            )}
            {form.is_anonymous && (
              <p className="mt-2 text-xs text-muted-foreground">
                This form is anonymous — no name, email or account is stored with your answers.
              </p>
            )}
          </div>
        )}

        {display.oneQuestionPerStep && !display.hideProgressBar && steps.length > 1 && (
          <div className="space-y-1">
            <Progress value={((currentStep + 1) / steps.length) * 100} aria-label="Progress" />
            <p className="text-right text-xs text-muted-foreground">
              {currentStep + 1} / {steps.length}
            </p>
          </div>
        )}

        {fields.length === 0 && (
          <p className="text-sm text-muted-foreground">This form has no questions yet.</p>
        )}

        {stepFields.map((field) => (
          <FeedbackQuestion
            key={field.key}
            field={field}
            value={answers[field.key]}
            error={errors[field.key]}
            onChange={(value) => setAnswer(field.key, value)}
          />
        ))}

        <div className="feedback-survey-actions">
          {display.oneQuestionPerStep && currentStep > 0 && (
            <Button type="button" variant="outline" onClick={() => setStep(currentStep - 1)}>
              Back
            </Button>
          )}
          {display.oneQuestionPerStep && !isLast ? (
            <Button type="button" onClick={next} className="feedback-reference-action">
              Next
            </Button>
          ) : (
            <Button
              type="button"
              onClick={submit}
              disabled={submitting || fields.length === 0}
              className="feedback-reference-action"
            >
              <span aria-label="Submit feedback">{submitting ? "Submitting…" : "Submit"}</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

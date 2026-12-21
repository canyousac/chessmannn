import { useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { RegistrationFormRenderer } from "@/components/registration/RegistrationFormRenderer";
import {
  builderDefaultAnswers,
  compileBuilderForm,
  type BuilderField,
} from "@/lib/registration/builder";
import type { FieldValue } from "@/lib/registration/fieldTypes";
import {
  validateRegistrationAnswers,
  type RegistrationAnswers,
} from "@/lib/registration/validation";

export interface RegistrationPreviewProps {
  fields: readonly BuilderField[];
  title?: string;
}

/**
 * Live preview. Rendering goes through the shared `RegistrationFormRenderer`
 * and validation through the engine compiler, so what an organizer sees here is
 * exactly what a registrant will get.
 */
export function RegistrationPreview({ fields, title = "Registration" }: RegistrationPreviewProps) {
  const compiled = useMemo(() => compileBuilderForm(fields), [fields]);
  const [overrides, setOverrides] = useState<RegistrationAnswers>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [validatedFields, setValidatedFields] = useState<readonly BuilderField[] | null>(null);
  const [restartKey, setRestartKey] = useState(0);

  const answers = useMemo(
    () => ({ ...builderDefaultAnswers(compiled.fields), ...overrides }),
    [compiled.fields, overrides],
  );

  const handleChange = (key: string, value: FieldValue) => {
    setValidatedFields(null);
    setErrors((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    setOverrides((current) => ({ ...current, [key]: value }));
  };

  const handleValidate = () => {
    const result = validateRegistrationAnswers(compiled.fields, answers);
    if (result.ok) {
      setErrors({});
      setValidatedFields(fields);
      return;
    }
    const next: Record<string, string> = {};
    for (const issue of result.issues) {
      const key = issue.path.split(".")[0] ?? "";
      if (key && !next[key]) next[key] = issue.message;
    }
    setErrors(next);
    setValidatedFields(null);
  };

  return (
    <div className="feedback-survey registration-participant-preview">
      <div className="feedback-preview-toolbar">
        <span>PARTICIPANT VIEW</span>
        <Button
          type="button"
          variant="secondary"
          className="shrink-0"
          onClick={() => {
            setOverrides({});
            setErrors({});
            setValidatedFields(null);
            setRestartKey((current) => current + 1);
          }}
        >
          Restart <RotateCcw aria-hidden="true" />
        </Button>
      </div>
      <div className="feedback-survey-body space-y-6">
        <h1 className="font-medium">{title}</h1>
        {compiled.schema === null ? (
          <Alert variant="destructive">
            <AlertTitle>Preview unavailable</AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-4">
                {compiled.issues.map((issue) => (
                  <li key={issue.message}>{issue.message}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : (
          <>
            <RegistrationFormRenderer
              key={restartKey}
              fields={compiled.fields}
              answers={answers}
              errors={errors}
              onChange={handleChange}
            />
            <div className="feedback-survey-actions">
              <Button type="button" className="feedback-reference-action" onClick={handleValidate}>
                Test validation
              </Button>
            </div>
            {validatedFields === fields ? (
              <span className="type-subheadline text-text-success" role="status">
                All answers pass validation.
              </span>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

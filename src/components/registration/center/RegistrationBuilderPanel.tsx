// Registration Center — Form Builder tab. Relocated from the standalone
// builder route; the builder itself is unchanged.

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormBuilder } from "@/components/registration/builder/FormBuilder";
import { TemplatePicker } from "@/components/registration/builder/TemplatePicker";
import { useState } from "react";
import { RegistrationPreview } from "@/components/registration/RegistrationPreview";
import { useIsMobile } from "@/hooks/use-mobile";
import "./registration-builder.css";

import { CENTER_STACK } from "./CenterSection";
import type { RegistrationFormEditor } from "./useRegistrationFormEditor";

export interface RegistrationBuilderPanelProps {
  editor: RegistrationFormEditor;
  onOpenPaymentSettings: () => void;
}

export function RegistrationBuilderPanel({
  editor,
  onOpenPaymentSettings,
}: RegistrationBuilderPanelProps) {
  const { fields, validation, paymentHint } = editor;
  const [side, setSide] = useState<"edit" | "preview">("edit");
  // Phones keep the editor only: the Edit/Preview switch is not rendered and
  // the side is pinned to "edit" so a stale "preview" can never hide the form.
  const isMobile = useIsMobile();

  return (
    <div className={CENTER_STACK}>
      {!validation.ok && fields.length > 0 ? (
        <Alert variant="destructive">
          <AlertTitle>This form cannot be published yet</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {validation.issues.map((issue) => (
                <li key={`${issue.fieldId ?? "form"}-${issue.message}`}>{issue.message}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      {paymentHint ? (
        <Alert>
          <AlertTitle>This template expects an entry fee</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>
              Approval waits until a payment is verified. Set the entry fee and payment method in
              Settings — the suggested fee is {paymentHint.currency} {paymentHint.entryFee}. Nothing
              was charged or configured for you.
            </p>
            <Button
              type="button"
              variant="link"
              className="h-auto p-0"
              onClick={onOpenPaymentSettings}
            >
              Open payment settings
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <div
        className="feedback-builder-layout registration-builder-layout"
        data-side={isMobile ? "edit" : side}
      >
        {!isMobile && (
          <div className="feedback-view-switch" role="group" aria-label="Registration view">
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
        <div className="feedback-editor space-y-4">
          {fields.length === 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="type-callout">Start from a template</CardTitle>
                <CardDescription>Templates are a starting point — edit anything.</CardDescription>
              </CardHeader>
              <CardContent>
                <TemplatePicker onApply={editor.applyFormTemplate} />
              </CardContent>
            </Card>
          ) : null}

          <FormBuilder fields={fields} issues={validation.issues} onChange={editor.setFields} />
        </div>
        <aside className="feedback-live-preview" aria-label="Participant preview">
          <RegistrationPreview fields={fields} title={editor.settings.name} />
        </aside>
      </div>
    </div>
  );
}

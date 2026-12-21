import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { REGISTRATION_TEMPLATES, type RegistrationTemplateId } from "@/lib/registration/templates";

export interface TemplatePickerProps {
  onApply: (id: RegistrationTemplateId) => void;
}

const APPROVAL_LABELS: Record<string, string> = {
  manual: "Manual approval",
  auto: "Auto approval",
  on_payment: "Approve on payment",
};

/** Templates are pure data; applying one replaces the current draft fields. */
export function TemplatePicker({ onApply }: TemplatePickerProps) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {REGISTRATION_TEMPLATES.map((template) => (
        <Card key={template.id} className="flex flex-col">
          <CardHeader className="pb-2">
            <CardTitle className="type-callout">{template.name}</CardTitle>
            <CardDescription>{template.description}</CardDescription>
          </CardHeader>
          <CardContent className="mt-auto space-y-2">
            <div className="flex flex-wrap gap-1.5">
              <Badge variant={template.settings.payment ? "default" : "secondary"}>
                {template.settings.payment ? "Paid entry" : "Free entry"}
              </Badge>
              <Badge variant="outline">
                {APPROVAL_LABELS[template.settings.approvalMode] ?? template.settings.approvalMode}
              </Badge>
            </div>
            <p className="text-muted-foreground type-caption-1">{template.fields.length} fields</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11 w-full"
              onClick={() => onApply(template.id)}
            >
              Use template
            </Button>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

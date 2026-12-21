// Phase 5.7 — template management (read-only catalogue + preview).

import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  notificationEventLabel,
  notificationTemplateCatalog,
} from "@/lib/notifications/center/templateCatalog";

import { CHANNEL_LABELS } from "./presentation";

export function TemplateCatalogPanel() {
  const templates = useMemo(() => notificationTemplateCatalog(), []);
  const [channel, setChannel] = useState<string>("all");

  const visible = templates.filter((item) => channel === "all" || item.channel === channel);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="type-subheadline text-muted-foreground">
          Templates are provider-approved and versioned in code. Previews use sample data.
        </p>
        <Select value={channel} onValueChange={setChannel}>
          <SelectTrigger className="w-40" aria-label="Template channel">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All channels</SelectItem>
            <SelectItem value="in_app">In-app</SelectItem>
            <SelectItem value="whatsapp">WhatsApp</SelectItem>
            <SelectItem value="email">Email</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {visible.map((template) => (
          <Card key={template.id}>
            <CardHeader className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="type-callout">
                  {notificationEventLabel(template.eventName)}
                </CardTitle>
                <Badge variant={template.status === "active" ? "default" : "outline"}>
                  {template.status}
                </Badge>
              </div>
              <CardDescription>
                {CHANNEL_LABELS[template.channel] ?? template.channel} · {template.name}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {template.title && <p className="type-subheadline font-medium">{template.title}</p>}
              <pre className="whitespace-pre-wrap rounded-md bg-muted p-3 type-caption-1 text-muted-foreground">
                {template.preview}
              </pre>
              <div className="flex flex-wrap gap-1">
                {template.variables.map((variable) => (
                  <Badge key={variable} variant="secondary" className="font-mono type-caption-2">
                    {variable}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

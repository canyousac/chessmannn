// Phase 5.7 — organization notification settings.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toastError } from "@/lib/errors/toast";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  getNotificationSettings,
  saveNotificationSettings,
} from "@/services/notifications/notificationCenter.functions";

export function NotificationSettingsPanel() {
  const qc = useQueryClient();
  const load = useServerFn(getNotificationSettings);
  const save = useServerFn(saveNotificationSettings);

  const { data, isLoading } = useQuery({
    queryKey: ["notification-settings"],
    queryFn: () => load({ data: undefined }),
  });

  const [inApp, setInApp] = useState(true);
  const [whatsapp, setWhatsapp] = useState(true);
  const [email, setEmail] = useState(false);

  useEffect(() => {
    if (!data) return;
    setInApp(data.inAppEnabled);
    setWhatsapp(data.whatsappEnabled);
    setEmail(data.emailEnabled);
  }, [data]);

  const saveMut = useMutation({
    mutationFn: () =>
      save({ data: { inAppEnabled: inApp, whatsappEnabled: whatsapp, emailEnabled: email } }),
    onSuccess: () => {
      toast.success("Notification settings saved.");
      void qc.invalidateQueries({ queryKey: ["notification-settings"] });
    },
    onError: (error: Error) => toastError(error),
  });

  if (isLoading) return <Skeleton className="h-64 w-full" />;

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle className="type-callout">Channels</CardTitle>
        <CardDescription>
          Which channels this organization uses when a workflow publishes a notification.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <SettingRow
          id="in-app"
          label="In-app notifications"
          description="Bell and notification center for every organizer in this organization."
          checked={inApp}
          onCheckedChange={setInApp}
        />
        <SettingRow
          id="whatsapp"
          label="WhatsApp"
          description="Template messages to registrants. Requires the WhatsApp provider credentials."
          checked={whatsapp}
          onCheckedChange={setWhatsapp}
        />
        <SettingRow
          id="email"
          label="Email"
          description="Not available yet — enabling this prepares the channel for the email provider."
          checked={email}
          onCheckedChange={setEmail}
        />

        <div className="flex justify-end">
          <Button onClick={() => saveMut.mutate()} disabled={saveMut.isPending} data-save-shortcut>
            {saveMut.isPending ? "Saving…" : "Save settings"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function SettingRow({
  id,
  label,
  description,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-6">
      <div className="space-y-1">
        <Label htmlFor={id}>{label}</Label>
        <p className="type-subheadline text-muted-foreground">{description}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

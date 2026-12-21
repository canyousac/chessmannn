// Phase 5.7 — Notification Center route.

import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import {
  DeliveryDashboard,
  type HistoryDrilldown,
} from "@/components/notifications/center/DeliveryDashboard";
import { NotificationHistory } from "@/components/notifications/center/NotificationHistory";
import { SendMessagePanel } from "@/components/notifications/center/SendMessagePanel";
import { NotificationSettingsPanel } from "@/components/notifications/center/NotificationSettingsPanel";
import { TemplateCatalogPanel } from "@/components/notifications/center/TemplateCatalogPanel";
import {
  CenterPanel,
  CenterTabBar,
  CenterTitleRow,
} from "@/components/registration/center/CenterShell";

const TITLE = "Notification Center — ChessManager";
const DESCRIPTION = "Review notifications, delivery status, failures, and notification activity.";

const NOTIFICATION_TABS = ["history", "dashboard", "send", "settings", "templates"] as const;
type NotificationTab = (typeof NOTIFICATION_TABS)[number];
const TAB_LABELS: Readonly<Record<NotificationTab, string>> = {
  history: "History",
  dashboard: "Dashboard",
  send: "Send Message",
  settings: "Settings",
  templates: "Templates",
};

export const Route = createFileRoute("/_authenticated/notifications")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NotificationCenterPage,
});

function NotificationCenterPage() {
  const [tab, setTab] = useState<NotificationTab>("history");
  // Dashboard KPIs drill into the History tab using filters History already
  // supports; the key remounts History so the preset is applied.
  const [preset, setPreset] = useState<HistoryDrilldown>({});
  const [presetKey, setPresetKey] = useState(0);

  const drilldown = (to: HistoryDrilldown) => {
    setPreset(to);
    setPresetKey((value) => value + 1);
    setTab("history");
  };

  return (
    <div className="reg-center space-y-4">
      <CenterTitleRow title="Notification Center" description={DESCRIPTION} />

      <CenterTabBar<NotificationTab>
        label="Notification center sections"
        value={tab}
        tabs={NOTIFICATION_TABS.map((value) => ({ value, label: TAB_LABELS[value] }))}
        onChange={setTab}
      />

      <CenterPanel>
        {tab === "history" ? (
          <NotificationHistory
            key={presetKey}
            initialChannel={preset.channel ?? "all"}
            initialStatus={preset.status ?? "all"}
          />
        ) : null}
        {tab === "dashboard" ? <DeliveryDashboard onDrilldown={drilldown} /> : null}
        {tab === "send" ? <SendMessagePanel /> : null}
        {tab === "settings" ? <NotificationSettingsPanel /> : null}
        {tab === "templates" ? <TemplateCatalogPanel /> : null}
      </CenterPanel>
    </div>
  );
}

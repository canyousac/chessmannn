// Registration Center — Settings tab.
//
// One place for every registration-related configuration: the form settings
// (capacity, approval mode, duplicate detection, window, confirmation), the
// payment settings (entry fee, currency, provider, UPI/QR, instructions) and
// the starting templates. All three panels are the existing components.

import { Card, CardContent } from "@/components/ui/card";
import { RegistrationSettingsPanel } from "@/components/registration/builder/RegistrationSettingsPanel";
import { TemplatePicker } from "@/components/registration/builder/TemplatePicker";
import { TournamentPaymentSettingsPanel } from "@/components/payment/settings/TournamentPaymentSettingsPanel";

import { CENTER_STACK, CenterSection } from "./CenterSection";
import type { RegistrationFormEditor } from "./useRegistrationFormEditor";

export interface RegistrationCenterSettingsProps {
  tournamentId: string;
  editor: RegistrationFormEditor;
}

export function RegistrationCenterSettings({
  tournamentId,
  editor,
}: RegistrationCenterSettingsProps) {
  return (
    <div className={CENTER_STACK}>
      <CenterSection
        title="Registration settings"
        description="Capacity, approval mode, duplicate detection, registration window and confirmation. Save or publish from the toolbar above to apply changes."
      >
        <RegistrationSettingsPanel
          settings={editor.settings}
          entryFee={editor.couponEntryFee}
          onChange={editor.patchSettings}
        />
      </CenterSection>

      <CenterSection
        title="Payment settings"
        description="Entry fee, currency, provider, UPI / QR details and payment instructions."
      >
        <TournamentPaymentSettingsPanel tournamentId={tournamentId} />
      </CenterSection>

      <CenterSection
        title="Templates"
        description="Applying a template replaces the current fields — it never changes saved registrations."
      >
        <Card>
          <CardContent className="p-4">
            <TemplatePicker onApply={editor.applyFormTemplate} />
          </CardContent>
        </Card>
      </CenterSection>
    </div>
  );
}

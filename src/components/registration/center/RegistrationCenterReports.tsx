// Registration Center — Reports tab.
//
// Registration reporting, payment reporting, revenue and exports live behind
// one header with the shared Center chrome. Both panels are the existing
// components; no new report, no new service call.

import { useState } from "react";

import { PaymentReportsPanel } from "@/components/payment/reports/PaymentReportsPanel";
import { RegistrationReportsPanel } from "@/components/registration/hardening/RegistrationReportsPanel";

import { CENTER_STACK, CenterFilterChips, CenterSection } from "./CenterSection";

export interface RegistrationCenterReportsProps {
  tournamentId: string;
}

type ReportView = "registration" | "payments";

export function RegistrationCenterReports({ tournamentId }: RegistrationCenterReportsProps) {
  const [view, setView] = useState<ReportView>("registration");

  return (
    <div className={CENTER_STACK}>
      <CenterSection
        title="Reports"
        description="Registration, payment, revenue and export reporting in one place."
      >
        <CenterFilterChips<ReportView>
          label="Report views"
          value={view}
          chips={[
            { value: "registration", label: "Registration" },
            { value: "payments", label: "Payments & revenue" },
          ]}
          onChange={setView}
        />

        {view === "registration" ? (
          <RegistrationReportsPanel tournamentId={tournamentId} />
        ) : (
          <PaymentReportsPanel tournamentId={tournamentId} />
        )}
      </CenterSection>
    </div>
  );
}

import type { ReactNode } from "react";
import { PublicResultsHeader } from "@/components/public/PublicResultsHeader";

export function RegistrationReferenceShell({ children }: { children: ReactNode }) {
  return (
    <div className="registration-reference">
      <div className="shell">
        <PublicResultsHeader appearanceControls showMarketingNav={false} />
        {children}
      </div>
    </div>
  );
}

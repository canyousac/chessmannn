// Phase 2.5 / 2.6 — duplicate review surface.
//
// Confidence, score, matched-field reasons and the policy decision were all
// computed once by the Phase 2.2 scorer and stored on the audit trail; this
// component only presents them. "Approve anyway" is the quick organizer
// override; "Resolve duplicate" opens the Phase 2.6 resolution dialog, which
// also offers reject, merge and keep-both.

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { StoredDuplicateReport } from "@/lib/registration/inbox";

export interface DuplicateReportCardProps {
  report: StoredDuplicateReport;
  onApproveAnyway?: () => void;
  onResolve?: () => void;
  approveDisabled?: boolean;
}

export function DuplicateReportCard({
  report,
  onApproveAnyway,
  onResolve,
  approveDisabled = false,
}: DuplicateReportCardProps) {
  return (
    <Alert variant={report.highestConfidence === "exact" ? "destructive" : "default"}>
      <AlertTitle className="flex items-center gap-2">
        Possible duplicate
        <Badge variant="secondary" className="capitalize">
          {report.highestConfidence} confidence
        </Badge>
        <span className="text-muted-foreground type-caption-1 tabular-nums">
          score {report.score.toFixed(2)}
        </span>
      </AlertTitle>
      <AlertDescription className="space-y-3">
        <ul className="space-y-1 type-subheadline">
          {report.matches.map((match) => (
            <li key={match.candidateId} className="flex flex-wrap items-center gap-2">
              <span className="font-mono type-caption-1">{match.candidateId.slice(0, 8)}</span>
              <span>{match.reason}</span>
              <span className="text-muted-foreground type-caption-1 tabular-nums">
                {match.score.toFixed(2)} · {match.confidence}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          {onApproveAnyway ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11"
              disabled={approveDisabled}
              onClick={onApproveAnyway}
            >
              Approve anyway
            </Button>
          ) : null}
          {onResolve ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="min-h-11"
              disabled={approveDisabled}
              onClick={onResolve}
            >
              Resolve duplicate
            </Button>
          ) : null}
        </div>
      </AlertDescription>
    </Alert>
  );
}

import { Badge } from "@/components/ui/badge";
import { ROUND_PHASE_LABELS, type RoundPhase } from "@/services/round/rounds.schema";

const VARIANTS: Record<RoundPhase, "default" | "secondary" | "outline" | "destructive"> = {
  pending: "outline",
  generated: "secondary",
  editable: "secondary",
  published: "default",
  in_progress: "default",
  completed: "outline",
};

export function RoundPhaseBadge({ phase, className }: { phase: RoundPhase; className?: string }) {
  return (
    <Badge variant={VARIANTS[phase]} className={className}>
      {ROUND_PHASE_LABELS[phase]}
    </Badge>
  );
}

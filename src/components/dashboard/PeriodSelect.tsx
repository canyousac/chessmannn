import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DASHBOARD_PERIODS, type DashboardPeriod } from "@/services/dashboard/dashboard.types";

/** Compact period filter used independently by each dashboard analytics card. */
export function PeriodSelect({
  value,
  onChange,
  label,
}: {
  value: DashboardPeriod;
  onChange: (period: DashboardPeriod) => void;
  label: string;
}) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as DashboardPeriod)}>
      <SelectTrigger className="h-9 w-[160px] type-subheadline" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {DASHBOARD_PERIODS.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

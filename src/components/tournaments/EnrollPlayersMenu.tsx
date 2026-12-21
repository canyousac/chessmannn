import { useRef } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChevronDown } from "lucide-react";
import { readLastEnrollmentSource } from "@/components/tournaments/EnrollmentDialog";
import type { EnrollmentSourceKind } from "@/services/club/clubs.types";

interface Props {
  onOpenSource: (source: EnrollmentSourceKind) => void;
  onImportCsv: (file: File) => void;
  /** Lets callers make the split button flex inside compact action rows. */
  className?: string;
}

const LABELS: Record<EnrollmentSourceKind, string> = {
  all: "From All Players",
  club: "From Club",
  previous_tournament: "From Previous Tournament",
};

export function EnrollPlayersMenu({ onOpenSource, onImportCsv, className }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const last = readLastEnrollmentSource();

  return (
    <div className={cn("flex min-w-0", className)}>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportCsv(f);
          e.target.value = "";
        }}
      />
      <Button
        className="min-w-0 flex-1 truncate rounded-r-none"
        onClick={() => onOpenSource(last?.kind ?? "all")}
      >
        Enroll Players
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button className="rounded-l-none border-l border-primary-foreground/20 px-2">
            <ChevronDown className="h-4 w-4" />
            <span className="sr-only">Enrollment sources</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {last?.label ? (
            <>
              <DropdownMenuLabel className="type-caption-1 font-normal text-muted-foreground">
                Last used: {last.label}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
            </>
          ) : null}
          <DropdownMenuItem onSelect={() => onOpenSource("club")}>{LABELS.club}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onOpenSource("previous_tournament")}>
            {LABELS.previous_tournament}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onOpenSource("all")}>{LABELS.all}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => fileRef.current?.click()}>Import CSV</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

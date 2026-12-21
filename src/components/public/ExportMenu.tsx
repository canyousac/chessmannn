import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { downloadExportFile } from "@/lib/export/download";
import {
  buildExport,
  EXPORT_DATASET_LABELS,
  type ExportDataset,
  type ExportFormat,
} from "@/lib/export/tournament-export";
import type { CrossTable } from "@/services/crosstable/crossTable.functions";
import type { PublicStandings, PublicTournamentSnapshot } from "@/services/public/public.types";

const DATASETS: ExportDataset[] = ["standings", "pairings", "results", "players", "cross-table"];
const FORMATS: ExportFormat[] = ["csv"];

interface ExportMenuItemsProps {
  snapshot: PublicTournamentSnapshot;
  standings: PublicStandings;
  crossTable: CrossTable;
}

/** Dataset items shared by the standalone Export menu and the mobile overflow menu. */
export function ExportMenuItems({ snapshot, standings, crossTable }: ExportMenuItemsProps) {
  return (
    <>
      {FORMATS.map((format, i) => (
        <div key={format}>
          {i > 0 && <DropdownMenuSeparator />}
          {FORMATS.length > 1 && (
            <DropdownMenuLabel className="text-xs uppercase tracking-wide">
              {format}
            </DropdownMenuLabel>
          )}
          {DATASETS.map((dataset) => (
            <DropdownMenuItem
              key={`${format}-${dataset}`}
              onSelect={() =>
                downloadExportFile(
                  buildExport(dataset, format, { snapshot, standings, crossTable }),
                )
              }
            >
              {EXPORT_DATASET_LABELS[dataset]}
            </DropdownMenuItem>
          ))}
        </div>
      ))}
    </>
  );
}

interface Props {
  snapshot: PublicTournamentSnapshot;
  standings: PublicStandings;
  crossTable: CrossTable;
}

export function ExportMenu({ snapshot, standings, crossTable }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <Download className="mr-2 size-4" aria-hidden="true" />
          Export
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <ExportMenuItems snapshot={snapshot} standings={standings} crossTable={crossTable} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

import { useNavigate } from "@tanstack/react-router";
import { Pencil, Trash2 } from "lucide-react";
import { RowActions } from "@/components/common/RowActions";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  tableCellClass,
  tableClass,
  tableFrameClass,
  tableHeadCellClass,
  tableHeadRowClass,
  tableRowClass,
  tableScrollClass,
  tableStateCellClass,
} from "@/components/ui/table-styles";
import { TournamentStatusBadge } from "@/components/tournaments/TournamentStatusBadge";
import type { Tournament } from "@/services/tournament/tournaments.functions";

interface Props {
  tournaments: Tournament[];
  loading?: boolean;
  onEdit: (t: Tournament) => void;
  onDelete: (t: Tournament) => void;
}

const CELL = tableCellClass;
const HEAD = tableHeadCellClass;
/** Secondary metadata: hidden on mobile so Name + Status + Actions always fit. */
const SECONDARY = "hidden md:table-cell";

export function TournamentTable({ tournaments, loading, onEdit, onDelete }: Props) {
  const navigate = useNavigate();
  const open = (slug: string) => navigate({ to: "/tournaments/$slug", params: { slug } });

  return (
    <div className={tableFrameClass}>
      <div className={tableScrollClass}>
        <table className={cn(tableClass, "table-fixed md:min-w-[760px]")}>
          <thead>
            <tr className={tableHeadRowClass}>
              <th className={cn(CELL, "font-medium", "w-auto md:w-[26%]")}>Name</th>
              <th className={cn(CELL, "font-medium", "w-[108px] md:w-[15%]")}>Status</th>
              <th className={cn(CELL, "font-medium", SECONDARY, "md:w-[10%]")}>Rounds</th>
              <th className={cn(CELL, "font-medium", SECONDARY, "md:w-[10%]")}>Players</th>
              <th className={cn(CELL, "font-medium", SECONDARY, "md:w-[15%]")}>Pairing</th>
              <th className={cn(CELL, "font-medium", SECONDARY, "md:w-[10%]")}>Public</th>
              <th className={cn(HEAD, "text-right", "w-[56px] md:w-[9%]")}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr className={tableRowClass}>
                <td colSpan={7} className={tableStateCellClass}>
                  Loading…
                </td>
              </tr>
            ) : tournaments.length === 0 ? (
              <tr className={tableRowClass}>
                <td colSpan={7} className={tableStateCellClass}>
                  No tournaments yet. Create your first one.
                </td>
              </tr>
            ) : (
              tournaments.map((t) => (
                <tr
                  key={t.id}
                  tabIndex={0}
                  role="link"
                  aria-label={`Open tournament ${t.name}`}
                  className={cn(
                    tableRowClass,
                    "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                  onClick={() => open(t.slug)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      open(t.slug);
                    }
                  }}
                >
                  <td className={cn(CELL, "max-w-0")}>
                    <div className="overflow-hidden text-ellipsis whitespace-nowrap font-medium text-foreground">
                      {t.name}
                    </div>
                    <div className="overflow-hidden text-ellipsis whitespace-nowrap type-caption-2 text-text-muted">
                      /{t.slug}
                    </div>
                  </td>
                  <td className={CELL}>
                    <TournamentStatusBadge tournament={t} />
                  </td>
                  <td className={cn(CELL, SECONDARY, "text-text-secondary")}>{t.num_rounds}</td>
                  <td className={cn(CELL, SECONDARY, "text-text-secondary")}>
                    {t.player_count ?? 0}
                  </td>
                  <td className={cn(CELL, SECONDARY, "text-text-secondary")}>
                    {formatPairing(t.pairing_system)}
                  </td>
                  <td className={cn(CELL, SECONDARY, "text-text-secondary")}>
                    {t.is_public ? "Yes" : "No"}
                  </td>
                  <td
                    className={cn(CELL, "text-right")}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    <div className="flex justify-end">
                      <RowActions label={`Actions for ${t.name}`}>
                        <DropdownMenuItem onSelect={() => onEdit(t)}>
                          <Pencil className="mr-2 h-4 w-4" />
                          Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onSelect={() => onDelete(t)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          Delete
                        </DropdownMenuItem>
                      </RowActions>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function formatPairing(p: Tournament["pairing_system"]): string {
  switch (p) {
    case "dutch_swiss":
      return "Dutch Swiss";
    case "round_robin":
      return "Round Robin";
    case "manual":
      return "Manual";
    default:
      return p;
  }
}

// Picks the current pages or the classic (checkpoint) pages based on
// Settings → Try New Features → Artwork Themes. Classic pages keep their own
// verbatim code so turning the feature off restores the old experience.
import { useArtworkThemesEnabled } from "@/lib/features/artwork-themes";
import { TournamentsPage } from "@/components/workspace/TournamentsPage";
import { TournamentDashboard } from "@/components/workspace/TournamentDashboard";
import { ClassicTournamentsPage } from "./TournamentsPage";
import { ClassicTournamentDashboard } from "./TournamentDashboard";

export function SwitchedTournamentsPage() {
  const [on] = useArtworkThemesEnabled();
  return on ? <TournamentsPage /> : <ClassicTournamentsPage />;
}

export function SwitchedTournamentDashboard() {
  const [on] = useArtworkThemesEnabled();
  return on ? <TournamentDashboard /> : <ClassicTournamentDashboard />;
}

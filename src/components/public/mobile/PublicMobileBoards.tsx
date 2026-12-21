import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { RESULT_LABELS } from "@/services/round/rounds.schema";
import type { PublicPairing, PublicRound } from "@/services/public/public.types";

function PlayerLine({
  name,
  code,
  playerId,
}: {
  name: string;
  code: string | null;
  playerId: string | null;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <PlayerAvatar name={name} playerId={playerId} className="size-[28px]" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[15px] font-semibold text-foreground">{name}</span>
        {code ? <span className="truncate text-[12px] tabular-nums pm-faint">{code}</span> : null}
      </span>
    </span>
  );
}

function outcomeOf(pairing: PublicPairing): string {
  if (!pairing.result_code) return "—";
  return RESULT_LABELS[pairing.result_code] ?? pairing.result_code;
}

function BoardRow({ pairing }: { pairing: PublicPairing }) {
  return (
    <li className="flex items-center gap-2.5 border-t border-border px-4 py-3 first:border-t-0">
      <span className="w-5 shrink-0 text-center text-[13px] font-semibold pm-faint tabular-nums">
        {pairing.board_number}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <PlayerLine
          name={pairing.white_name ?? "—"}
          code={pairing.white_registration_number}
          playerId={pairing.white_player_id}
        />
        {pairing.is_bye || !pairing.black_name ? (
          <span className="pm-pill w-fit">BYE</span>
        ) : (
          <>
            <span className="pl-[36px] text-[12px] font-semibold pm-faint">vs</span>
            <PlayerLine
              name={pairing.black_name}
              code={pairing.black_registration_number}
              playerId={pairing.black_player_id}
            />
          </>
        )}
      </span>
      <span className="shrink-0 text-right text-[13px] font-medium text-muted-foreground">
        {outcomeOf(pairing)}
      </span>
    </li>
  );
}

/**
 * Board list for one published round, rendered straight from the existing
 * public snapshot projection. No results, pairings or byes are derived here.
 */
export function PublicMobileBoards({ round }: { round: PublicRound }) {
  if (round.pairings.length === 0) {
    return <p className="px-4 py-4 text-[14px] text-muted-foreground">No boards published yet.</p>;
  }
  return (
    <ul className="list-none">
      {[...round.pairings]
        .sort((a, b) => a.board_number - b.board_number)
        .map((pairing) => (
          <BoardRow key={pairing.board_number} pairing={pairing} />
        ))}
    </ul>
  );
}

export function reportedCountOf(round: PublicRound): string {
  const reported = round.pairings.filter((pairing) => pairing.result_code !== null).length;
  return `${reported}/${round.pairings.length} reported`;
}

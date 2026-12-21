// Native Square AI renderers for tournament data (standings, pairings, players,
// rounds, results, summary). Input is presentation metadata derived from the
// public tool DTOs; nothing here computes standings or results.

import {
  formatPoints,
  formatRating,
  formatResult,
  type AIGameBlock,
  type AIResponseBlock,
} from "@/lib/ai/blocks";
import { cn } from "@/lib/utils";

function Game({ game, inline = false }: { game: AIGameBlock; inline?: boolean }) {
  const label = game.board !== null ? `Board ${game.board}` : null;
  if (game.type === "bye") {
    return (
      <li className="sa-game">
        {label && <span className="sa-board">{label}</span>}
        <div className="sa-game-row is-bye">
          <span className="sa-name">{game.player ?? "Unknown player"}</span>
          <span className="sa-result is-muted">Bye</span>
        </div>
      </li>
    );
  }
  const result = formatResult(game.result);
  const played = result !== "Not played";
  const white = game.white ?? "Unknown player";
  const black = game.black ?? "Unknown player";
  return (
    <li
      className="sa-game"
      aria-label={`${label ? `${label}: ` : ""}${white} versus ${black}, ${result}`}
    >
      {label && (
        <span className="sa-board" aria-hidden="true">
          {label}
        </span>
      )}
      <div className={cn("sa-game-row", inline ? "is-inline" : "is-stacked")} aria-hidden="true">
        <span className="sa-name">{white}</span>
        <span className={cn("sa-result", !played && "is-muted")}>{result}</span>
        <span className="sa-name">{black}</span>
      </div>
    </li>
  );
}

function Header({ title, meta }: { title: string; meta?: string }) {
  return (
    <div className="sa-block-head">
      <span className="sa-block-title">{title}</span>
      {meta && <span className="sa-block-meta">{meta}</span>}
    </div>
  );
}

const statusLabel = (s?: string) => (s ? s.replace(/\s*\(.*\)$/, "") : undefined);
const capital = (s?: string) => (s ? s[0].toUpperCase() + s.slice(1) : undefined);

export function ChessManagerAIBlock({ block }: { block: AIResponseBlock }) {
  if (!block.section) return <BlockBody block={block} />;
  return (
    <div className="sa-section">
      <span className="sa-section-label">{block.section}</span>
      <BlockBody block={block} />
    </div>
  );
}

function BlockBody({ block }: { block: AIResponseBlock }) {
  switch (block.kind) {
    case "standings":
      return (
        <section className="sa-block" aria-label={block.title}>
          <Header title={block.title} />
          <ol className="sa-rows">
            {block.rows.map((r) => (
              <li
                key={`${r.rank}-${r.name}`}
                className={cn("sa-standing", r.rank === 1 && "is-first")}
              >
                <span className="sa-rank" aria-label={`Rank ${r.rank}`}>
                  {r.rank}
                </span>
                <div className="sa-standing-main">
                  <span className="sa-name">{r.name}</span>
                  <span className="sa-sub-line">
                    {r.played} game{r.played === 1 ? "" : "s"} · {r.wins}W {r.draws}D {r.losses}L
                  </span>
                </div>
                <div className="sa-standing-side">
                  <span className="sa-points">{formatPoints(r.points)}</span>
                  {block.showRating && (
                    <span className="sa-sub-line">{formatRating(r.rating)}</span>
                  )}
                </div>
              </li>
            ))}
          </ol>
          {block.more > 0 && <p className="sa-more">+{block.more} more on the standings page</p>}
        </section>
      );
    case "pairings":
      return (
        <section className="sa-block" aria-label={`Round ${block.round} pairings`}>
          <Header
            title={`Round ${block.round} pairings`}
            meta={capital(statusLabel(block.status))}
          />
          <ul className="sa-rows">
            {block.games.map((g, i) => (
              <Game key={`${g.board ?? "x"}-${i}`} game={g} />
            ))}
          </ul>
        </section>
      );
    case "results":
      return (
        <>
          {block.rounds.map((round) => (
            <section
              key={round.round}
              className="sa-block"
              aria-label={`Round ${round.round} results`}
            >
              <Header title={`Round ${round.round}`} meta={capital(statusLabel(round.status))} />
              <ul className="sa-rows">
                {round.games.map((g, i) => (
                  <Game key={`${g.board ?? "x"}-${i}`} game={g} inline />
                ))}
              </ul>
            </section>
          ))}
        </>
      );
    case "players":
      return (
        <section className="sa-block" aria-label={`Players, ${block.total}`}>
          <Header title={`Players · ${block.total}`} />
          <ul className="sa-rows">
            {block.players.map((p, i) => (
              <li key={`${p.name}-${i}`} className="sa-player">
                <span className="sa-name">
                  {p.name}
                  {p.withdrawn && <span className="sa-sub-line"> · Withdrawn</span>}
                </span>
                {block.showRating && <span className="sa-rating">{formatRating(p.rating)}</span>}
              </li>
            ))}
          </ul>
          {block.more > 0 && <p className="sa-more">+{block.more} more on the players page</p>}
        </section>
      );
    case "rounds":
      return (
        <section className="sa-block" aria-label="Rounds">
          <Header title="Rounds" meta={`${block.totalRounds} total`} />
          <ul className="sa-rows">
            {block.rounds.map((r) => (
              <li key={r.round} className="sa-player">
                <span className="sa-name">Round {r.round}</span>
                <span className="sa-rating">{capital(statusLabel(r.status))}</span>
              </li>
            ))}
          </ul>
        </section>
      );
    case "tournament": {
      const facts = [
        block.totalRounds ? `${block.totalRounds} rounds` : null,
        block.currentRound ? `Round ${block.currentRound} current` : null,
        block.playerCount !== undefined ? `${block.playerCount} players` : null,
      ].filter(Boolean);
      return (
        <section className="sa-block" aria-label="Tournament summary">
          <Header title={block.name} meta={capital(block.status?.replace(/_/g, " "))} />
          {facts.length > 0 && <p className="sa-sub-line sa-facts">{facts.join(" · ")}</p>}
        </section>
      );
    }
    case "event":
      return (
        <section className="sa-block" aria-label="Event summary">
          <Header title={block.name} meta={`${block.tournaments.length} tournaments`} />
          <ul className="sa-event-list">
            {block.tournaments.map((t) => {
              const facts = [
                t.totalRounds
                  ? `Round ${Math.min(t.currentRound ?? 0, t.totalRounds)}/${t.totalRounds}`
                  : null,
                t.playerCount !== undefined ? `${t.playerCount} players` : null,
              ].filter(Boolean);
              return (
                <li key={t.name} className="sa-event-row">
                  <span className="sa-name">{t.name}</span>
                  <span className="sa-block-meta">
                    {[capital(t.status?.replace(/_/g, " ")), ...facts].filter(Boolean).join(" · ")}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      );
  }
}

export function ChessManagerAIBlocks({ blocks }: { blocks: readonly AIResponseBlock[] }) {
  return (
    <div className="sa-blocks">
      {blocks.map((block, i) => (
        <ChessManagerAIBlock key={`${block.kind}-${i}`} block={block} />
      ))}
    </div>
  );
}

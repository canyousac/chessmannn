import { useEffect, useState, type ReactNode } from "react";
import type { RoundDetail } from "@/services/round/rounds.mappers";
import { roundResultCounts } from "@/services/round/rounds.schema";

interface Props {
  round: RoundDetail;
  timer: ReactNode;
  completionIndicator: ReactNode;
  actions: ReactNode;
  editAction: ReactNode;
}

export function RoundOverview({ round, timer, completionIndicator, actions, editAction }: Props) {
  const { total, resulted } = roundResultCounts(round.pairings);
  const byes = round.pairings.filter((pairing) => pairing.is_bye).length;
  // Ring: boards share the circle with a violet slice for byes (reference layout).
  const byeLen = byes ? Math.min(Math.max((byes / (total + byes)) * 100, 14), 30) : 0;
  const boardLen = 100 - byeLen;
  const progress = total ? (resulted / total) * boardLen : 0;
  const [ringOpen, setRingOpen] = useState(false);
  useEffect(() => {
    if (!ringOpen) return;
    const close = () => setRingOpen(false);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [ringOpen]);
  return (
    <div>
      <header className="rounds-overview">
        <div className="rounds-heading">
          <h3>Round {round.round_number}</h3>
          <div className="rounds-actions">
            <div className="rounds-edit-desktop">{editAction}</div>
            {actions}
          </div>
        </div>
        <div className="rounds-info">
          <button
            type="button"
            className={`rounds-ring ${ringOpen ? "open" : ""}`}
            aria-expanded={ringOpen}
            aria-label={`${resulted} of ${total} boards resulted, ${byes ? `${byes} bye${byes === 1 ? "" : "s"}` : "no byes"}. Show details`}
            onClick={(e) => {
              e.stopPropagation();
              setRingOpen((v) => !v);
            }}
          >
            <svg viewBox="0 0 36 36" aria-hidden="true">
              <circle className="rounds-ring-track" cx="18" cy="18" r="15" pathLength="100" />
              {byes ? (
                <circle
                  className="rounds-ring-bye"
                  cx="18"
                  cy="18"
                  r="15"
                  pathLength="100"
                  strokeDasharray={`${Math.max(byeLen - 6.5, 0)} 100`}
                  strokeDashoffset={-(boardLen + 3)}
                />
              ) : null}
              <circle
                className="rounds-ring-progress"
                cx="18"
                cy="18"
                r="15"
                pathLength="100"
                strokeDasharray={`${progress} 100`}
              />
            </svg>
            <span className="rounds-ring-value" aria-hidden="true">
              {resulted}
              <small>/{total}</small>
            </span>
            <span className="rounds-ring-tip" role="tooltip">
              <span className="rounds-ring-tip-head">{total} boards</span>
              <span className="rounds-ring-tip-row">
                <i style={{ background: "var(--primary)" }} />
                <span>Resulted</span>
                <em>{resulted}</em>
              </span>
              <span className="rounds-ring-tip-row">
                <i className="rounds-ring-tip-pending" />
                <span>Pending</span>
                <em>{total - resulted}</em>
              </span>
              {byes ? (
                <span className="rounds-ring-tip-row">
                  <i style={{ background: "var(--bye)" }} />
                  <span>{byes === 1 ? "Bye" : "Byes"}</span>
                  <em>{byes}</em>
                </span>
              ) : (
                <span className="rounds-ring-tip-row rounds-ring-tip-none">
                  <i className="rounds-ring-tip-pending" />
                  <span>No byes</span>
                </span>
              )}
            </span>
          </button>
          <div className="rounds-summary-info">
            <div className="rounds-timer-region">
              {timer}
              {completionIndicator}
            </div>
          </div>
          <div className="rounds-edit-mobile">{editAction}</div>
        </div>
      </header>
      {round.phase === "published" ? (
        <p className="rounds-lock">Pairings are locked. Undo publish to change them.</p>
      ) : null}
    </div>
  );
}

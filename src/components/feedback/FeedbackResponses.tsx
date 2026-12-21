// Organizer response dashboard (bento layout): rating column chart with a
// satisfaction split and per-day sparkline, themed long-text answers paired
// with the same respondent's rating, search filter and a client-side CSV
// export of the loaded responses. Aggregations live in lib/feedback/responseStats.

import { TournamentFeedbackSkeleton } from "@/components/tournaments/TournamentSkeletons";
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CenterEmptyState } from "@/components/registration/center/CenterSection";
import { listFeedbackResponses } from "@/services/feedback/feedbackForms.functions";
import { isAnswerableType, type FeedbackField } from "@/lib/feedback/fields";
import {
  dailyCounts,
  groupThemes,
  ratingScoreOf,
  ratingSpecOf,
  satisfactionSplit,
  topTheme,
  type RatingSpec,
  type TextAnswer,
  type Theme,
} from "@/lib/feedback/responseStats";

function csvEscape(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function answerText(value: unknown): string {
  if (Array.isArray(value)) return value.join("; ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return value === null || value === undefined ? "" : String(value);
}

/** Chip label for a score: the emoji when the question is an emoji choice. */
function scoreLabel(spec: RatingSpec, score: number): string {
  return spec.emojiFor(score) ?? `${score}★`;
}

export function FeedbackResponses({
  formId,
  fields,
}: {
  formId: string;
  fields: readonly FeedbackField[];
}) {
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"themes" | "answers">("themes");
  const [sort, setSort] = useState<"asc" | "desc">("asc");
  const [ratingFilter, setRatingFilter] = useState(0);
  const improveRef = useRef<HTMLElement | null>(null);
  const { data, isPending, isError } = useQuery({
    queryKey: ["feedback-responses", formId],
    queryFn: () => listFeedbackResponses({ data: { form_id: formId } }),
  });
  const responses = useMemo(() => data ?? [], [data]);

  const answerable = fields.filter((field) => isAnswerableType(field.type));
  const spec = useMemo(() => ratingSpecOf(fields), [fields]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return responses;
    return responses.filter((response) =>
      response.answers.some((answer) => answerText(answer.value).toLowerCase().includes(query)),
    );
  }, [responses, search]);

  const model = useMemo(() => {
    const scores = spec
      ? filtered
          .map((response) => ratingScoreOf(spec, response.answers))
          .filter((score): score is number => score !== null)
      : [];
    const counts = spec ? Array.from({ length: spec.scale }, () => 0) : [];
    for (const score of scores) counts[score - 1] += 1;
    const average =
      scores.length > 0 ? scores.reduce((sum, s) => sum + s, 0) / scores.length : null;
    const modeScore = scores.length > 0 ? counts.indexOf(Math.max(...counts)) + 1 : null;
    const improveFields = answerable.filter((field) => field.type === "long_text");
    const improveAnswers = improveFields.map((field) => ({
      field,
      answers: filtered
        .map((response): TextAnswer | null => {
          const value = response.answers.find((a) => a.field_key === field.key)?.value;
          const text = answerText(value).trim();
          if (!text) return null;
          return {
            text,
            score: spec ? ratingScoreOf(spec, response.answers) : null,
          };
        })
        .filter((answer): answer is TextAnswer => answer !== null),
    }));
    const otherFields = answerable.filter(
      (field) => field.type !== "long_text" && field.key !== spec?.fieldKey,
    );
    return {
      scores,
      counts,
      average,
      modeScore,
      split: spec ? satisfactionSplit(scores, spec.scale) : null,
      perDay: dailyCounts(filtered.map((r) => r.submitted_at)),
      improveAnswers,
      otherFields,
    };
  }, [filtered, spec, answerable]);

  const exportCsv = () => {
    const header = ["submitted_at", "identified", ...answerable.map((field) => field.label)];
    const lines = filtered.map((response) => {
      const byKey = new Map(response.answers.map((a) => [a.field_key, a.value]));
      return [
        response.submitted_at,
        response.respondent_user_id ? "yes" : "no",
        ...answerable.map((field) => answerText(byKey.get(field.key))),
      ]
        .map(csvEscape)
        .join(",");
    });
    const csv = [header.map(csvEscape).join(","), ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "feedback-responses.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const showAnswers = (score?: number) => {
    setRatingFilter(score ?? 0);
    setView("answers");
    improveRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  if (isPending) {
    return <TournamentFeedbackSkeleton label="Loading responses" />;
  }
  if (isError) {
    return (
      <CenterEmptyState
        title="Could not load responses"
        description="Please try again in a moment."
      />
    );
  }
  if (responses.length === 0) {
    return (
      <CenterEmptyState
        title="No responses yet"
        description="Responses appear here once participants submit the form."
      />
    );
  }

  const ratedTotal = model.scores.length;
  const maxCount = Math.max(1, ...model.counts);
  const sparkMax = Math.max(1, ...model.perDay);
  const sparkPoints = model.perDay
    .map((count, i) => {
      const x = model.perDay.length > 1 ? (i / (model.perDay.length - 1)) * 200 : 100;
      const y = 60 - (count / sparkMax) * 52;
      return `${x},${y}`;
    })
    .join(" ");

  const ratingField = spec ? answerable.find((field) => field.key === spec.fieldKey) : null;

  return (
    <div className="feedback-responses">
      <div className="fr-tools">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search answers…"
          aria-label="Search responses"
        />
        <Button type="button" variant="outline" size="sm" onClick={exportCsv}>
          <Download className="mr-1 h-4 w-4" /> CSV
        </Button>
      </div>

      <div className="fr-grid">
        {spec && ratingField && ratedTotal > 0 && (
          <>
            <section className="fr-card fr-c7">
              <div className="fr-ch">
                <h2>{ratingField.label}</h2>
                <span className="fr-chip">{spec.emojiFor(1) ? "Emoji" : "Rating"} · All time</span>
              </div>
              <div className="fr-rate">
                <div className="fr-plot">
                  {model.average !== null && (
                    <div
                      className="fr-avg"
                      style={{ left: `${((model.average - 0.5) / spec.scale) * 100}%` }}
                      aria-hidden="true"
                    >
                      <b>Avg {model.average.toFixed(1)}</b>
                    </div>
                  )}
                  <div
                    className="fr-cols"
                    role="group"
                    aria-label={model.counts
                      .map((count, i) => `${scoreLabel(spec, i + 1)}: ${count}`)
                      .join(", ")}
                  >
                    {model.counts.map((count, i) => {
                      const score = i + 1;
                      const pct = Math.round((count / ratedTotal) * 100);
                      const selected = ratingFilter === score;
                      return (
                        <Button
                          key={score}
                          type="button"
                          variant="ghost"
                          className={`fr-col${count === 0 ? " fr-zero" : ""}${
                            count === maxCount ? " fr-top" : ""
                          }${selected ? " fr-sel" : ""}`}
                          disabled={count === 0}
                          title={`${count} of ${ratedTotal}`}
                          aria-pressed={selected}
                          aria-label={`Show answers rated ${scoreLabel(spec, score)}`}
                          onClick={() => showAnswers(selected ? 0 : score)}
                        >
                          <span className="fr-pc">
                            {count === maxCount && <i />} {pct}%
                          </span>
                          <span
                            className="fr-b"
                            style={{ height: `${Math.max(2, (count / maxCount) * 78)}%` }}
                          />
                        </Button>
                      );
                    })}
                  </div>
                  <div className="fr-em" aria-hidden="true">
                    {model.counts.map((_, i) => (
                      <span key={i}>{spec.emojiFor(i + 1) ?? i + 1}</span>
                    ))}
                  </div>
                </div>
                <div className="fr-side">
                  <span className="fr-badge">
                    {ratedTotal} response{ratedTotal === 1 ? "" : "s"}
                  </span>
                  <div className="fr-num">{model.average?.toFixed(1)}</div>
                  <p>
                    Average out of {spec.scale}
                    {model.modeScore !== null && (
                      <>
                        <br />
                        Most common {scoreLabel(spec, model.modeScore)} ·{" "}
                        {model.counts[model.modeScore - 1]} of {ratedTotal}
                      </>
                    )}
                  </p>
                </div>
              </div>
            </section>

            <aside className="fr-c5 fr-col2">
              {model.split && (
                <section className="fr-card fr-dark">
                  <span className="fr-chip">Satisfaction</span>
                  <div className="fr-big">
                    <span className="fr-big-num">
                      {Math.round((model.split.positive / model.split.total) * 100)}
                      <small>%</small>
                    </span>
                    <span className="fr-badge">
                      {model.split.positive} of {model.split.total} positive
                    </span>
                  </div>
                  <div
                    className="fr-stack"
                    role="img"
                    aria-label={`${Math.round((model.split.negative / model.split.total) * 100)}% negative, ${Math.round((model.split.neutral / model.split.total) * 100)}% neutral, ${Math.round((model.split.positive / model.split.total) * 100)}% positive`}
                  >
                    {model.split.negative > 0 && (
                      <div
                        className="fr-neg"
                        style={{ width: `${(model.split.negative / model.split.total) * 100}%` }}
                      />
                    )}
                    {model.split.neutral > 0 && (
                      <div
                        className="fr-neu"
                        style={{ width: `${(model.split.neutral / model.split.total) * 100}%` }}
                      />
                    )}
                    {model.split.positive > 0 && (
                      <div
                        className="fr-pos"
                        style={{ width: `${(model.split.positive / model.split.total) * 100}%` }}
                      />
                    )}
                  </div>
                  <div className="fr-lg">
                    <span className="fr-c-neg">
                      Negative {Math.round((model.split.negative / model.split.total) * 100)}%
                    </span>
                    <span className="fr-c-neu">
                      Neutral {Math.round((model.split.neutral / model.split.total) * 100)}%
                    </span>
                    <span className="fr-c-pos">
                      Positive {Math.round((model.split.positive / model.split.total) * 100)}%
                    </span>
                  </div>
                </section>
              )}
              <section className="fr-card">
                <div className="fr-sp">
                  <div>
                    <small>Responses per day</small>
                    <br />
                    <b>{model.perDay.reduce((sum, n) => sum + n, 0)}</b> <small>this week</small>
                  </div>
                </div>
                <svg
                  className="fr-spark"
                  viewBox="0 0 200 64"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label="Responses per day over the last 7 days"
                >
                  <polyline points={sparkPoints} />
                </svg>
              </section>
            </aside>
          </>
        )}

        {model.improveAnswers.map(({ field, answers }, index) => {
          const visible =
            ratingFilter === 0 ? answers : answers.filter((a) => a.score === ratingFilter);
          const themes = groupThemes(visible);
          const dir = sort === "asc" ? 1 : -1;
          const sortedThemes = [...themes].sort(
            (a, b) =>
              ((a.average ?? 0) - (b.average ?? 0)) * dir ||
              b.answers.length - a.answers.length ||
              Number(a.isOther) - Number(b.isOther),
          );
          const sortedAnswers = [...visible].sort(
            (a, b) => ((a.score ?? 0) - (b.score ?? 0)) * dir,
          );
          const maxTheme = Math.max(1, ...themes.map((t) => t.answers.length));
          const hot = topTheme(themes);
          const top = index === 0 ? topTheme(groupThemes(answers)) : null;
          return (
            <ImprovementSection
              key={field.key}
              refEl={index === 0 ? improveRef : undefined}
              field={field}
              spec={spec}
              answers={answers}
              visibleCount={visible.length}
              ratingFilter={ratingFilter}
              view={view}
              sort={sort}
              themes={sortedThemes}
              sortedAnswers={sortedAnswers}
              maxTheme={maxTheme}
              hot={hot}
              top={top}
              onView={setView}
              onSort={setSort}
              onFilter={setRatingFilter}
              onShowAnswers={() => showAnswers()}
            />
          );
        })}

        {model.otherFields.map((field) => (
          <OtherFieldCard key={field.key} field={field} responses={filtered} />
        ))}
      </div>
    </div>
  );
}

function ImprovementSection({
  refEl,
  field,
  spec,
  answers,
  visibleCount,
  ratingFilter,
  view,
  sort,
  themes,
  sortedAnswers,
  maxTheme,
  hot,
  top,
  onView,
  onSort,
  onFilter,
  onShowAnswers,
}: {
  refEl?: React.MutableRefObject<HTMLElement | null>;
  field: FeedbackField;
  spec: RatingSpec | null;
  answers: TextAnswer[];
  visibleCount: number;
  ratingFilter: number;
  view: "themes" | "answers";
  sort: "asc" | "desc";
  themes: Theme[];
  sortedAnswers: TextAnswer[];
  maxTheme: number;
  hot: Theme | null;
  top: Theme | null;
  onView: (view: "themes" | "answers") => void;
  onSort: (sort: "asc" | "desc") => void;
  onFilter: (score: number) => void;
  onShowAnswers: () => void;
}) {
  return (
    <>
      <section className={`fr-card ${top ? "fr-c7" : "fr-c12"}`} ref={refEl}>
        <div className="fr-ch">
          <h2>{field.label}</h2>
          <span className="fr-chip">
            Long text · {visibleCount} answer{visibleCount === 1 ? "" : "s"}
            {ratingFilter > 0 && spec ? ` · rated ${scoreLabel(spec, ratingFilter)}` : ""}
          </span>
        </div>
        <div className="fr-ctl">
          <div className="fr-sg" aria-label="View">
            <Button
              variant="ghost"
              type="button"
              aria-pressed={view === "themes"}
              onClick={() => onView("themes")}
            >
              Themes
            </Button>
            <Button
              variant="ghost"
              type="button"
              aria-pressed={view === "answers"}
              onClick={() => onView("answers")}
            >
              Answers
            </Button>
          </div>
          {spec && (
            <div className="fr-sg" aria-label="Sort by rating">
              <Button
                variant="ghost"
                type="button"
                aria-pressed={sort === "asc"}
                onClick={() => onSort("asc")}
              >
                Lowest rating first
              </Button>
              <Button
                variant="ghost"
                type="button"
                aria-pressed={sort === "desc"}
                onClick={() => onSort("desc")}
              >
                Highest first
              </Button>
            </div>
          )}
        </div>
        {spec && (
          <div className="fr-fl" aria-label="Filter by rating">
            <Button
              variant="ghost"
              type="button"
              aria-pressed={ratingFilter === 0}
              onClick={() => onFilter(0)}
            >
              All {answers.length}
            </Button>
            {Array.from({ length: spec.scale }, (_, i) => i + 1).map((score) => {
              const count = answers.filter((a) => a.score === score).length;
              return (
                <Button
                  variant="ghost"
                  key={score}
                  type="button"
                  aria-pressed={ratingFilter === score}
                  disabled={count === 0}
                  onClick={() => onFilter(score)}
                >
                  {scoreLabel(spec, score)} {count}
                </Button>
              );
            })}
          </div>
        )}
        {visibleCount === 0 ? (
          <p className="fr-note">No answers match this filter.</p>
        ) : view === "answers" ? (
          <ul className="fr-al">
            {sortedAnswers.slice(0, 20).map((answer, i) => (
              <li key={i} className="fr-it">
                <span
                  className="fr-rt"
                  title={answer.score !== null ? `Rated ${answer.score}` : "No rating"}
                >
                  {answer.score !== null && spec ? scoreLabel(spec, answer.score) : "–"}
                </span>
                <span className="fr-tx">
                  “{answer.text}”
                  <small>
                    {groupThemes(answers).find((theme) => theme.answers.includes(answer))?.label}
                  </small>
                </span>
              </li>
            ))}
            {sortedAnswers.length > 20 && (
              <li className="fr-note">
                +{sortedAnswers.length - 20} more — export the CSV to see all.
              </li>
            )}
          </ul>
        ) : (
          themes.map((theme) => (
            <div key={theme.label} className={`fr-th${theme === hot ? " fr-hot" : ""}`}>
              <div className="fr-r">
                <span>
                  {theme.label}
                  {theme.average !== null && spec && (
                    <em className="fr-rb" title="Average rating">
                      {scoreLabel(spec, Math.max(1, Math.round(theme.average)))}{" "}
                      {theme.average.toFixed(1)}
                    </em>
                  )}
                </span>
                <span>
                  {theme.answers.length} · {Math.round((theme.answers.length / visibleCount) * 100)}
                  %
                </span>
              </div>
              <q>{theme.answers[0].text}</q>
              <div className="fr-track">
                <div
                  className={theme.isOther ? "fr-other" : undefined}
                  style={{ width: `${(theme.answers.length / maxTheme) * 100}%` }}
                />
              </div>
            </div>
          ))
        )}
      </section>
      {top && (
        <aside className="fr-card fr-c5 fr-focus">
          <span className="fr-chip">Top request</span>
          <h2>{top.label}</h2>
          <div className="fr-pct">{Math.round((top.answers.length / answers.length) * 100)}%</div>
          <p>
            of answers ask for it, {top.answers.length} of {answers.length} participants
          </p>
          <Button variant="ghost" type="button" className="fr-go-btn" onClick={onShowAnswers}>
            View answers <ArrowUpRight className="h-4 w-4" />
          </Button>
        </aside>
      )}
    </>
  );
}

/** Choice / yes-no / short-text summaries keep their simple counts in a bento card. */
function OtherFieldCard({
  field,
  responses,
}: {
  field: FeedbackField;
  responses: { answers: { field_key: string; value: unknown }[] }[];
}) {
  const values = responses
    .map((response) => response.answers.find((a) => a.field_key === field.key)?.value)
    .filter((value) => value !== undefined && value !== null && value !== "");
  if (values.length === 0) return null;

  if (
    field.type === "single_choice" ||
    field.type === "dropdown" ||
    field.type === "multiple_choice" ||
    field.type === "yes_no" ||
    field.type === "rating"
  ) {
    const counts = new Map<string, number>();
    for (const value of values) {
      const items = Array.isArray(value) ? value : [value];
      for (const item of items) {
        const key = answerText(item);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return (
      <section className="fr-card fr-c12">
        <div className="fr-ch">
          <h2>{field.label}</h2>
          <span className="fr-chip">
            {values.length} answer{values.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className="fr-fl">
          {[...counts.entries()].map(([option, count]) => (
            <span key={option} className="fr-chip">
              {option} · {count}
            </span>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="fr-card fr-c12">
      <div className="fr-ch">
        <h2>{field.label}</h2>
        <span className="fr-chip">
          {values.length} answer{values.length === 1 ? "" : "s"}
        </span>
      </div>
      <ul className="fr-al">
        {values.slice(0, 20).map((value, i) => (
          <li key={i} className="fr-it">
            <span className="fr-tx">“{answerText(value)}”</span>
          </li>
        ))}
        {values.length > 20 && (
          <li className="fr-note">+{values.length - 20} more — export the CSV to see all.</li>
        )}
      </ul>
    </section>
  );
}

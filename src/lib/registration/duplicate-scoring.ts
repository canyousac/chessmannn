// Phase 2.2 — duplicate detection scoring (ADR-0027 §4).
//
// A pure scorer over *supplied* candidates. It never queries the database: the
// service layer selects candidates by indexed columns and passes them in.
// Cost is linear in the number of candidates.

export type DuplicateSignal =
  | "external_id"
  | "email"
  | "phone"
  | "dob"
  | "name_exact"
  | "name_fuzzy"
  | "rating"
  | "club"
  | "federation";

export type DuplicateConfidence = "exact" | "high" | "medium" | "low" | "none";

export interface DuplicateSubject {
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  dob?: string | null;
  rating?: number | null;
  federation?: string | null;
  club?: string | null;
  externalId?: string | null;
}

export interface DuplicateCandidate extends DuplicateSubject {
  /** Stable identifier of the existing registration or player. */
  id: string;
}

export interface DuplicateMatchedField {
  signal: DuplicateSignal;
  weight: number;
  /** 0..1 — 1 for exact signals, a similarity ratio for fuzzy name matches. */
  similarity: number;
  contribution: number;
}

export interface DuplicateMatch {
  candidateId: string;
  /** 0..1, rounded to four decimals for deterministic comparisons. */
  score: number;
  confidence: DuplicateConfidence;
  matchedFields: readonly DuplicateMatchedField[];
  reason: string;
}

export interface DuplicateScoringOptions {
  /** Minimum score to report at all. Default 0.3. */
  threshold?: number;
  /** Fuzzy-name similarity floor before the signal counts. Default 0.82. */
  fuzzyNameThreshold?: number;
  /** Cap on returned matches, applied after sorting. Default: all. */
  limit?: number;
}

const WEIGHTS: Readonly<Record<DuplicateSignal, number>> = {
  external_id: 1,
  email: 0.9,
  phone: 0.75,
  name_exact: 0.6,
  name_fuzzy: 0.45,
  dob: 0.4,
  rating: 0.2,
  club: 0.15,
  federation: 0.1,
};

/**
 * Saturation point: the accumulated weight at which a candidate is considered a
 * certain duplicate. Deliberately far below the sum of all weights, because a
 * matching external ID — or a matching email plus name — is already conclusive
 * and should not be diluted by unmatched soft signals.
 */
const SATURATION_WEIGHT = 1.5;

const NON_ALNUM = /[^a-z0-9]+/g;

/** Diacritic-folded, case-folded, token-sorted name key. Deterministic. */
export function normalizeName(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(NON_ALNUM, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .sort()
    .join(" ");
}

export function normalizeEmail(value: string | null | undefined): string {
  return value ? value.trim().toLowerCase() : "";
}

/** Keeps digits only, then compares on the last 9 digits to survive prefixes. */
export function normalizePhone(value: string | null | undefined): string {
  if (!value) return "";
  const digits = value.replace(/\D+/g, "");
  return digits.length > 9 ? digits.slice(-9) : digits;
}

function normalizeCode(value: string | null | undefined): string {
  return value ? value.trim().toLowerCase() : "";
}

/** Levenshtein distance with two rolling rows — O(a*b) time, O(b) space. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let previous = new Array<number>(b.length + 1);
  let current = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) previous[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j += 1) {
      const cost = ai === b.charCodeAt(j - 1) ? 0 : 1;
      const deletion = previous[j]! + 1;
      const insertion = current[j - 1]! + 1;
      const substitution = previous[j - 1]! + cost;
      current[j] = Math.min(deletion, insertion, substitution);
    }
    const swap = previous;
    previous = current;
    current = swap;
  }
  return previous[b.length]!;
}

/** 0..1 similarity of two already-normalized name keys. */
export function nameSimilarity(a: string, b: string): number {
  if (a.length === 0 || b.length === 0) return 0;
  if (a === b) return 1;
  const distance = levenshtein(a, b);
  const longest = Math.max(a.length, b.length);
  return round4(1 - distance / longest);
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function confidenceFor(score: number, signals: ReadonlySet<DuplicateSignal>): DuplicateConfidence {
  const nameMatched = signals.has("name_exact") || signals.has("name_fuzzy");
  if (signals.has("external_id")) return "exact";
  if (signals.has("email") && nameMatched) return "exact";
  if (score >= 0.6) return "high";
  if (score >= 0.4) return "medium";
  if (score > 0) return "low";
  return "none";
}

const SIGNAL_LABELS: Readonly<Record<DuplicateSignal, string>> = {
  external_id: "external ID",
  email: "email",
  phone: "phone",
  dob: "date of birth",
  name_exact: "name",
  name_fuzzy: "similar name",
  rating: "rating",
  club: "club",
  federation: "federation",
};

/** Scores one candidate against the subject. Pure and allocation-light. */
export function scoreCandidate(
  subject: DuplicateSubject,
  candidate: DuplicateCandidate,
  options: DuplicateScoringOptions = {},
): DuplicateMatch {
  const fuzzyThreshold = options.fuzzyNameThreshold ?? 0.82;
  const matched: DuplicateMatchedField[] = [];

  const push = (signal: DuplicateSignal, similarity: number) => {
    const weight = WEIGHTS[signal];
    matched.push({ signal, weight, similarity, contribution: round4(weight * similarity) });
  };

  const subjectExternal = normalizeCode(subject.externalId);
  if (subjectExternal && subjectExternal === normalizeCode(candidate.externalId)) {
    push("external_id", 1);
  }

  const subjectEmail = normalizeEmail(subject.email);
  if (subjectEmail && subjectEmail === normalizeEmail(candidate.email)) push("email", 1);

  const subjectPhone = normalizePhone(subject.phone);
  if (subjectPhone.length >= 7 && subjectPhone === normalizePhone(candidate.phone))
    push("phone", 1);

  const subjectName = normalizeName(subject.fullName);
  const candidateName = normalizeName(candidate.fullName);
  if (subjectName && candidateName) {
    if (subjectName === candidateName) {
      push("name_exact", 1);
    } else {
      const similarity = nameSimilarity(subjectName, candidateName);
      if (similarity >= fuzzyThreshold) push("name_fuzzy", similarity);
    }
  }

  if (subject.dob && subject.dob === candidate.dob) push("dob", 1);

  if (
    typeof subject.rating === "number" &&
    typeof candidate.rating === "number" &&
    subject.rating === candidate.rating
  ) {
    push("rating", 1);
  }

  const subjectClub = normalizeCode(subject.club);
  if (subjectClub && subjectClub === normalizeCode(candidate.club)) push("club", 1);

  const subjectFederation = normalizeCode(subject.federation);
  if (subjectFederation && subjectFederation === normalizeCode(candidate.federation)) {
    push("federation", 1);
  }

  const total = matched.reduce((sum, item) => sum + item.contribution, 0);
  const score = round4(Math.min(1, total / SATURATION_WEIGHT));
  const signals = new Set(matched.map((item) => item.signal));
  const confidence = confidenceFor(score, signals);

  matched.sort((a, b) => b.contribution - a.contribution || a.signal.localeCompare(b.signal));

  const reason =
    matched.length === 0
      ? "No matching fields"
      : `Matches on ${matched.map((item) => SIGNAL_LABELS[item.signal]).join(", ")}`;

  return {
    candidateId: candidate.id,
    score,
    confidence,
    matchedFields: Object.freeze(matched),
    reason,
  };
}

export interface DuplicateReport {
  /** Matches at or above the threshold, best first. */
  matches: readonly DuplicateMatch[];
  best: DuplicateMatch | null;
  highestConfidence: DuplicateConfidence;
}

/** Scores every supplied candidate. Linear in candidates. */
export function scoreDuplicates(
  subject: DuplicateSubject,
  candidates: readonly DuplicateCandidate[],
  options: DuplicateScoringOptions = {},
): DuplicateReport {
  const threshold = options.threshold ?? 0.3;
  const matches: DuplicateMatch[] = [];

  for (const candidate of candidates) {
    const match = scoreCandidate(subject, candidate, options);
    if (match.matchedFields.length > 0 && match.score >= threshold) matches.push(match);
  }

  matches.sort((a, b) => b.score - a.score || a.candidateId.localeCompare(b.candidateId));
  const limited = options.limit === undefined ? matches : matches.slice(0, options.limit);

  return {
    matches: Object.freeze(limited),
    best: limited[0] ?? null,
    highestConfidence: limited[0]?.confidence ?? "none",
  };
}

export type DuplicatePolicyDecision = "accept" | "warn" | "block";

/**
 * Maps a report onto the form's `duplicate_policy`. `block` only blocks on an
 * exact-confidence match, so a coincidental name clash never locks a registrant
 * out.
 */
export function applyDuplicatePolicy(
  policy: "block" | "warn" | "allow",
  report: DuplicateReport,
): DuplicatePolicyDecision {
  if (policy === "allow" || report.best === null) return "accept";
  if (policy === "block") return report.highestConfidence === "exact" ? "block" : "warn";
  return "warn";
}

export const DUPLICATE_SIGNAL_WEIGHTS = Object.freeze({ ...WEIGHTS });

// Reusable smart identifier field (FIDE / AICF / KSCA). Debounced lookup
// against server provider adapters, accessible combobox results, and an
// explicit verified-vs-manual state. Never shows records that did not come
// from the provider response.

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, ExternalLink, Loader2, PencilLine, RotateCw, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { classifyQuery, isValidIdentifier } from "@/lib/player-lookup/query";
import {
  PROVIDERS,
  type IdentifierProvider,
  type PlayerLookupResponse,
  type PlayerLookupResult,
} from "@/lib/player-lookup/types";
import { lookupPlayerIdentifier } from "@/services/player-lookup/lookup.functions";

const DEBOUNCE_MS = 350;

export type ManualEntryPolicy = "allowed" | "blocked";

export interface SmartIdentifierFieldProps {
  provider: IdentifierProvider;
  /** Current identifier value (the stored answer). */
  value: string;
  onValueChange: (value: string | null) => void;
  /** Called when a verified result is chosen. */
  onSelect?: (result: PlayerLookupResult) => void;
  /** Initially selected verified result, if known. */
  selected?: PlayerLookupResult | null;
  manualEntry?: ManualEntryPolicy;
  id?: string;
  invalid?: boolean;
  disabled?: boolean;
  describedBy?: string;
  className?: string;
  inputClassName?: string;
  /** Group/manual creation must validate invalid typed IDs, not discard them. */
  preserveInvalidInput?: boolean;
  required?: boolean;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function ratingLine(r: PlayerLookupResult): string {
  const parts = [
    r.ratings.standard ? `Std ${r.ratings.standard}` : null,
    r.ratings.rapid ? `Rpd ${r.ratings.rapid}` : null,
    r.ratings.blitz ? `Blz ${r.ratings.blitz}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Unrated";
}

export function SmartIdentifierField({
  provider,
  value,
  onValueChange,
  onSelect,
  selected: selectedProp = null,
  manualEntry = "allowed",
  id,
  invalid,
  disabled,
  describedBy,
  className,
  inputClassName,
  preserveInvalidInput = false,
  required = false,
}: SmartIdentifierFieldProps) {
  const info = PROVIDERS[provider];
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const listId = `${inputId}-list`;
  const statusId = `${inputId}-status`;

  const [text, setText] = useState(value ?? "");
  const [selected, setSelected] = useState<PlayerLookupResult | null>(selectedProp);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);

  // Reset when the parent changes the value from outside (e.g. form reset).
  const lastEmitted = useRef<string | null>(value || null);
  useEffect(() => {
    const v = value || null;
    if (v !== lastEmitted.current) {
      lastEmitted.current = v;
      setText(v ?? "");
      setSelected(null);
    }
  }, [value]);
  const emit = (v: string | null) => {
    lastEmitted.current = v;
    onValueChange(v);
  };

  const debounced = useDebounced(text, DEBOUNCE_MS);
  const classified = useMemo(() => classifyQuery(provider, debounced), [provider, debounced]);
  const searchable =
    info.supportsLookup && !selected && (classified.kind === "id" || classified.kind === "name");

  const query = useQuery({
    queryKey: ["player-lookup", provider, debounced.trim().toLowerCase()],
    queryFn: (): Promise<PlayerLookupResponse> =>
      lookupPlayerIdentifier({ data: { provider, query: debounced.trim() } }),
    enabled: searchable,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const response = searchable ? query.data : undefined;
  const results = response?.status === "ok" ? response.results : [];
  const loading = searchable && (query.isFetching || text !== debounced);
  const isVerified = !!selected && selected.externalId === value;

  useEffect(() => setActive(results.length ? 0 : -1), [results.length]);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  function choose(r: PlayerLookupResult) {
    setSelected(r);
    setText(r.externalId);
    setOpen(false);
    emit(r.externalId);
    onSelect?.(r);
  }

  function clear() {
    setSelected(null);
    setText("");
    emit(null);
  }

  function handleText(next: string) {
    setText(next);
    setSelected(null);
    setOpen(true);
    const trimmed = next.trim();
    // Only numeric/ID-shaped text becomes the stored value; a name query is
    // a search, not an identifier.
    if (trimmed === "") emit(null);
    else if (provider !== "fide" && manualEntry === "allowed") {
      // Manual federation IDs are not name searches. Keep invalid input too
      // so submission validation reports it instead of silently losing it.
      emit(trimmed);
    } else if (preserveInvalidInput && !(provider === "fide" && /^[\p{L} .,'-]+$/u.test(trimmed)))
      emit(trimmed);
    else if (manualEntry === "allowed" && /^[A-Za-z0-9/-]+$/.test(trimmed) && /\d/.test(trimmed))
      emit(trimmed);
    else emit(null);
  }

  const showList = open && searchable && text.trim().length > 0;

  let status: React.ReactNode = null;
  if (isVerified && selected) {
    status = (
      <span className="text-primary inline-flex items-center gap-1">
        <BadgeCheck className="size-3.5" aria-hidden />
        Verified · {selected.sourceLabel}
        {selected.lastVerifiedAt ? ` (${selected.lastVerifiedAt.slice(0, 7)})` : ""}
        {selected.sourceUrl ? (
          <a
            href={selected.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
          >
            profile <ExternalLink className="size-3" aria-hidden />
          </a>
        ) : null}
      </span>
    );
  } else if (value) {
    const valid = isValidIdentifier(provider, value);
    status = (
      <span
        className={cn(
          "inline-flex items-center gap-1",
          valid ? "text-muted-foreground" : "text-destructive",
        )}
      >
        <PencilLine className="size-3.5" aria-hidden />
        {valid
          ? `Entered manually — not verified`
          : provider === "fide"
            ? "FIDE IDs contain digits only."
            : "Use letters, digits, / or - (3–30 characters)."}
      </span>
    );
  } else if (!info.supportsLookup && info.unavailableMessage) {
    status = <span className="text-muted-foreground">{info.unavailableMessage}</span>;
  } else if (info.supportsNameSearch) {
    status = <span className="text-muted-foreground">Type a FIDE ID or a player name.</span>;
  }

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <div className="relative">
        <Input
          id={inputId}
          role={info.supportsLookup ? "combobox" : undefined}
          aria-autocomplete={info.supportsLookup ? "list" : undefined}
          aria-expanded={info.supportsLookup ? showList : undefined}
          aria-controls={info.supportsLookup ? listId : undefined}
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          aria-invalid={invalid || undefined}
          aria-required={required || undefined}
          aria-describedby={[describedBy, statusId].filter(Boolean).join(" ")}
          autoComplete="off"
          inputMode={info.supportsNameSearch ? "text" : provider === "fide" ? "numeric" : "text"}
          className={cn("pr-9", inputClassName)}
          placeholder={info.placeholder}
          maxLength={info.supportsLookup ? 80 : 30}
          disabled={disabled}
          value={text}
          onFocus={() => setOpen(true)}
          onChange={(e) => handleText(e.target.value)}
          onKeyDown={(e) => {
            if (!showList || results.length === 0) {
              if (e.key === "Escape") setOpen(false);
              return;
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => (a + 1) % results.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a - 1 + results.length) % results.length);
            } else if (e.key === "Enter" && active >= 0) {
              e.preventDefault();
              const result = results[active];
              if (result) choose(result);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        <span className="absolute inset-y-0 right-2 flex items-center">
          {loading ? (
            <Loader2 className="text-muted-foreground size-4 animate-spin" aria-hidden />
          ) : text && !disabled ? (
            <button
              type="button"
              onClick={clear}
              className="text-muted-foreground hover:text-foreground rounded p-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              aria-label={isVerified ? `Change ${info.label}` : `Clear ${info.label}`}
            >
              <X className="size-4" />
            </button>
          ) : null}
        </span>
      </div>

      {showList ? (
        <div
          className="bg-popover text-popover-foreground absolute z-50 mt-1 max-h-72 w-full overflow-y-auto rounded-md border shadow-lg"
          aria-live="polite"
        >
          {loading && results.length === 0 ? (
            <p className="text-muted-foreground px-3 py-2 text-sm">Searching…</p>
          ) : response?.status === "ok" && results.length === 0 ? (
            <p className="text-muted-foreground px-3 py-2 text-sm">
              {provider === "fide" && response.coverage === "IND"
                ? "Not found in the imported India-only FIDE list. The player may still have a FIDE ID from another federation."
                : "No matching players."}
              {manualEntry === "allowed" ? " You can enter the ID manually." : ""}
            </p>
          ) : response && response.status !== "ok" ? (
            <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <span
                className={
                  response.status === "invalid" ? "text-destructive" : "text-muted-foreground"
                }
              >
                {response.message}
              </span>
              {response.status === "error" || response.status === "rate_limited" ? (
                <button
                  type="button"
                  className="text-primary inline-flex items-center gap-1 font-medium"
                  onClick={() => void query.refetch()}
                >
                  <RotateCw className="size-3.5" aria-hidden /> Retry
                </button>
              ) : null}
            </div>
          ) : query.isError ? (
            <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Lookup failed.</span>
              <button
                type="button"
                className="text-primary inline-flex items-center gap-1 font-medium"
                onClick={() => void query.refetch()}
              >
                <RotateCw className="size-3.5" aria-hidden /> Retry
              </button>
            </div>
          ) : null}
          {results.length > 0 ? (
            <ul id={listId} role="listbox" aria-label={`${info.label} matches`}>
              {results.map((r, i) => (
                <li
                  key={r.externalId}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={cn(
                    "cursor-pointer px-3 py-2 text-sm",
                    i === active ? "bg-accent text-accent-foreground" : "",
                  )}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(r);
                  }}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-medium">
                      {r.title ? `${r.title} ` : ""}
                      {r.name}
                    </span>
                    <span className="text-muted-foreground shrink-0 tabular-nums">
                      {r.externalId}
                    </span>
                  </div>
                  <div className="text-muted-foreground text-xs">
                    {[r.federation, r.birthYear ? `b. ${r.birthYear}` : null, ratingLine(r)]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <p id={statusId} className="mt-1 min-h-4 text-xs" aria-live="polite">
        {status}
      </p>
    </div>
  );
}

// Starred (pinned) top-level rows on the Tournaments list.
// Stars are a per-user display preference stored in the starred_rows table,
// so they sync across the signed-in user's devices; the workspace lists,
// queries and permissions stay untouched.
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  listRowPositions,
  listStarredRows,
  saveRowPositions,
  toggleStarredRow,
  type RowPosition,
  type StarredRow,
} from "@/services/tournament/starred.functions";

export type StarredRowKind = "event" | "tournament";

export function starredRowKey(kind: StarredRowKind, id: string): string {
  return `${kind}:${id}`;
}

function parseStarredRowKey(key: string): StarredRow | null {
  const separator = key.indexOf(":");
  if (separator <= 0) return null;
  const kind = key.slice(0, separator);
  if (kind !== "event" && kind !== "tournament") return null;
  return { kind, target_id: key.slice(separator + 1) };
}

/** Starred rows pin to the top of the list; relative order inside each group is kept. */
export function starredFirst<T>(items: readonly T[], isStarred: (item: T) => boolean): T[] {
  const starred: T[] = [];
  const rest: T[] = [];
  for (const item of items) {
    (isStarred(item) ? starred : rest).push(item);
  }
  return [...starred, ...rest];
}

const STARRED_QUERY_KEY = ["starred-rows"] as const;

export function useStarredRows() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: STARRED_QUERY_KEY,
    queryFn: async (): Promise<StarredRow[]> => {
      try {
        return await listStarredRows();
      } catch {
        // Signed out (demo) or the migration is not applied yet: no stars.
        return [];
      }
    },
    staleTime: 60_000,
  });
  const starred = useMemo(
    () => new Set((query.data ?? []).map((row) => starredRowKey(row.kind, row.target_id))),
    [query.data],
  );
  const mutation = useMutation({
    mutationFn: (row: StarredRow) => toggleStarredRow({ data: row }),
    onMutate: async (row) => {
      await queryClient.cancelQueries({ queryKey: STARRED_QUERY_KEY });
      const previous = queryClient.getQueryData<StarredRow[]>(STARRED_QUERY_KEY);
      const key = starredRowKey(row.kind, row.target_id);
      queryClient.setQueryData<StarredRow[]>(STARRED_QUERY_KEY, (old = []) =>
        old.some((entry) => starredRowKey(entry.kind, entry.target_id) === key)
          ? old.filter((entry) => starredRowKey(entry.kind, entry.target_id) !== key)
          : [...old, row],
      );
      return { previous };
    },
    onError: (error, _row, context) => {
      queryClient.setQueryData(STARRED_QUERY_KEY, context?.previous ?? []);
      const message = error instanceof Error ? error.message : "";
      toast.error(
        /unauthorized/i.test(message)
          ? "Sign in to keep your stars in sync across devices."
          : message || "The star could not be saved.",
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: STARRED_QUERY_KEY }),
  });
  const toggle = (key: string) => {
    const row = parseStarredRowKey(key);
    if (row) mutation.mutate(row);
  };
  return { starred, toggle };
}

/**
 * Applies the user's manual order: rows never placed by hand come first
 * (keeping the incoming newest-first order), then placed rows by position.
 * Stars still pin on top afterwards via starredFirst.
 */
export function applyManualOrder<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  positions: ReadonlyMap<string, number>,
): T[] {
  const unplaced: T[] = [];
  const placed: Array<{ item: T; position: number }> = [];
  for (const item of items) {
    const position = positions.get(keyOf(item));
    if (position === undefined) unplaced.push(item);
    else placed.push({ item, position });
  }
  placed.sort((a, b) => a.position - b.position);
  return [...unplaced, ...placed.map((entry) => entry.item)];
}

const POSITIONS_QUERY_KEY = ["row-positions"] as const;

export function useRowPositions() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: POSITIONS_QUERY_KEY,
    queryFn: async (): Promise<RowPosition[]> => {
      try {
        return await listRowPositions();
      } catch {
        return [];
      }
    },
    staleTime: 60_000,
  });
  const positions = useMemo(
    () =>
      new Map(
        (query.data ?? []).map((row) => [starredRowKey(row.kind, row.target_id), row.position]),
      ),
    [query.data],
  );
  const mutation = useMutation({
    mutationFn: (rows: StarredRow[]) => saveRowPositions({ data: { rows } }),
    onMutate: async (rows) => {
      await queryClient.cancelQueries({ queryKey: POSITIONS_QUERY_KEY });
      const previous = queryClient.getQueryData<RowPosition[]>(POSITIONS_QUERY_KEY);
      const next = new Map(
        (previous ?? []).map((row) => [starredRowKey(row.kind, row.target_id), row]),
      );
      rows.forEach((row, index) =>
        next.set(starredRowKey(row.kind, row.target_id), { ...row, position: index }),
      );
      queryClient.setQueryData<RowPosition[]>(POSITIONS_QUERY_KEY, [...next.values()]);
      return { previous };
    },
    onError: (error, _rows, context) => {
      queryClient.setQueryData(POSITIONS_QUERY_KEY, context?.previous ?? []);
      const message = error instanceof Error ? error.message : "";
      toast.error(
        /unauthorized/i.test(message)
          ? "Sign in to keep your order in sync across devices."
          : message || "The new order could not be saved.",
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: POSITIONS_QUERY_KEY }),
  });
  const saveOrder = (keys: string[]) => {
    const rows = keys.map(parseStarredRowKey).filter((row): row is StarredRow => row !== null);
    mutation.mutate(rows);
  };
  return { positions, saveOrder };
}

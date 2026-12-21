/** Toggle a player without dropping the rest of the current selection. */
export function togglePlayerSelection(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Select or clear visible players while preserving selections outside the filter. */
export function toggleVisiblePlayers(selected: ReadonlySet<string>, ids: string[]): Set<string> {
  const clear = ids.length > 0 && ids.every((id) => selected.has(id));
  const next = new Set(selected);
  for (const id of ids) {
    if (clear) next.delete(id);
    else next.add(id);
  }
  return next;
}

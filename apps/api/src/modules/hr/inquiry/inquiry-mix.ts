// Several groups dealt out as one list, a row from each in turn, so that every page shows people of
// every group that still has some. PURE: which row stands where follows from the counts alone, so a
// page is read without reading the pages before it.

/** How many rows of each group stand among the first `end` of the mixed list. */
export const dealt = (counts: readonly number[], end: number): number[] => {
  const taken = counts.map(() => 0);
  let left = end;
  let open = counts.flatMap((count, i) => (count > 0 ? [i] : []));
  while (left > 0 && open.length > 0) {
    // Every group still open gives the same number, until the smallest runs out or the rows do.
    const least = Math.min(...open.map((i) => (counts[i] ?? 0) - (taken[i] ?? 0)));
    const rounds = Math.min(least, Math.floor(left / open.length));
    if (rounds === 0) {
      for (const i of open.slice(0, left)) taken[i] = (taken[i] ?? 0) + 1;
      return taken;
    }
    for (const i of open) taken[i] = (taken[i] ?? 0) + rounds;
    left -= rounds * open.length;
    open = open.filter((i) => (taken[i] ?? 0) < (counts[i] ?? 0));
  }
  return taken;
};

/** The groups, in order, of the rows from `start` up to `end`. */
export const order = (counts: readonly number[], start: number, end: number): number[] => {
  const total = counts.reduce((sum, n) => sum + n, 0);
  const groups: number[] = [];
  let before = dealt(counts, start);
  for (let at = start; at < Math.min(end, total); at += 1) {
    const after = dealt(counts, at + 1);
    groups.push(after.findIndex((n, i) => n > (before[i] ?? 0)));
    before = after;
  }
  return groups;
};

// What an edit form does with a save refused because the record moved. Administrative Affairs', shared
// since Marketing's forms do the same.
/**
 * The form a stale save rebases on: the record as it now is, with what the reader changed since the
 * form opened laid over it. A box the reader did not touch takes the other person's value, so the
 * next Save sends only the reader's own changes and never undoes the other save; a box both changed
 * keeps the reader's typing, which they can see before pressing Save again.
 */
export const carryEdits = <F extends object>(opened: F, typed: F, fresh: F): F => {
  // Compared by value, so a list (a supplier's categories or contacts) counts as changed only when
  // what it holds differs — a form rebuilt from the same record is not an edit.
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const mine = Object.fromEntries(
    Object.entries(typed).filter(([key, value]) => !same(value, opened[key as keyof F])),
  );
  return { ...fresh, ...mine };
};

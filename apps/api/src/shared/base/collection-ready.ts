// Bring a collection into being, with its indexes, BEFORE the first write that needs them.
//
// `autoIndex` is off in production, and the deploy's index step only reports unless an operator
// switches it on, while a unique index is often a register's only race guard: two people typing
// «قطعه» and «قطعة» at the same moment both pass the service's own check. A module's seed builds
// its indexes first (`syncDeclaredIndexes`), but that build never throws. So a repository holds one
// of these and awaits it before its first write: a failed build refuses the write instead of letting
// the duplicates in, and the next write tries again. And a write inside a transaction must not be
// what creates the collection, which older servers refuse outright.
//
// Written by IT for its mobile lines, and copied by Administrative Affairs and Compliance, because
// a module imports no other module; one place since Marketing became the fourth to need it.

/** What a model offers for this — named structurally, so no repository has to widen its type. */
interface Indexable {
  createIndexes(): Promise<unknown>;
}

/**
 * Once per process: the first caller builds, every later one waits on the same promise. A failure
 * is forgotten, so the next write tries again instead of inheriting the error forever.
 */
export const collectionReady = (model: Indexable): (() => Promise<void>) => {
  let ready: Promise<void> | null = null;
  return async () => {
    ready ??= model.createIndexes().then(
      () => undefined,
      (error: unknown) => {
        ready = null;
        throw error;
      },
    );
    await ready;
  };
};

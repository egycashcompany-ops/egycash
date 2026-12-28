/**
 * One at a time, in the order asked, however many callers ask at once.
 *
 * People are imported several together (`run.ts`), and some steps are only right alone. The next caller
 * waits for the one before it, whether it worked or failed; its own answer or error goes back to it.
 */
export const inTurn = (): (<T>(step: () => Promise<T>) => Promise<T>) => {
  let last: Promise<unknown> = Promise.resolve();
  return (step) => {
    const mine = last.then(step);
    last = mine.catch(() => undefined);
    return mine;
  };
};

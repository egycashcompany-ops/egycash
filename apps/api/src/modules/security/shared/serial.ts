// «م» — the gate logs' running number (SEC-5, design §3.3, §3.4).
//
// PER BRANCH AND PER YEAR, because that is what the owner's sheets print: a branch's visitor book
// starts at 1 each January, and «م» on a day's page is the number a guard reads back over the
// phone. One series per `visitor:<branch>:<year>`, `equipment:<branch>:<year>` and
// `incident:<branch>:<year>`, built on the shared counter factory rather than a third hand-rolled
// one.
//
// A BRANCHLESS ROW gets the series `:none:` rather than a branch's. A visit recorded by somebody
// whose grant reaches the whole company and who named no branch is rare and real; sharing a series
// with one branch's book would put a stranger's number in the middle of it.
//
// NO TRANSACTION, and that is a decision. The number is taken and then the row is written, so a
// refused write leaves a GAP in the series. For an accounting document that would be unacceptable
// and the administration module takes its numbers inside the caller's transaction for exactly that
// reason — but «م» on a gate sheet is a readable handle, not a figure anything is reconciled
// against. A missing 184 in a year's visitor book costs nobody anything, and introducing
// transactions into this module to prevent it would be paying in complexity for tidiness.
import { defineCounter } from '../../../shared/base/counter';

const counter = defineCounter('SecurityCounter', 'security_counters');

/** The model, for the module's index list — never written through directly. */
export const SecurityCounterModel = counter.model;

let ready: Promise<void> | null = null;
/**
 * Build `ux_counter_key` before the first write that needs it.
 *
 * `autoIndex` is off in production, and the upsert that creates a counter is only safe once the
 * unique index exists: without it, two guards opening a visit in the same second would insert two
 * counters for one key and the series would hand every number out twice. Once per process; a
 * failure is forgotten so the next write tries again.
 */
const ensureIndexes = async (): Promise<void> => {
  ready ??= SecurityCounterModel.createIndexes().then(
    () => undefined,
    () => {
      ready = null;
    },
  );
  await ready;
};

/** The series key for one branch's year — `:none:` for a row with no branch. */
export const serialKey = (
  series: 'visitor' | 'equipment' | 'incident',
  branchId: string | null,
  year: number,
) => `${series}:${branchId ?? 'none'}:${String(year)}`;

/** The next «م» for this series, this branch, this year. */
export const nextSerial = async (
  series: 'visitor' | 'equipment' | 'incident',
  branchId: string | null,
  year: number,
): Promise<number> => {
  const key = serialKey(series, branchId, year);
  await ensureIndexes();
  await counter.ensure(key, 0);
  return counter.next(key);
};

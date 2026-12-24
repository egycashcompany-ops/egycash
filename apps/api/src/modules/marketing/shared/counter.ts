// The module's running numbers: `marketing_counters`, one row per series, so far the client's code
// (design §12.1). Bookkeeping, not business data.
//
// `ensureCounter` runs OUTSIDE the transaction, since it may create the row; `nextNumber` INSIDE it,
// as its first write, so a refused create gives its number back. Both rest on `ux_counter_key`,
// without which two processes could each insert the counter and hand every number out twice.
import { type ClientSession } from 'mongoose';
import { collectionReady } from '../../../shared/base/collection-ready';
import { defineCounter } from '../../../shared/base/counter';

const counter = defineCounter('MarketingCounter', 'marketing_counters');

/** The model, for the module's index list — never written through. */
export const MarketingCounterModel = counter.model;

const ensureCollection = collectionReady(MarketingCounterModel);

/** The counter of `key`, made to exist and stand at least at `floor`; never lowered. */
export const ensureCounter = async (key: string, floor: number): Promise<void> => {
  await ensureCollection();
  await counter.ensure(key, floor);
};

export const nextNumber = (key: string, session: ClientSession): Promise<number> =>
  counter.next(key, session);

// The Fleet module's specs read the app as a reader who chose Arabic-Indic digits («الأرقام»).
//
// Fleet writes Latin figures whatever the reader chose (the owner's decision of 8 December 2026,
// decision 4: «keep it exactly as it is»), so its specs are left exactly as they are, and they are
// run under the HARDEST reader for that rule: one whose every other screen is Arabic-Indic. That is
// also the reader those specs were written against — several of them use the shared helpers as
// "the Arabic-Indic the other modules write" — so they keep their meaning word for word.
//
// Every other spec runs under the default, Latin. A vitest setup file (`vitest.config.ts`), not a
// spec, and nothing in the app imports it.
import { expect } from 'vitest';

const FLEET_SPEC = /[\\/]src[\\/]modules[\\/]fleet[\\/]/u;

if (FLEET_SPEC.test(expect.getState().testPath ?? '')) {
  const [{ store }, { setDigits }] = await Promise.all([
    import('../../store'),
    import('../../store/digitsSlice'),
  ]);
  store.dispatch(setDigits('arab'));
}

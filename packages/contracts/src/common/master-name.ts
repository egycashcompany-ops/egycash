// The name of a master row — a unit, a supplier, a client, a pricing area. Administrative Affairs'
// rule (administration-module-design §2.1), shared since Marketing names its rows the same way.
import { z } from 'zod';
import { foldName } from './fold-name.js';
import { utf16Max } from './zod-compat.js';

/** The longest a master row's name may be, in either language. */
export const MASTER_NAME_MAX = 200;

/**
 * Both languages required, trimmed so a trailing space is not a second name, and strict so a stray
 * key is refused rather than dropped. The Arabic must keep something once folded: a name of tatweel
 * or harakat alone folds to an empty key, which the database cannot store as a name and every such
 * name would share.
 */
export const MasterNameSchema = z
  .object({
    ar: z
      .string()
      .trim()
      .min(1)
      .check(utf16Max(MASTER_NAME_MAX))
      .refine((ar) => foldName(ar) !== '', {
        message: 'the Arabic name needs a letter or a digit, not marks alone',
      }),
    en: z.string().trim().min(1).check(utf16Max(MASTER_NAME_MAX)),
  })
  .strict();

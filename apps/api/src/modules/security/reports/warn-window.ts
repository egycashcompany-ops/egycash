// The licence warning window — ONE definition, read by both things that need it (SEC-6, §5.3).
//
// The dashboard counts «رخص تقترب من الانتهاء» at read time and the nightly sweep announces the
// same licences. They are two readers of one rule, and the rule has to be one piece of code: a
// dashboard that counted the window in instants while the sweep counted it in Cairo days would
// disagree by up to a day at the edge — the screen saying five and the notifications naming four,
// with nothing to tell a clerk which was right.
//
// CAIRO DAYS, like every other date in this system. A licence expires on a DATE, so «sixty days
// from today» is a date too, and `addDaysYmd` is how this codebase adds days to one.
import { addDaysYmd, SECURITY_LICENCE_WARN_DAYS_DEFAULT, ymdToUtcDate } from '@ecms/contracts';
import { settingsService } from '../../../platform/settings';

/** Organization scope — a warn window is a company policy, not any one reader's preference. */
const ORG = { userId: null, branchId: null };

/**
 * The configured window, in days, or the default.
 *
 * A stored value that is not a non-negative number is treated as unset rather than as zero: zero
 * is a real choice with a real meaning («no early warning»), and reading a corrupt row as that
 * choice would silently switch the warnings off.
 */
export const warnDays = async (key: string): Promise<number> => {
  const days = await settingsService.resolve<number>(key, ORG);
  return typeof days === 'number' && days >= 0 ? days : SECURITY_LICENCE_WARN_DAYS_DEFAULT;
};

/**
 * The last expiry date inside the window — everything on or before it is in the renewal queue.
 *
 * Inclusive of the day itself, and of every day before it: a licence that lapsed last year is
 * still something the department has to deal with, so the queue is «lapsed or due soon» rather
 * than a band with a floor.
 */
export const warnWindowEnd = (today: string, window: number): Date =>
  ymdToUtcDate(addDaysYmd(today, window));

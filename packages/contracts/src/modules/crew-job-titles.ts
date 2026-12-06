// Which job titles are crew titles, and of which board — pure, so Operations and ATM ask one rule
// without importing each other (docs/12-planning/atm-crew-board.md §18).
//
// The owner, 2026-12-06: «دى انواع القادة وانواع الاخصائيين اللى انا عاوزخم يظهر فى نقل الاموال و
// الصراف الالى انت مدخل عدد اكبر من اللى المفروض يكون موجود ف عدل الجزائيه» — with HR's «الوظيفة»
// filter listing exactly these seven titles:
//   · «قائد طاقم» — the cash-transfer leader;
//   · «قائد طاقم صراف الى» — the ATM leader;
//   · «أخصائي نقل أموال», «اخصائى نقل اموال مندوب خ…» — cash-transfer specialists;
//   · «اخصائى صراف الى», «اخصائى صراف الى ( تحميل )», «اخصائى صراف الى ( موتوسيـ…» — ATM specialists.
//
// THE RULE. The two leaders are their titles EXACTLY. A specialist is any title that STARTS WITH
// «أخصائي نقل أموال» (cash transfer) or «أخصائي صراف آلي» (ATM), the start ending at a word's end
// («أخصائي صراف آلية» is no ATM specialist). Prefixes because two of the seven are cut off on the
// owner's screen: their whole names are not known here, and a prefix takes them as HR wrote them
// without inventing the rest. Anything else — no title included — is no crew title.
//
// THE SPELLING. The Arabic name (HR's list shows it), folded as `isAtmDepartmentName` folds a
// department's (`arabic-name-fold.ts`: diacritics and tatweel dropped, the hamza forms, final ya /
// alef maqsura and ta marbuta folded, runs of spaces one), and the brackets' spacing — «( تحميل )»,
// «(تحميل)» and «الى(تحميل)» read alike. The English name is not read. NAMES ONLY: no id, no code,
// no flag — the owner named the titles, not a catalogue setting.
import type { AtmCrewRole } from './atm-crew.js';
import { foldArabic } from './arabic-name-fold.js';

/** The four crew titles' kinds: each board's leader and its specialists. */
export const CREW_JOB_TITLE_KINDS = [
  'citLeader',
  'citSpecialist',
  'atmLeader',
  'atmSpecialist',
] as const;
export type CrewJobTitleKind = (typeof CREW_JOB_TITLE_KINDS)[number];

/** A name folded for this rule: the shared fold, then the brackets' spacing. */
const foldTitle = (name: string): string =>
  foldArabic(name)
    .replace(/\s*\(\s*/g, ' (')
    .replace(/\s*\)/g, ')')
    .trim();

/** The owner's titles, folded once. */
const CIT_LEADER = foldTitle('قائد طاقم');
const ATM_LEADER = foldTitle('قائد طاقم صراف آلي');
const CIT_SPECIALIST = foldTitle('أخصائي نقل أموال');
const ATM_SPECIALIST = foldTitle('أخصائي صراف آلي');

/** Does `folded` start with `prefix`, the prefix ending at a word's end (no letter or digit next)? */
const startsWithWord = (folded: string, prefix: string): boolean =>
  folded.startsWith(prefix) && !/^[\p{L}\p{N}]/u.test(folded.slice(prefix.length));

/** What a job title's Arabic name makes its holder: a crew leader or specialist of a board, or none. */
export const crewJobTitleKind = (name: string | null | undefined): CrewJobTitleKind | null => {
  if (name == null) return null;
  const folded = foldTitle(name);
  if (folded === '') return null;
  if (folded === ATM_LEADER) return 'atmLeader';
  if (folded === CIT_LEADER) return 'citLeader';
  if (startsWithWord(folded, CIT_SPECIALIST)) return 'citSpecialist';
  if (startsWithWord(folded, ATM_SPECIALIST)) return 'atmSpecialist';
  return null;
};

/** A cash-transfer crew title: «قائد طاقم», or a title starting with «أخصائي نقل أموال». */
export const isCitCrewJobTitle = (name: string | null | undefined): boolean => {
  const kind = crewJobTitleKind(name);
  return kind === 'citLeader' || kind === 'citSpecialist';
};

/** An ATM crew title: «قائد طاقم صراف آلي», or a title starting with «أخصائي صراف آلي». */
export const isAtmCrewJobTitle = (name: string | null | undefined): boolean => {
  const kind = crewJobTitleKind(name);
  return kind === 'atmLeader' || kind === 'atmSpecialist';
};

/**
 * The ATM role a title gives (§18): the ATM leader title «قائد», an ATM specialist title «أخصائي»,
 * anything else none. «القادة والأخصائيون» overrides it where it records a role (`atmCrewRoleOf`).
 */
export const atmCrewRoleOfJobTitle = (name: string | null | undefined): AtmCrewRole | null => {
  const kind = crewJobTitleKind(name);
  return kind === 'atmLeader' ? 'leader' : kind === 'atmSpecialist' ? 'specialist' : null;
};

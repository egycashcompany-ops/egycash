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
// THE RULE. The five titles the screen shows in full are matched EXACTLY: the two leaders,
// «أخصائي نقل أموال», «اخصائى صراف الى» and «اخصائى صراف الى ( تحميل )». The two it cuts off are
// matched by their START as shown — «اخصائى نقل اموال مندوب خ» and «اخصائى صراف الى ( موتوسي» —
// because their whole names are not known here, and a start takes them as HR wrote them without
// inventing the rest. Anything else — a title that only starts with a specialist's name
// («أخصائي نقل أموال - خزينة»), no title — is no crew title: the owner asked for these seven and no
// more.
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

/** The owner's titles shown in full, folded once: each is matched exactly. */
const CIT_LEADER = foldTitle('قائد طاقم');
const ATM_LEADER = foldTitle('قائد طاقم صراف آلي');
const CIT_SPECIALIST = foldTitle('أخصائي نقل أموال');
const ATM_SPECIALISTS = [foldTitle('أخصائي صراف آلي'), foldTitle('أخصائي صراف آلي ( تحميل )')];

/**
 * The two titles the owner's screen cuts off, as far as it shows them — «اخصائى نقل اموال مندوب خ…»
 * and «اخصائى صراف الى ( موتوسيـ…» — spelled formally (the fold reads both alike; the cut's tatweel
 * goes).
 */
const CIT_SPECIALIST_CUT = foldTitle('أخصائي نقل أموال مندوب خ');
const ATM_SPECIALIST_CUT = foldTitle('أخصائي صراف آلي ( موتوسيـ');

/** What a job title's Arabic name makes its holder: a crew leader or specialist of a board, or none. */
export const crewJobTitleKind = (name: string | null | undefined): CrewJobTitleKind | null => {
  if (name == null) return null;
  const folded = foldTitle(name);
  if (folded === '') return null;
  if (folded === ATM_LEADER) return 'atmLeader';
  if (folded === CIT_LEADER) return 'citLeader';
  if (folded === CIT_SPECIALIST || folded.startsWith(CIT_SPECIALIST_CUT)) return 'citSpecialist';
  if (ATM_SPECIALISTS.includes(folded) || folded.startsWith(ATM_SPECIALIST_CUT)) {
    return 'atmSpecialist';
  }
  return null;
};

/** A cash-transfer crew title: «قائد طاقم», «أخصائي نقل أموال» or «اخصائى نقل اموال مندوب خ…». */
export const isCitCrewJobTitle = (name: string | null | undefined): boolean => {
  const kind = crewJobTitleKind(name);
  return kind === 'citLeader' || kind === 'citSpecialist';
};

/** An ATM crew title: «قائد طاقم صراف آلي», or one of the three «اخصائى صراف الى» titles. */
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

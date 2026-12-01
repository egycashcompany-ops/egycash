// Which HR department is the ATM department, by its NAME — pure, so two modules can ask it without
// importing each other (docs/12-planning/atm-crew-board.md §5.5, DC-17).
//
// MOVED UNCHANGED from `apps/api/src/modules/atm/leaders/leader-list.ts`, which re-exports it: the
// ATM leader list draws its names from the ATM department when nothing is ticked on /atm/settings,
// and the CIT crew board's unconfigured fallback must leave the same people out. Operations imports
// nothing of ATM, so the test lives here.
//
// The legacy list was every working employee of the department NAMED «الصراف الالى»
// (contad_app.js:1110-1112). The test reads the name the way an Arabic typist writes it: «الصراف
// الآلي», «الصراف الالى», «الصرافات الآلية», «إدارة الصراف الآلي», or ATM in English.
import { type LocalizedString } from '../common/index.js';

/** Diacritics and tatweel dropped, the hamza forms, final ya and ta marbuta folded. */
const foldArabic = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[ً-ْٰـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();

/** «صراف آلي», «الصراف الآلي», «الصرافات الآلية» — folded. */
const ARABIC_ATM = /صراف(?:ات)?\s+(?:ال)?الي/;
/** «ATM», «ATMs», «Automated Teller …» — a whole word, so «Treatment» is not one. */
const ENGLISH_ATM = /\bATMs?\b|\bautomated\s+teller/i;

/** Is this department the ATM department, by its name — in either language? */
export const isAtmDepartmentName = (name: LocalizedString): boolean =>
  ARABIC_ATM.test(foldArabic(name.ar)) ||
  ARABIC_ATM.test(foldArabic(name.en)) ||
  ENGLISH_ATM.test(name.en) ||
  ENGLISH_ATM.test(name.ar);

// Which screen a crew-plan piece is drawn on — «لوحة التشغيلة» (a DAY's plan) or «الطاقم الثابت» (the
// dateless list each day is seeded from, Round 27: «عاوزك تخلى شاشة الطاقم الثابت نفس شكل لوحة التشغيل»).
//
// The two screens share every piece — the chips, the pools, a slot's list, the person's card, the
// van's card — and differ in two things only, both facts about a DAY:
//   · the WORDS that name the screen: a chip on the board is «في التشغيلة», on the standing crew «في
//     الطاقم الثابت»; dropping it on a pool takes it off the one or the other (`scopedKey`);
//   · the DAY'S FACTS: his attendance on the day (HR's absent / on leave) and the van's drivers (the
//     Fleet roster of the day). A dateless list has neither, so its cards leave both lines out
//     rather than say «no absence on record» or «—» about a day nobody chose.
// The board needs no provider: the default is the board, so nothing it draws changes.
//
// A THIRD SCREEN, «لوحة تشغيلة الصراف الآلي» (`atm`, docs/12-planning/atm-crew-board.md §10.3–§10.4,
// P4): the ATM board draws the same pieces over its own rows. It shows a day, so it keeps the day's
// facts; it says five of the board's words in its own (`ATM_WORDS` — «القائد», not «قائد الطاقم»);
// its people have no Operations requirement record, so the cards show none of those flags; and a
// person's phone is read with ATM's own view key. The two Operations screens read as before.
import { createContext, useContext } from 'react';

export type CrewPlanScope = 'board' | 'standing' | 'atm';

const ScopeContext = createContext<CrewPlanScope>('board');

/** Wrap a screen's crew-plan pieces: «الطاقم الثابت» passes `standing`, the ATM board `atm`. */
export const CrewPlanScopeProvider = ScopeContext.Provider;

export const useCrewPlanScope = (): CrewPlanScope => useContext(ScopeContext);

/**
 * Does this screen show the facts of a day — attendance, the van's drivers? The board, and the ATM
 * board (a day's plan too); not «الطاقم الثابت», a dateless list.
 */
export const showsDayFacts = (scope: CrewPlanScope): boolean => scope !== 'standing';

/**
 * Does this screen show the Operations requirement flags — what a person holds («يحمل») on his
 * card? Not on ATM: its crew is the leader list's people, with no «متطلبات الطاقم» record (A5).
 */
export const showsRequirementFlags = (scope: CrewPlanScope): boolean => scope !== 'atm';

/** The permission a card asks before it shows a person's phone: the screen's own view key. */
export const crewReadKey = (scope: CrewPlanScope): string =>
  scope === 'atm' ? 'atmCrew.view' : 'operationsCrew.view';

/**
 * The words that name the board («التشغيلة»), said of the standing crew on its own screen. Every
 * other key is the board's own, shared as it is.
 */
const STANDING_WORDS: Readonly<Record<string, string>> = {
  'operations.crewPlan.card.seat': 'operations.standingCrew.plan.card.seat',
  'operations.crewPlan.card.unseated': 'operations.standingCrew.plan.card.unseated',
  'operations.crewPlan.pools.dropBack': 'operations.standingCrew.plan.pools.dropBack',
  'operations.crewPlan.pools.returnPicked': 'operations.standingCrew.plan.pools.returnPicked',
  'operations.crewPlan.picker.section.seated': 'operations.standingCrew.plan.picker.seated',
  // Round 34 G — why the screen is read only, on `ViewOnlyMark` (the standing crew's hint line went).
  'operations.crewPlan.viewOnly': 'operations.standingCrew.viewOnly',
};

/**
 * The board's words the ATM board says in its own (App. A.3): its leader is «القائد», its pools are
 * filled from «القادة والأخصائيون» and the branch's crew, its searches find «اسم الشهرة» too (§27),
 * and its view-only line names its own permission. Every other key is the board's own, shared as it is.
 */
const ATM_WORDS: Readonly<Record<string, string>> = {
  'operations.crewPlan.columns.captain': 'atm.crew.columns.leader',
  'operations.crewPlan.pools.empty.captains': 'atm.crew.pools.emptyLeaders',
  'operations.crewPlan.pools.empty.specialists': 'atm.crew.pools.emptySpecialists',
  'operations.crewPlan.pools.search': 'atm.crew.pools.search',
  'operations.crewPlan.viewOnly': 'atm.crew.viewOnly',
};

/** The key a shared piece asks for on this screen. */
export const scopedKey = (scope: CrewPlanScope, key: string): string =>
  scope === 'standing'
    ? (STANDING_WORDS[key] ?? key)
    : scope === 'atm'
      ? (ATM_WORDS[key] ?? key)
      : key;

/** Every key the standing crew says in the board's place — for the i18n spec. */
export const STANDING_WORD_KEYS: readonly string[] = Object.values(STANDING_WORDS);

/** Every key the ATM board says in the board's place — for `atm/atm-i18n.spec.ts`. */
export const ATM_WORD_KEYS: readonly string[] = Object.values(ATM_WORDS);

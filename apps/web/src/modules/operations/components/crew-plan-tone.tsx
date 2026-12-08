// One more role, drawn in its own tone (P7, docs/12-planning/atm-crew-board.md §21, RT-11, RT-16).
//
// The ATM board's «احتياطي» (the owner, 2026-12-08: «الاحتياطى يظهر مكان القائد بس فى الاخر خالص لون
// مختلف عن القادة») reaches the shared crew pieces as a «قائد» — `atmCrewMember`'s `isCaptain` — so
// every rule they apply (his pool, his marks, the slots he fits) reads him as CIT's captain. Only his
// COLOUR and his WORDS differ, and only the page knows who he is: it says so through this context.
// `has` names the people drawn in `look` — the chip's fill, pale (away, in a pool) and flat (under
// the ✕), the dot (a pool's tail heading, a slot list's strip, «تبديل»), the slot list's avatar
// (`mark`) and the card's role pill (`pill`) — `wordKey` is his role's word (the chip's accessible
// name ends « — {word}», the card's pill says it, a slot list's strip ends «ثم {word}»), and
// `heldKey` the words of his held ring in a slot he does not fit.
//
// OPT-IN, default none (§10.4's rule): «لوحة التشغيلة» and «الطاقم الثابت» never provide it, so every
// piece draws exactly as before there.
import { createContext, useContext } from 'react';

/** The tokens one extra role is drawn with — Tailwind classes, light and dark. */
export interface CrewPlanExtraLook {
  fill: string;
  pale: string;
  flat: string;
  dot: string;
  mark: string;
  pill: string;
}

export interface CrewPlanExtraRole {
  /** Is this person drawn in the extra tone? */
  has: (employeeId: string) => boolean;
  look: CrewPlanExtraLook;
  /** The i18n key of the role's word. */
  wordKey: string;
  /** The i18n key of a held ring's words, in place of `operations.crewPlan.wrongSlot.held.*`. */
  heldKey: string;
}

const ExtraRoleContext = createContext<CrewPlanExtraRole | null>(null);

/** Wrap a screen's crew pieces: the ATM board passes its reserves; the CIT screens nothing. */
export const CrewPlanExtraRoleProvider = ExtraRoleContext.Provider;

export const useCrewPlanExtraRole = (): CrewPlanExtraRole | null => useContext(ExtraRoleContext);

/** The extra role for this person, or null — he is drawn as his CIT role. */
export const useExtraRoleOf = (employeeId: string): CrewPlanExtraRole | null => {
  const extra = useCrewPlanExtraRole();
  return extra !== null && extra.has(employeeId) ? extra : null;
};

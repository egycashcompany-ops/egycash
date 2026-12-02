// Which step a licence may take next, and which of those must say why (SEC-2).
//
// Derived from the CONTRACT's transition map rather than restated here: the server refuses an
// illegal move with a 422, and a screen that offered one would be offering a refusal. A step added
// to the chain appears in the dialog by itself.
//
// The two moves that must say why are the ones somebody asks about later — the station's refusal,
// and a correction walking the chain backwards. The server demands the reason either way; this is
// what makes the field appear before the clerk presses anything.
import {
  PROFESSIONAL_LICENCE_STATUSES,
  PROFESSIONAL_LICENCE_TRANSITIONS,
  type ProfessionalLicenceStatus,
} from '@ecms/contracts';

/** The steps this licence may move to, in the vocabulary's own order. */
export const stepsFrom = (from: ProfessionalLicenceStatus): readonly ProfessionalLicenceStatus[] =>
  PROFESSIONAL_LICENCE_STATUSES.filter((status) =>
    PROFESSIONAL_LICENCE_TRANSITIONS[from].includes(status),
  );

/**
 * Does this move have to say why?
 *
 * The refusal, and any step that goes back along the chain. `rejected` is not "after" `issued`
 * even though it sits last in the vocabulary, so it is named rather than compared — the same
 * reading `movesBackwards` takes on the server.
 */
export const stepNeedsReason = (
  from: ProfessionalLicenceStatus,
  to: ProfessionalLicenceStatus,
): boolean => {
  if (to === 'rejected') return true;
  if (from === 'rejected') return false;
  const order = PROFESSIONAL_LICENCE_STATUSES;
  return order.indexOf(to) < order.indexOf(from);
};

/**
 * The step the chain would take next — what the dialog opens on, because it is what a clerk
 * presses nine times out of ten.
 *
 * Strictly LATER in the chain, and never the refusal: a refusal is a thing the station did, not
 * the usual next move, and offering it as the default would make it one press away. Null at the
 * end of a cycle («صادرة», «مرفوضة»), where the only moves left are the undo.
 */
export const nextStepOf = (from: ProfessionalLicenceStatus): ProfessionalLicenceStatus | null => {
  const order = PROFESSIONAL_LICENCE_STATUSES;
  return (
    stepsFrom(from).find((to) => to !== 'rejected' && order.indexOf(to) > order.indexOf(from)) ??
    null
  );
};

// How the platform turns three numbers an employee typed into an account — WITHOUT knowing what
// an employee is.
//
// «تفعيل الحساب» matches a company employee code, a mobile and a national ID. The platform holds
// none of those three concepts: it holds users, and the workforce belongs to the module that owns
// it. So HR PUSHES a resolver in at boot and the platform asks it — the direction
// `portal-identities.ts`, `external-surfaces.ts` and `file-authorizers.ts` already established.
// Nothing in this folder imports a module, and a deployment where HR forgot to register simply
// cannot activate anybody: the fail-closed answer.
//
// THE RESOLVER ANSWERS IN THREE WORDS, and the shape is the security design.
//
//   · `ready`         — the three matched a current employee, and a login now exists for them.
//   · `phoneMismatch` — the code and the national ID matched; the mobile did not.
//   · `refused`       — everything else, and it does not say which: no such code, a national ID
//                       that does not match, somebody who has left, a module that threw.
//
// `phoneMismatch` is the one answer that says more than "no", and it exists because the owner
// asked for it on 29 November: an employee whose number changed should be told to use the
// registered one or see HR, not stonewalled. The cost is real and is paid deliberately — it
// confirms that a code and national ID belong to a real person — so the CALLER spends an attempt
// budget before showing it, and falls back to `refused` once that budget is gone.
//
// WHETHER THE ACCOUNT MAY ACTUALLY BE ACTIVATED IS NOT THE RESOLVER'S QUESTION. `ready` means
// "this is who they are"; whether that account already has a password — in which case setting a
// new one would be a reset and a takeover — is a credential rule, and credential rules live here
// (`userService.issueSelfActivationToken`).

/** What an employee typed. All three are theirs to know; none is a secret on its own. */
export interface SelfActivationQuery {
  employeeCode: string;
  phone: string;
  nationalId: string;
}

export type SelfActivationOutcome =
  | { kind: 'ready'; userId: string }
  | { kind: 'phoneMismatch' }
  | { kind: 'refused' };

/**
 * The module's answer to "whose account is this, and does a login exist for it".
 *
 * A resolver that throws is a bug in the module; the caller treats it as `refused` rather than
 * letting it change what the screen says.
 */
export type SelfActivationResolver = (query: SelfActivationQuery) => Promise<SelfActivationOutcome>;

const REFUSED: SelfActivationOutcome = { kind: 'refused' };

let resolver: SelfActivationResolver | null = null;

export const registerSelfActivationResolver = (next: SelfActivationResolver): void => {
  resolver = next;
};

/**
 * Resolve, or refuse. Never throws, whatever the module does.
 *
 * No registered resolver and a module that blew up are the same answer, because they are the same
 * answer to the person at the keyboard: nothing happened that tells them anything.
 */
export const resolveSelfActivation = async (
  query: SelfActivationQuery,
): Promise<SelfActivationOutcome> => {
  if (resolver === null) return REFUSED;
  return resolver(query).catch(() => REFUSED);
};

/** Test seam — the registry is process-wide and boot-populated. */
export const clearSelfActivationResolver = (): void => {
  resolver = null;
};

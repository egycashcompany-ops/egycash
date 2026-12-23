// Why «تفعيل الحساب» did not go through, each cause with its own sentence.
//
// The page used to say «these details do not match» to everything but a different mobile: to
// somebody told to wait, to somebody already activated, and to a phone with no connection. People
// whose details were right then typed them again and again (2026-12-22: two thousand refusals in a
// day). What the server will not tell apart stays one sentence (`self-activation.service.ts`).
import { ErrorCodes } from '@ecms/contracts';
import { loginFailure, type FailureLike } from './login-failure';

const BY_CODE: Readonly<Record<string, string>> = {
  [ErrorCodes.AUTH_SELF_ACTIVATION_REFUSED]: 'platform.auth.selfActivation.refused',
  [ErrorCodes.AUTH_SELF_ACTIVATION_PHONE_MISMATCH]: 'platform.auth.selfActivation.phoneMismatch',
  [ErrorCodes.AUTH_SELF_ACTIVATION_ALREADY_ACTIVE]: 'platform.auth.selfActivation.alreadyActive',
  [ErrorCodes.RATE_LIMITED]: 'platform.auth.selfActivation.tooMany',
  // The boxes are checked before anything is sent, so this is one filled in with too little.
  [ErrorCodes.VALIDATION_FAILED]: 'platform.auth.selfActivation.refused',
};

/** `online` is handed in, as in `loginFailure`, whose sentences cover the connection and the server. */
export const selfActivationFailure = (
  error: unknown,
  online: boolean,
): { key: string; params?: Record<string, string> } => {
  const code = (error as FailureLike | null)?.code;
  const key = typeof code === 'string' ? BY_CODE[code] : undefined;
  return key === undefined ? loginFailure(error, online) : { key };
};

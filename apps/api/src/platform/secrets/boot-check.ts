// Production does not boot without a usable secret store (DB-4, owner approval 2026-12-15).
//
// Since the TOTP secret is sealed, signing in depends on the store: an account that must enrol
// cannot enrol without it, and once the plaintext copy is gone (step 2) no six-digit code can be
// checked and no step-up passed. A key ring that does not hold the active key — a typo in
// PLATFORM_ENCRYPTION_ACTIVE_KEY, a key dropped from PLATFORM_ENCRYPTION_KEYS, a key of the wrong
// length — makes the store unavailable. A process that started anyway would serve and lock those
// accounts out.
//
// So the api refuses to start. It exits before it listens, `/health/ready` never answers, the
// deploy fails its healthcheck and Railway keeps the deployment before it serving. The dev key is
// already refused by `env.ts`; this is the case it cannot see, a real key that is not usable.
//
// Development and test are left alone: there an unavailable store refuses each write that needs
// it, as it always has.
import { type SecretStore } from './secret-store';

/** Why this process may not boot with this store, or null when it may. Reads no key material. */
export const secretStoreBootProblem = (input: {
  nodeEnv: string;
  store: Pick<SecretStore, 'providerId' | 'available'>;
}): string | null => {
  if (input.nodeEnv !== 'production') return null;
  if (input.store.available()) return null;
  return `the secret store '${input.store.providerId}' has no usable key: set PLATFORM_ENCRYPTION_KEYS and PLATFORM_ENCRYPTION_ACTIVE_KEY so that the active key is in the ring, with 32 bytes — production does not boot without it, because sign-in depends on it`;
};

/** Throws `secretStoreBootProblem`'s reason; the api calls it before it boots anything. */
export const assertSecretStoreUsable = (input: {
  nodeEnv: string;
  store: Pick<SecretStore, 'providerId' | 'available'>;
}): void => {
  const problem = secretStoreBootProblem(input);
  if (problem !== null) throw new Error(problem);
};

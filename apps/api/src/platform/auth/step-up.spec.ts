// The step-up (ADR-035 §5, offline-mode design §3.3, §3.11): what adding a passkey and setting an
// offline PIN both ask of a signed-in person, in its order — a locked account refused, a wrong
// password refused and counted with the caller's step, the TOTP code checked under the sign-in's
// own per-account bucket.
//
// Real: the argon2 password check (wrapped only so a test can see whether it ran), the TOTP check,
// the platform crypto store the sealed secret opens through (DB-4; watched only, so a test can see
// whether it was asked), and the rate limiter on the in-memory cache the test runtime uses.
// Stubbed: the audit sink, and the failed-password counter the auth service passes in (its lockout
// is the auth service's own, tested with the sign-in). Settings are stubbed only to show that none
// is read.
//
// The clock: `Date` alone stands still, mid-way through a 30-second TOTP step, in every test (see
// `MID_STEP`). The code is checked with no window either side, after the real argon2 check, so on a
// real clock a right code made at the start of a test could be refused as the step turned.
import { Types } from 'mongoose';
import { authenticator } from 'otplib';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { ErrorCodes } from '@ecms/contracts';
import type * as Passwords from '../../shared/utils/passwords';
import type { UserDoc } from '../users';

const world = vi.hoisted(() => ({
  audit: [] as { action: string; changes?: { field: string; new: unknown }[] }[],
  settingReads: [] as string[],
}));

vi.mock('../audit', () => ({
  auditService: {
    record: async (row: { action: string; changes?: { field: string; new: unknown }[] }) => {
      world.audit.push(row);
    },
  },
}));
vi.mock('../settings', () => ({
  settingsService: {
    resolve: async (key: string) => {
      world.settingReads.push(key);
      return false;
    },
  },
}));
vi.mock('../../shared/utils/passwords', async (importOriginal) => {
  const actual = await importOriginal<typeof Passwords>();
  return { ...actual, verifyPassword: vi.fn(actual.verifyPassword) };
});

const { TOTP_GUESS_LIMIT, proveItIsThem } = await import('./step-up');
const { hashPassword, verifyPassword } = await import('../../shared/utils/passwords');
const { consumeRateLimit, hashedKey } = await import('../../infrastructure/redis/rate-limiter');
const { getCache } = await import('../../infrastructure/redis/cache');
const { platformCryptoStore, resetSecretStore, setSecretStore } = await import('../secrets');
const { totpSecretContext } = await import('../users/totp-secret');

type Step = 'passkey-step-up' | 'offline-pin-step-up';
const STEPS: Step[] = ['passkey-step-up', 'offline-pin-step-up'];

const PASSWORD = 'Str0ng#Pass!';
const passwordHash = await hashPassword(PASSWORD);

type Bag = Record<string, unknown>;
const makeUser = (over: Bag = {}, security: Bag = {}): UserDoc =>
  ({
    _id: new Types.ObjectId(),
    email: 'someone@ecms.local',
    status: 'active',
    passwordHash,
    security: { lockedUntil: null, totp: { enabled: false, secret: null }, ...security },
    ...over,
  }) as unknown as UserDoc;

/** An account whose secret is the legacy plaintext only, as every account was before DB-4. */
const totpUser = () => {
  const secret = authenticator.generateSecret();
  return { secret, user: makeUser({}, { totp: { enabled: true, secret } }) };
};

/** An account whose secret is sealed only — no plaintext path at all, as step 2 leaves it. */
const sealedUser = async (sealFor?: string) => {
  const secret = authenticator.generateSecret();
  const _id = new Types.ObjectId();
  const secretRef = await platformCryptoStore.seal(
    secret,
    totpSecretContext(sealFor ?? String(_id)),
  );
  return { secret, user: makeUser({ _id }, { totp: { enabled: true, secretRef } }) };
};

/** The failed-password counter the auth service hands in: what it was asked to count. */
const counted: { userId: string; step: string }[] = [];
const count = async (user: UserDoc, step: Step): Promise<void> => {
  counted.push({ userId: String(user._id), step });
};

const prove = (user: UserDoc, proof: { password: string; totpCode?: string }, step: Step) =>
  proveItIsThem(user, proof, step, count);

const codeOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
  } catch (error) {
    return (error as { code: string }).code;
  }
  throw new Error('expected a refusal');
};

/** A six-digit code that is not the current one. */
const wrongCode = (secret: string): string =>
  String((Number(authenticator.generate(secret)) + 1) % 1_000_000).padStart(6, '0');

/** One TOTP step (30 seconds). */
const STEP_MS = 30_000;

/** The code for `secret` in the step holding `at`, whatever the clock says. */
const codeAt = (secret: string, at: number): string =>
  authenticator.clone({ epoch: at }).generate(secret);

/** The sign-in's TOTP bucket for an account, as `/totp/challenge` keys it (`auth.routes.ts`). */
const signInTotpBucket = (user: UserDoc): string =>
  `rl:auth-totp:${hashedKey(`account:${String(user._id)}`)}`;

const totpRows = () =>
  world.audit.filter((row) => row.action === 'loginFailed').map((row) => row.changes?.[0]?.new);

/**
 * Mid-way through a 30-second step: a code made at a test's start is still the current one after
 * the real (slow) argon2 check. Only `Date` is frozen — argon2, the timers and the in-memory cache
 * run as ever, and the locks below are set relative to this clock.
 */
const MID_STEP = Date.UTC(2026, 11, 6, 9, 0, 15);

/** The store's `open`, watched: what a step-up asked of the store. */
let opened: MockInstance<typeof platformCryptoStore.open>;

beforeAll(() => setSecretStore(platformCryptoStore));
afterAll(() => resetSecretStore());

beforeEach(async () => {
  opened = vi.spyOn(platformCryptoStore, 'open');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MID_STEP);
  world.audit = [];
  world.settingReads = [];
  counted.length = 0;
  vi.mocked(verifyPassword).mockClear();
  await getCache().delByPrefix('rl:');
});

afterEach(() => {
  opened.mockRestore();
  vi.useRealTimers();
});

describe.each(STEPS)('the step-up for %s', (step) => {
  it('refuses a locked account without checking the password, and counts nothing', async () => {
    const user = makeUser({}, { lockedUntil: new Date(Date.now() + 60_000) });
    expect(await codeOf(prove(user, { password: 'wrong-password' }, step))).toBe(
      ErrorCodes.AUTH_ACCOUNT_LOCKED,
    );
    // The right password too: a lock is a lock.
    expect(await codeOf(prove(user, { password: PASSWORD }, step))).toBe(
      ErrorCodes.AUTH_ACCOUNT_LOCKED,
    );
    expect(verifyPassword).not.toHaveBeenCalled();
    expect(counted).toEqual([]);
    expect(world.audit).toEqual([]);
  });

  it('checks the password again once a lock has run out', async () => {
    const user = makeUser({}, { lockedUntil: new Date(Date.now() - 1_000) });
    const receipt = await prove(user, { password: PASSWORD }, step);
    expect(receipt).toMatchObject({ userId: String(user._id), step });
  });

  it('refuses a wrong password and counts it toward the lockout, with its step', async () => {
    const user = makeUser();
    expect(await codeOf(prove(user, { password: 'wrong-password' }, step))).toBe(
      ErrorCodes.AUTH_INVALID_CREDENTIALS,
    );
    expect(counted).toEqual([{ userId: String(user._id), step }]);
    // The counter writes the lockout's own row; the step-up adds none of its own.
    expect(world.audit).toEqual([]);
  });

  it('refuses an account whose password an administrator cleared, and counts nothing', async () => {
    const user = makeUser({ passwordHash: null });
    expect(await codeOf(prove(user, { password: PASSWORD }, step))).toBe(
      ErrorCodes.AUTH_INVALID_CREDENTIALS,
    );
    expect(counted).toEqual([]);
  });

  it('checks the password before the TOTP code: a wrong password spends no code guess', async () => {
    const { secret, user } = totpUser();
    expect(
      await codeOf(
        prove(user, { password: 'wrong-password', totpCode: authenticator.generate(secret) }, step),
      ),
    ).toBe(ErrorCodes.AUTH_INVALID_CREDENTIALS);
    expect(await getCache().get(signInTotpBucket(user))).toBeNull();
    expect(totpRows()).toEqual([]);
  });

  it('refuses a missing, malformed or wrong TOTP code, each with a loginFailed row naming the step', async () => {
    const { secret, user } = totpUser();
    const tries: { password: string; totpCode?: string }[] = [
      { password: PASSWORD },
      { password: PASSWORD, totpCode: '12345' },
      { password: PASSWORD, totpCode: '12345a' },
      // Not folded here: the phone sends ASCII digits, and the contract takes nothing else.
      { password: PASSWORD, totpCode: '١٢٣٤٥٦' },
      { password: PASSWORD, totpCode: wrongCode(secret) },
    ];
    for (const proof of tries) {
      expect(await codeOf(prove(user, proof, step)), JSON.stringify(proof)).toBe(
        ErrorCodes.AUTH_TOTP_INVALID,
      );
    }
    expect(totpRows()).toEqual(tries.map(() => `${step}-totp`));
    // A wrong code is not a wrong password: nothing toward the lockout.
    expect(counted).toEqual([]);

    const receipt = await prove(
      user,
      { password: PASSWORD, totpCode: authenticator.generate(secret) },
      step,
    );
    expect(receipt).toMatchObject({ userId: String(user._id), step });
  });

  it('checks the code against the clock when it is verified (window 0): only that step’s code passes', async () => {
    // A secret whose codes differ in the three steps used here (two random codes match for one
    // secret in a million), so what this test shows does not depend on the draw.
    const codesIn3Steps = (secret: string) =>
      new Set([0, 1, 2].map((n) => codeAt(secret, MID_STEP + n * STEP_MS)));
    let account = totpUser();
    while (codesIn3Steps(account.secret).size < 3) account = totpUser();
    const { secret, user } = account;

    // A right code made in one step and checked in the next is refused: the step turned.
    const code = authenticator.generate(secret);
    vi.setSystemTime(MID_STEP + STEP_MS);
    expect(await codeOf(prove(user, { password: PASSWORD, totpCode: code }, step))).toBe(
      ErrorCodes.AUTH_TOTP_INVALID,
    );
    // Nor is the next step's code taken early.
    expect(
      await codeOf(
        prove(user, { password: PASSWORD, totpCode: codeAt(secret, MID_STEP + 2 * STEP_MS) }, step),
      ),
    ).toBe(ErrorCodes.AUTH_TOTP_INVALID);
    expect(totpRows()).toEqual([`${step}-totp`, `${step}-totp`]);

    const receipt = await prove(
      user,
      { password: PASSWORD, totpCode: authenticator.generate(secret) },
      step,
    );
    expect(receipt).toMatchObject({ userId: String(user._id), step });
  });

  it('answers the eleventh code guess RATE_LIMITED, in the bucket the sign-in’s TOTP step uses', async () => {
    const { secret, user } = totpUser();
    // The same rule and key as `/totp/challenge` (`perSubject('auth-totp', 10, …)`, keyed
    // `account:<id>`): four guesses spent at the sign-in…
    expect(TOTP_GUESS_LIMIT).toEqual({ name: 'auth-totp', windowSeconds: 300, max: 10 });
    for (let i = 0; i < 4; i += 1) {
      await consumeRateLimit(
        { name: 'auth-totp', windowSeconds: 300, max: 10 },
        hashedKey(`account:${String(user._id)}`),
      );
    }
    // …leave six here.
    for (let i = 0; i < 6; i += 1) {
      expect(
        await codeOf(prove(user, { password: PASSWORD, totpCode: wrongCode(secret) }, step)),
      ).toBe(ErrorCodes.AUTH_TOTP_INVALID);
    }
    expect(
      await codeOf(
        prove(user, { password: PASSWORD, totpCode: authenticator.generate(secret) }, step),
      ),
    ).toBe(ErrorCodes.RATE_LIMITED);
    // Refused before the code is read: no row for the eleventh.
    expect(totpRows()).toHaveLength(6);
    // Another account's bucket is its own.
    const other = totpUser();
    const receipt = await prove(
      other.user,
      { password: PASSWORD, totpCode: authenticator.generate(other.secret) },
      step,
    );
    expect(receipt.userId).toBe(String(other.user._id));
  });

  it('passes the right password on an account without TOTP, ignoring any code, and spends no guess', async () => {
    const user = makeUser();
    for (const totpCode of [undefined, '000000', 'not-a-code']) {
      const receipt = await prove(
        user,
        totpCode === undefined ? { password: PASSWORD } : { password: PASSWORD, totpCode },
        step,
      );
      expect(receipt).toMatchObject({ userId: String(user._id), step });
    }
    expect(await getCache().get(signInTotpBucket(user))).toBeNull();
    expect(world.audit).toEqual([]);
    expect(counted).toEqual([]);
  });

  it('passes an account whose secret is sealed only, and one whose secret is still a plaintext only', async () => {
    const sealed = await sealedUser();
    expect('secret' in sealed.user.security.totp).toBe(false);
    const receipt = await prove(
      sealed.user,
      { password: PASSWORD, totpCode: authenticator.generate(sealed.secret) },
      step,
    );
    expect(receipt).toMatchObject({ userId: String(sealed.user._id), step });
    expect(opened).toHaveBeenCalledTimes(1);

    opened.mockClear();
    const legacy = totpUser();
    const again = await prove(
      legacy.user,
      { password: PASSWORD, totpCode: authenticator.generate(legacy.secret) },
      step,
    );
    expect(again).toMatchObject({ userId: String(legacy.user._id), step });
    // Nothing to open: the plaintext is the copy, and no ref sits beside it.
    expect(opened).not.toHaveBeenCalled();
    expect(totpRows()).toEqual([]);
  });

  it('answers INTERNAL for a ref moved from another account: no loginFailed row, nothing toward the lockout', async () => {
    // Sealed for somebody else, then copied onto this account: the context does not match.
    const { secret, user } = await sealedUser(String(new Types.ObjectId()));
    expect(
      await codeOf(
        prove(user, { password: PASSWORD, totpCode: authenticator.generate(secret) }, step),
      ),
    ).toBe(ErrorCodes.INTERNAL);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(totpRows()).toEqual([]);
    expect(world.audit).toEqual([]);
    expect(counted).toEqual([]);
  });

  it('answers INTERNAL for an enabled account with no secret at all — never a step-up on the password alone', async () => {
    for (const totp of [
      { enabled: true, secret: null, secretRef: null },
      { enabled: true },
      { enabled: true, secret: '' },
    ]) {
      const user = makeUser({}, { totp });
      expect(
        await codeOf(prove(user, { password: PASSWORD, totpCode: '123456' }, step)),
        JSON.stringify(totp),
      ).toBe(ErrorCodes.INTERNAL);
      // Without a code it is refused as a missing code, the same as any TOTP account.
      expect(await codeOf(prove(user, { password: PASSWORD }, step))).toBe(
        ErrorCodes.AUTH_TOTP_INVALID,
      );
    }
    expect(counted).toEqual([]);
  });

  it('opens nothing for a wrong password, a malformed code or the eleventh guess', async () => {
    const { secret, user } = await sealedUser();
    expect(
      await codeOf(
        prove(user, { password: 'wrong-password', totpCode: authenticator.generate(secret) }, step),
      ),
    ).toBe(ErrorCodes.AUTH_INVALID_CREDENTIALS);
    for (const totpCode of [undefined, '12345', '12345a', '١٢٣٤٥٦']) {
      const proof =
        totpCode === undefined ? { password: PASSWORD } : { password: PASSWORD, totpCode };
      expect(await codeOf(prove(user, proof, step)), String(totpCode)).toBe(
        ErrorCodes.AUTH_TOTP_INVALID,
      );
    }
    expect(opened).not.toHaveBeenCalled();
    // A well-formed wrong code is the first thing that opens it: the six guesses left are spent.
    for (let i = 0; i < 6; i += 1) {
      expect(
        await codeOf(prove(user, { password: PASSWORD, totpCode: wrongCode(secret) }, step)),
      ).toBe(ErrorCodes.AUTH_TOTP_INVALID);
    }
    expect(opened).toHaveBeenCalledTimes(6);
    opened.mockClear();
    expect(
      await codeOf(
        prove(user, { password: PASSWORD, totpCode: authenticator.generate(secret) }, step),
      ),
    ).toBe(ErrorCodes.RATE_LIMITED);
    expect(opened).not.toHaveBeenCalled();
  });

  it('reads no setting: the passkey switch plays no part in the step-up itself', async () => {
    const { secret, user } = totpUser();
    await codeOf(prove(user, { password: 'wrong-password' }, step));
    await codeOf(prove(user, { password: PASSWORD, totpCode: wrongCode(secret) }, step));
    await prove(makeUser(), { password: PASSWORD }, step);
    expect(world.settingReads).toEqual([]);
  });
});

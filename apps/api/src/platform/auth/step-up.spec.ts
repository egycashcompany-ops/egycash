// The step-up (ADR-035 §5, offline-mode design §3.3, §3.11): what adding a passkey and setting an
// offline PIN both ask of a signed-in person, in its order — a locked account refused, a wrong
// password refused and counted with the caller's step, the TOTP code checked under the sign-in's
// own per-account bucket.
//
// Real: the argon2 password check (wrapped only so a test can see whether it ran), the TOTP check,
// and the rate limiter on the in-memory cache the test runtime uses. Stubbed: the audit sink, and
// the failed-password counter the auth service passes in (its lockout is the auth service's own,
// tested with the sign-in). Settings are stubbed only to show that none is read.
import { Types } from 'mongoose';
import { authenticator } from 'otplib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

const totpUser = () => {
  const secret = authenticator.generateSecret();
  return { secret, user: makeUser({}, { totp: { enabled: true, secret } }) };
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

/** The sign-in's TOTP bucket for an account, as `/totp/challenge` keys it (`auth.routes.ts`). */
const signInTotpBucket = (user: UserDoc): string =>
  `rl:auth-totp:${hashedKey(`account:${String(user._id)}`)}`;

const totpRows = () =>
  world.audit.filter((row) => row.action === 'loginFailed').map((row) => row.changes?.[0]?.new);

beforeEach(async () => {
  world.audit = [];
  world.settingReads = [];
  counted.length = 0;
  vi.mocked(verifyPassword).mockClear();
  await getCache().delByPrefix('rl:');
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
    // The clock stands still mid-way through a 30-second step, so the right code made below is
    // still the right one when the (slow) password check is done.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 11, 6, 9, 0, 15));
    try {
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
    } finally {
      vi.useRealTimers();
    }
  });

  it('answers the eleventh code guess RATE_LIMITED, in the bucket the sign-in’s TOTP step uses', async () => {
    // The clock stands still mid-way through a 30-second step, as in the test above: the right
    // code made for the other account is still the right one when the (slow) password check is
    // done. Left running, a code made in the last moments of a step was refused as it turned.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 11, 6, 9, 0, 15));
    try {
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
    } finally {
      vi.useRealTimers();
    }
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

  it('reads no setting: the passkey switch plays no part in the step-up itself', async () => {
    const { secret, user } = totpUser();
    await codeOf(prove(user, { password: 'wrong-password' }, step));
    await codeOf(prove(user, { password: PASSWORD, totpCode: wrongCode(secret) }, step));
    await prove(makeUser(), { password: PASSWORD }, step);
    expect(world.settingReads).toEqual([]);
  });
});

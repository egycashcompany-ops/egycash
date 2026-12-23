// The attendance credential's ceremonies (D13), against the real WebAuthn verification.
//
// The phone is a software authenticator with a real P-256 key (tests/integration/helpers), so a
// refused signature, origin or user verification is refused by the library's own checks — nothing
// here mocks the cryptography. The challenge cache is the real in-memory one the test runtime uses,
// so single use and the binding to account, session and purpose are exercised for real.
import { createHash, generateKeyPairSync } from 'node:crypto';
import { PasskeyRegistrationResponseSchema } from '@ecms/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  SoftAuthenticator,
  strayChallenge,
} from '../../../tests/integration/helpers/soft-authenticator';
import { logger } from '../../infrastructure/logging/logger';
import { getCache } from '../../infrastructure/redis/cache';
import {
  ATTENDANCE_CREDENTIAL_AUTHENTICATION_PREFIX,
  ATTENDANCE_CREDENTIAL_REGISTRATION_PREFIX,
  attendanceCredentials,
  attendanceUserHandle,
  type AttendanceCredentialOwner,
  type StoredAttendanceCredential,
} from './attendance-credential';
import { relyingParty } from './webauthn-shared';

const { origin, rpID } = relyingParty();

let sequence = 0;
const owner = (): AttendanceCredentialOwner => {
  sequence += 1;
  return {
    userId: `64b000000000000000000${String(sequence).padStart(3, '0')}`,
    sessionId: `65c000000000000000000${String(sequence).padStart(3, '0')}`,
  };
};

const options = (who: AttendanceCredentialOwner) =>
  attendanceCredentials.registrationOptions({
    owner: who,
    userName: 'الحضور · 9910004',
    displayName: 'الحضور · أحمد علي',
    excludeCredentials: [],
  });

/** Register `phone` for `who` the way the card does: options, the phone answers, verify. */
const register = async (
  who: AttendanceCredentialOwner,
  phone = new SoftAuthenticator(false),
): Promise<{ phone: SoftAuthenticator; stored: StoredAttendanceCredential }> => {
  const result = await attendanceCredentials.verifyRegistration({
    owner: who,
    response: phone.register(await options(who), origin),
  });
  if (!result.ok) throw new Error(`registration refused: ${result.reason}`);
  return { phone, stored: result.credential };
};

/** One punch's fingerprint: a challenge for `purpose`, taken back, and the phone's answer to it. */
const answer = async (
  who: AttendanceCredentialOwner,
  phone: SoftAuthenticator,
  stored: StoredAttendanceCredential,
  bend: Parameters<SoftAuthenticator['authenticate']>[2] = {},
) => {
  const issued = await attendanceCredentials.authenticationOptions({
    owner: who,
    purpose: 'punch-in',
    credential: stored,
  });
  const challenge = await attendanceCredentials.takeChallenge({ owner: who, purpose: 'punch-in' });
  if (challenge === null) throw new Error('no challenge');
  return attendanceCredentials.verifyAssertion({
    userId: who.userId,
    challenge,
    response: phone.authenticate(issued, origin, bend),
    credential: stored,
  });
};

describe('registering a phone’s fingerprint credential', () => {
  it('asks for a platform credential, not discoverable, user-verified, with no attestation', async () => {
    const issued = await options(owner());
    expect(issued.rp).toEqual({ id: rpID, name: 'ECMS' });
    expect(issued.authenticatorSelection).toEqual({
      authenticatorAttachment: 'platform',
      residentKey: 'discouraged',
      requireResidentKey: false,
      userVerification: 'required',
    });
    expect(issued.attestation).toBe('none');
    expect(issued.pubKeyCredParams.map((p) => p.alg)).toEqual([-7, -257]);
    expect(issued.user.name).toBe('الحضور · 9910004');
  });

  it('gives the credential its own user handle — never the sign-in passkey’s', async () => {
    const who = owner();
    const issued = await options(who);
    expect(issued.user.id).toBe(
      Buffer.from(attendanceUserHandle(who.userId)).toString('base64url'),
    );
    // A phone keeping one credential per site and handle would otherwise replace the passkey.
    const passkeyHandle = createHash('sha256')
      .update(`ecms-passkey-user:${who.userId}`)
      .digest('base64url');
    expect(issued.user.id).not.toBe(passkeyHandle);
  });

  it('keeps the challenge under its own key, bound to the account and the session', async () => {
    const who = owner();
    await options(who);
    const held = await getCache().get(
      `${ATTENDANCE_CREDENTIAL_REGISTRATION_PREFIX}${who.userId}:${who.sessionId}`,
    );
    expect(held).not.toBeNull();
    expect(ATTENDANCE_CREDENTIAL_REGISTRATION_PREFIX).not.toMatch(/^passkey:/);
    expect(ATTENDANCE_CREDENTIAL_AUTHENTICATION_PREFIX).not.toMatch(/^passkey:/);
  });

  it('verifies the phone’s answer and hands back the credential to keep', async () => {
    const who = owner();
    const phone = new SoftAuthenticator(false);
    const { stored } = await register(who, phone);
    expect(stored.id).toBe(phone.id);
    expect(stored.counter).toBe(0);
    expect(stored.transports).toEqual(['internal', 'hybrid']);
    expect(Buffer.from(stored.publicKey, 'base64url').length).toBeGreaterThan(60);
  });

  // Huawei Browser, with or without Google services: the attestation is whole, the browser's own
  // copy of the authenticator data is an empty buffer. The contract refused it, so no such phone
  // could register (2026-12-23).
  it('registers a phone whose browser leaves its copy of the authenticator data empty', async () => {
    const who = owner();
    const phone = new SoftAuthenticator(false);
    const sent = phone.register(await options(who), origin);
    const response = PasskeyRegistrationResponseSchema.parse({
      ...sent,
      response: { ...sent.response, authenticatorData: '', publicKeyAlgorithm: 0 },
    });
    expect(await attendanceCredentials.verifyRegistration({ owner: who, response })).toMatchObject({
      ok: true,
      credential: { id: phone.id },
    });
  });

  it('logs which check a refused answer failed, and nothing the phone sent', async () => {
    const info = vi.spyOn(logger, 'info');
    const lineFor = async (bend: Parameters<SoftAuthenticator['register']>[2]) => {
      info.mockClear();
      const who = owner();
      const issued = await options(who);
      const response = new SoftAuthenticator(false).register(issued, origin, bend);
      await attendanceCredentials.verifyRegistration({ owner: who, response });
      const line = JSON.stringify(info.mock.calls);
      expect(line).not.toContain(issued.challenge);
      expect(line).not.toContain(response.id);
      return info.mock.calls.at(-1)?.[0];
    };
    expect(await lineFor({ origin: 'https://evil.example' })).toEqual({
      ceremony: 'attendance',
      format: 'none',
      check: 'Unexpected registration response origin',
    });
    expect(await lineFor({ fmt: 'packed', x5c: [new Uint8Array([1, 2, 3])] })).toEqual({
      ceremony: 'attendance',
      format: 'packed',
      check: null,
    });
    info.mockRestore();
  });

  it('takes each challenge once — a second answer to it is expired', async () => {
    const who = owner();
    const phone = new SoftAuthenticator(false);
    const response = phone.register(await options(who), origin);
    expect((await attendanceCredentials.verifyRegistration({ owner: who, response })).ok).toBe(
      true,
    );
    expect(await attendanceCredentials.verifyRegistration({ owner: who, response })).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it('answers only the session that asked', async () => {
    const who = owner();
    const response = new SoftAuthenticator(false).register(await options(who), origin);
    const otherSession = { ...who, sessionId: '65c0000000000000000ffff0' };
    expect(
      await attendanceCredentials.verifyRegistration({ owner: otherSession, response }),
    ).toEqual({ ok: false, reason: 'expired' });
  });

  it('refuses an answer without the fingerprint, from another origin, or with attestation', async () => {
    for (const bend of [
      { noUserVerification: true },
      { origin: 'https://evil.example' },
      { fmt: 'packed', x5c: [new Uint8Array([1, 2, 3])] },
    ]) {
      const who = owner();
      const response = new SoftAuthenticator(false).register(await options(who), origin, bend);
      expect(await attendanceCredentials.verifyRegistration({ owner: who, response })).toEqual({
        ok: false,
        reason: 'invalid',
      });
    }
  });

  it('passes the excluded credentials through as the browser takes them', async () => {
    const issued = await attendanceCredentials.registrationOptions({
      owner: owner(),
      userName: 'x',
      displayName: 'x',
      excludeCredentials: [
        { id: 'AAAA', transports: ['internal'] },
        { id: 'BBBB', transports: [] },
      ],
    });
    expect(issued.excludeCredentials).toEqual([
      { id: 'AAAA', type: 'public-key', transports: ['internal'] },
      { id: 'BBBB', type: 'public-key' },
    ]);
  });
});

describe('a punch’s fingerprint', () => {
  it('names the one registered credential and says when the challenge expires', async () => {
    const who = owner();
    const { stored } = await register(who);
    const now = new Date('2026-11-30T07:00:00.000Z');
    const issued = await attendanceCredentials.authenticationOptions({
      owner: who,
      purpose: 'punch-out',
      credential: stored,
      now,
    });
    expect(issued.allowCredentials).toEqual([
      { id: stored.id, type: 'public-key', transports: ['internal', 'hybrid'] },
    ]);
    expect(issued.userVerification).toBe('required');
    expect(issued.rpId).toBe(rpID);
    expect(issued.origin).toBe(origin);
    expect(issued.expiresAt).toBe('2026-11-30T07:05:00.000Z');
  });

  it('accepts the registered phone’s answer and reports its counter', async () => {
    const who = owner();
    const { phone, stored } = await register(who);
    expect(await answer(who, phone, stored)).toEqual({ verified: true, newCounter: 1 });
  });

  it('takes a challenge once, for its own session and purpose only', async () => {
    const who = owner();
    const { stored } = await register(who);
    await attendanceCredentials.authenticationOptions({
      owner: who,
      purpose: 'punch-in',
      credential: stored,
    });
    // Another purpose, another session and another account find nothing.
    expect(await attendanceCredentials.takeChallenge({ owner: who, purpose: 'punch-out' })).toBe(
      null,
    );
    expect(
      await attendanceCredentials.takeChallenge({
        owner: { ...who, sessionId: '65c0000000000000000ffff1' },
        purpose: 'punch-in',
      }),
    ).toBe(null);
    expect(
      await attendanceCredentials.takeChallenge({
        owner: { ...who, userId: '64b0000000000000000ffff1' },
        purpose: 'punch-in',
      }),
    ).toBe(null);
    const taken = await attendanceCredentials.takeChallenge({ owner: who, purpose: 'punch-in' });
    expect(taken).not.toBeNull();
    expect(await attendanceCredentials.takeChallenge({ owner: who, purpose: 'punch-in' })).toBe(
      null,
    );
  });

  it('refuses a purpose that is not a short lower-case name', async () => {
    await expect(
      attendanceCredentials.takeChallenge({ owner: owner(), purpose: 'punch:in*' }),
    ).rejects.toThrow(/purpose/);
  });

  it('refuses an answer without the fingerprint', async () => {
    const who = owner();
    const { phone, stored } = await register(who);
    expect(await answer(who, phone, stored, { noUserVerification: true })).toEqual({
      verified: false,
    });
  });

  it('refuses another key answering with this credential’s id', async () => {
    const who = owner();
    const { phone, stored } = await register(who);
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    expect(await answer(who, phone, stored, { signWith: privateKey })).toEqual({
      verified: false,
    });
  });

  it('refuses another phone’s credential, whatever it signs', async () => {
    const who = owner();
    const { stored } = await register(who);
    const { phone: other } = await register(owner());
    expect(await answer(who, other, stored)).toEqual({ verified: false });
  });

  it('refuses an answer to a challenge it was not given', async () => {
    const who = owner();
    const { phone, stored } = await register(who);
    const response = phone.authenticate({ challenge: strayChallenge(), rpId: rpID }, origin);
    const challenge = strayChallenge();
    expect(
      await attendanceCredentials.verifyAssertion({
        userId: who.userId,
        challenge,
        response,
        credential: stored,
      }),
    ).toEqual({ verified: false });
  });

  it('refuses a user handle that is not this person’s attendance handle', async () => {
    const who = owner();
    const { phone, stored } = await register(who);
    const passkeyLike = Buffer.from('somebody else').toString('base64url');
    expect(await answer(who, phone, stored, { userHandle: passkeyLike })).toEqual({
      verified: false,
    });
    // No handle at all is fine: the credential is not discoverable, and the id names it.
    expect(await answer(who, phone, stored, { userHandle: null })).toEqual({
      verified: true,
      newCounter: 2,
    });
  });

  it('refuses a counter that went backwards (a cloned authenticator)', async () => {
    const who = owner();
    const { phone, stored } = await register(who);
    expect(await answer(who, phone, { ...stored, counter: 7 })).toEqual({ verified: false });
  });
});

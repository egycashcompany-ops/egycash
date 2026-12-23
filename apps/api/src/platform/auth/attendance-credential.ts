// The attendance credential (D13) — the fingerprint a registered phone answers every punch with.
//
// The same WebAuthn as a sign-in passkey (ADR-035): the same relying party from configuration, the
// same single-use challenges held server-side for five minutes, user verification required in
// both ceremonies, attestation `none`. A different credential for a different job, and what makes
// it different is the point:
//   • PLATFORM ONLY and NOT DISCOVERABLE (`residentKey: 'discouraged'`): it is made on the phone
//     being registered, and a punch challenge names it — the punch never asks «any key for this
//     site», so no other phone's key, and no sign-in passkey, can answer for it;
//   • ITS OWN USER HANDLE (`ecms-attendance-user:<id>`, never the passkey's): a phone keeping one
//     credential per site and user handle (iCloud Keychain, Google Password Manager) would
//     otherwise REPLACE the person's sign-in passkey with this one, or this one with it;
//   • ITS OWN CHALLENGE KEYS (`attendance-credential:reg:` / `attendance-credential:auth:`), bound
//     to the account, the session and — for a punch — the purpose: a sign-in challenge or a passkey
//     registration's can never answer here, nor this session's challenge another session's punch,
//     nor a challenge asked for `in` an `out`;
//   • NOTHING BEYOND THE CEREMONY. These helpers issue challenges and verify answers. They create
//     no session, set no cookie, write no sign-in audit and announce no sign-in: what a verified
//     answer means — a phone registered, a punch accepted — is the caller's to decide and record.
//
// The library is imported here and only in this folder: a module asks for the ceremony, never for
// `@simplewebauthn/server` itself.
import { createHash } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticatorTransportFuture,
} from '@simplewebauthn/server';
import {
  type PasskeyAuthenticationResponse,
  type PasskeyRegistrationResponse,
} from '@ecms/contracts';
import { getCache } from '../../infrastructure/redis/cache';
import {
  ALGORITHMS,
  CEREMONY_TIMEOUT_MS,
  CHALLENGE_TTL_SECONDS,
  RP_NAME,
  acceptableAttestation,
  forLibraryAuthentication,
  forLibraryRegistration,
  logRegistrationRefused,
  relyingParty,
  toBytes,
} from './webauthn-shared';

/** Whose ceremony it is: the signed-in account and the session that asked. */
export interface AttendanceCredentialOwner {
  userId: string;
  sessionId: string;
}

/** A credential as its holder keeps it — what an answer is verified against. */
export interface StoredAttendanceCredential {
  /** base64url credential id. */
  id: string;
  /** base64url COSE public key, as `verifyRegistration` returned it. */
  publicKey: string;
  counter: number;
  transports: readonly string[];
}

export interface AttendanceCredentialDescriptor {
  id: string;
  type: 'public-key';
  transports?: string[];
}

/** The `create()` options, in WebAuthn JSON. */
export interface AttendanceCredentialCreationOptions {
  challenge: string;
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: { type: 'public-key'; alg: number }[];
  timeout: number;
  excludeCredentials: AttendanceCredentialDescriptor[];
  authenticatorSelection: {
    authenticatorAttachment: 'platform';
    residentKey: 'discouraged';
    requireResidentKey: false;
    userVerification: 'required';
  };
  attestation: 'none';
}

/** The `get()` options naming ONE credential, plus the origin the server accepts and the deadline. */
export interface AttendanceCredentialRequestOptions {
  challenge: string;
  rpId: string;
  timeout: number;
  userVerification: 'required';
  allowCredentials: AttendanceCredentialDescriptor[];
  origin: string;
  /** When the challenge stops being accepted. */
  expiresAt: string;
}

/** A registration that verified: the credential to keep. */
export interface VerifiedAttendanceCredential {
  id: string;
  /** base64url COSE public key. */
  publicKey: string;
  counter: number;
  transports: string[];
}

export type AttendanceCredentialRegistrationResult =
  | { ok: true; credential: VerifiedAttendanceCredential }
  /** `expired`: no challenge left for this session (five minutes passed, or it was used). */
  | { ok: false; reason: 'expired' | 'invalid' };

export type AttendanceCredentialAssertionResult =
  { verified: true; newCounter: number } | { verified: false };

/** A purpose names what a challenge may answer (`punch-in`, `punch-out`): lower-case, short. */
const PURPOSE = /^[a-z0-9-]{1,32}$/;

/** The key prefixes — distinct from the passkey's `passkey:auth:` / `passkey:reg:`. */
export const ATTENDANCE_CREDENTIAL_REGISTRATION_PREFIX = 'attendance-credential:reg:';
export const ATTENDANCE_CREDENTIAL_AUTHENTICATION_PREFIX = 'attendance-credential:auth:';

const registrationKey = (owner: AttendanceCredentialOwner): string =>
  `${ATTENDANCE_CREDENTIAL_REGISTRATION_PREFIX}${owner.userId}:${owner.sessionId}`;
const authenticationKey = (owner: AttendanceCredentialOwner, purpose: string): string =>
  `${ATTENDANCE_CREDENTIAL_AUTHENTICATION_PREFIX}${owner.userId}:${owner.sessionId}:${purpose}`;

const assertPurpose = (purpose: string): void => {
  if (!PURPOSE.test(purpose)) throw new Error(`invalid attendance credential purpose: ${purpose}`);
};

/**
 * The WebAuthn `user.id` of a person's attendance credentials: stable, one-way, and NOT the
 * passkey's (`ecms-passkey-user:`) — see the note at the top for why sharing it would cost the
 * person their sign-in passkey.
 */
export const attendanceUserHandle = (userId: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(createHash('sha256').update(`ecms-attendance-user:${userId}`).digest());

const descriptor = (credential: {
  id: string;
  transports?: readonly string[] | undefined;
}): AttendanceCredentialDescriptor =>
  credential.transports === undefined || credential.transports.length === 0
    ? { id: credential.id, type: 'public-key' }
    : { id: credential.id, type: 'public-key', transports: [...credential.transports] };

/** What a challenge was issued to, as it is kept in the cache. */
interface HeldChallenge {
  challenge: string;
  userId: string;
  sessionId: string;
  purpose?: string;
}

const readHeld = (raw: string | null): HeldChallenge | null => {
  if (raw === null) return null;
  try {
    const held = JSON.parse(raw) as Partial<HeldChallenge>;
    return typeof held.challenge === 'string' &&
      typeof held.userId === 'string' &&
      typeof held.sessionId === 'string'
      ? (held as HeldChallenge)
      : null;
  } catch {
    return null;
  }
};

const sameOwner = (held: HeldChallenge, owner: AttendanceCredentialOwner): boolean =>
  held.userId === owner.userId && held.sessionId === owner.sessionId;

export const attendanceCredentials = {
  /**
   * A registration challenge for this account and session, single-use, five minutes. A platform
   * credential, not discoverable, with the fingerprint required and no attestation.
   */
  async registrationOptions(input: {
    owner: AttendanceCredentialOwner;
    /** What the phone's key list names the credential (the person will see it there). */
    userName: string;
    displayName: string;
    excludeCredentials: readonly { id: string; transports?: readonly string[] | undefined }[];
  }): Promise<AttendanceCredentialCreationOptions> {
    const { rpID } = relyingParty();
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID,
      userName: input.userName,
      userDisplayName: input.displayName,
      userID: attendanceUserHandle(input.owner.userId),
      timeout: CEREMONY_TIMEOUT_MS,
      attestationType: 'none',
      excludeCredentials: input.excludeCredentials.map((credential) => ({
        id: credential.id,
        transports: [...(credential.transports ?? [])] as AuthenticatorTransportFuture[],
      })),
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'discouraged',
        requireResidentKey: false,
        userVerification: 'required',
      },
      supportedAlgorithmIDs: ALGORITHMS,
    });
    const held: HeldChallenge = {
      challenge: options.challenge,
      userId: input.owner.userId,
      sessionId: input.owner.sessionId,
    };
    await getCache().set(registrationKey(input.owner), JSON.stringify(held), CHALLENGE_TTL_SECONDS);
    return {
      challenge: options.challenge,
      rp: { id: rpID, name: RP_NAME },
      user: { id: options.user.id, name: options.user.name, displayName: options.user.displayName },
      pubKeyCredParams: ALGORITHMS.map((alg) => ({ type: 'public-key' as const, alg })),
      timeout: CEREMONY_TIMEOUT_MS,
      excludeCredentials: (options.excludeCredentials ?? []).map(descriptor),
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'discouraged',
        requireResidentKey: false,
        userVerification: 'required',
      },
      attestation: 'none',
    };
  },

  /**
   * The phone's answer to this session's registration challenge — consumed now, whatever follows.
   * Verified for origin, RP ID, user verification and attestation `none`; never stored here.
   */
  async verifyRegistration(input: {
    owner: AttendanceCredentialOwner;
    response: PasskeyRegistrationResponse;
  }): Promise<AttendanceCredentialRegistrationResult> {
    const held = readHeld(await getCache().take(registrationKey(input.owner)));
    if (held === null) return { ok: false, reason: 'expired' };
    if (!sameOwner(held, input.owner)) return { ok: false, reason: 'invalid' };
    if (!acceptableAttestation(input.response.response.attestationObject)) {
      logRegistrationRefused('attendance', input.response);
      return { ok: false, reason: 'invalid' };
    }
    const { rpID, origin } = relyingParty();
    let verified: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
    try {
      verified = await verifyRegistrationResponse({
        response: forLibraryRegistration(input.response),
        expectedChallenge: held.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
        supportedAlgorithmIDs: ALGORITHMS,
      });
    } catch (error) {
      logRegistrationRefused('attendance', input.response, error);
      return { ok: false, reason: 'invalid' };
    }
    if (!verified.verified) return { ok: false, reason: 'invalid' };
    const { credential } = verified.registrationInfo;
    return {
      ok: true,
      credential: {
        id: credential.id,
        publicKey: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter,
        transports: [...(credential.transports ?? input.response.response.transports ?? [])],
      },
    };
  },

  /**
   * A challenge naming ONE credential, for this account, this session and this purpose — asked
   * again for the same purpose, the newer one replaces the older.
   */
  async authenticationOptions(input: {
    owner: AttendanceCredentialOwner;
    purpose: string;
    credential: { id: string; transports?: readonly string[] | undefined };
    now?: Date;
  }): Promise<AttendanceCredentialRequestOptions> {
    assertPurpose(input.purpose);
    const { rpID, origin } = relyingParty();
    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials: [
        {
          id: input.credential.id,
          transports: [...(input.credential.transports ?? [])] as AuthenticatorTransportFuture[],
        },
      ],
      userVerification: 'required',
      timeout: CEREMONY_TIMEOUT_MS,
    });
    const held: HeldChallenge = {
      challenge: options.challenge,
      userId: input.owner.userId,
      sessionId: input.owner.sessionId,
      purpose: input.purpose,
    };
    await getCache().set(
      authenticationKey(input.owner, input.purpose),
      JSON.stringify(held),
      CHALLENGE_TTL_SECONDS,
    );
    const issuedAt = (input.now ?? new Date()).getTime();
    return {
      challenge: options.challenge,
      rpId: rpID,
      timeout: CEREMONY_TIMEOUT_MS,
      userVerification: 'required',
      allowCredentials: [descriptor(input.credential)],
      origin,
      expiresAt: new Date(issuedAt + CHALLENGE_TTL_SECONDS * 1000).toISOString(),
    };
  },

  /**
   * This session's challenge for this purpose, consumed (`GETDEL`): of two answers racing, one gets
   * it. Null when there is none — never issued, used, expired, or issued to another purpose.
   */
  async takeChallenge(input: {
    owner: AttendanceCredentialOwner;
    purpose: string;
  }): Promise<string | null> {
    assertPurpose(input.purpose);
    const held = readHeld(await getCache().take(authenticationKey(input.owner, input.purpose)));
    if (held === null || !sameOwner(held, input.owner) || held.purpose !== input.purpose) {
      return null;
    }
    return held.challenge;
  },

  /**
   * Did the credential's holder answer `challenge`, with the fingerprint? The answer must name the
   * stored credential (id and raw id), carry this person's attendance user handle when it carries
   * one, and pass the library's checks: signature, origin, RP ID, user verification, counter.
   * Never throws: anything unreadable is «no».
   */
  async verifyAssertion(input: {
    userId: string;
    challenge: string;
    response: PasskeyAuthenticationResponse;
    credential: StoredAttendanceCredential;
  }): Promise<AttendanceCredentialAssertionResult> {
    const { response, credential } = input;
    if (response.id !== credential.id || response.rawId !== credential.id) {
      return { verified: false };
    }
    const handle = response.response.userHandle ?? null;
    if (
      handle !== null &&
      handle !== Buffer.from(attendanceUserHandle(input.userId)).toString('base64url')
    ) {
      return { verified: false };
    }
    const { rpID, origin } = relyingParty();
    try {
      const verified = await verifyAuthenticationResponse({
        response: forLibraryAuthentication(response),
        expectedChallenge: input.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: {
          id: credential.id,
          publicKey: toBytes(credential.publicKey),
          counter: credential.counter,
          transports: [...credential.transports] as AuthenticatorTransportFuture[],
        },
        requireUserVerification: true,
      });
      return verified.verified
        ? { verified: true, newCounter: verified.authenticationInfo.newCounter }
        : { verified: false };
    } catch {
      return { verified: false };
    }
  },
};

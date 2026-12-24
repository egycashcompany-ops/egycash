// The phone's three ceremonies, and the pure rules around them.
//
// The browser library, the phone's key store and the api are replaced by recorders: what is
// asserted is what this file decides — the text the key signs, the order of the steps (the
// fingerprint prompt FIRST, or iOS refuses it), what goes over the wire, and how a failure reads.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  startAuthentication,
  startRegistration,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import {
  MOBILE_DEVICE_ALREADY_REGISTERED,
  MOBILE_DEVICE_TAKEN,
  MOBILE_PUNCH_DEFAULT_MAX_ACCURACY_M,
  MOBILE_PUNCH_REFUSED,
  type MobileDeviceCreationOptionsDto,
  type MobilePunchOptionsDto,
  type MobilePunchResultDto,
  type MyMobileAttendanceDto,
} from '@ecms/contracts';
import { ApiError } from '../../../../../shared/lib/api-client';
import { requestPersist } from '../../../../../shared/lib/idb';
import {
  confirmMobileDevice,
  mobileDeviceOptions,
  mobilePunch,
  registerMobileDevice,
} from '../mobile-attendance-api';
import {
  DeviceKeyMissingError,
  ensureDeviceKey,
  loadDeviceKey,
  signWithDeviceKey,
} from './device-key';
import { FIX_MAX_AGE_MS, fixIsFresh, fixIsPrecise, type Fix } from './geolocation';
import {
  confirmThisPhone,
  isAlreadyRegistered,
  isPhoneTaken,
  onServerClock,
  OPTIONS_RETRY_MS,
  optionsExpired,
  punchSigningPayload,
  refusalOf,
  registerThisPhone,
  runPunch,
  shouldAskAhead,
  type ChallengeFor,
} from './punch-flow';
import { describeThisDevice } from './this-device';

vi.mock('@simplewebauthn/browser', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));
vi.mock('../../../../../shared/lib/idb', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  requestPersist: vi.fn(() => Promise.resolve(true)),
}));
vi.mock('../mobile-attendance-api', () => ({
  confirmMobileDevice: vi.fn(),
  mobileDeviceOptions: vi.fn(),
  mobilePunch: vi.fn(),
  registerMobileDevice: vi.fn(),
}));
vi.mock('./device-key', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ensureDeviceKey: vi.fn(),
  loadDeviceKey: vi.fn(),
  signWithDeviceKey: vi.fn(),
}));
vi.mock('./this-device', () => ({ describeThisDevice: vi.fn() }));

const FIX: Fix = {
  lat: 30.04441961,
  lng: 31.235712349,
  accuracyMeters: 12.345,
  fixedAt: new Date('2026-11-29T07:58:03.120Z'),
};

const PUNCH_OPTIONS: MobilePunchOptionsDto = {
  challenge: 'Y2hhbGxlbmdl',
  rpId: 'egycash.com.eg',
  timeout: 60_000,
  userVerification: 'required',
  allowCredentials: [
    { id: 'Y3JlZA', type: 'public-key', transports: ['internal', 'carrier-pigeon'] },
  ],
  origin: 'https://egycash.com.eg',
  expiresAt: '2026-11-29T08:03:00.000Z',
};

const PUBLIC_KEY = { kty: 'EC', crv: 'P-256', x: 'eA', y: 'eQ' } as const;
const KEY = { keyId: 'AAAAAAAAAAAAAAAAAAAAAA', publicKey: PUBLIC_KEY };

const ASSERTION: AuthenticationResponseJSON = {
  id: 'Y3JlZA',
  rawId: 'Y3JlZA',
  type: 'public-key',
  response: { clientDataJSON: 'Y2Rq', authenticatorData: 'YWQ', signature: 'c2ln' },
  clientExtensionResults: {},
};

const CREDENTIAL: RegistrationResponseJSON = {
  id: 'Y3JlZA',
  rawId: 'Y3JlZA',
  type: 'public-key',
  response: { clientDataJSON: 'Y2Rq', attestationObject: 'YXR0', transports: ['internal'] },
  clientExtensionResults: {},
};

const DAY: MyMobileAttendanceDto = {
  workDate: '2026-11-29',
  shift: null,
  checkIn: null,
  checkOut: null,
  dayOpensAt: null,
  minPunchGapMinutes: 10,
  retapOpensAt: null,
  phoneRecorded: { in: false, out: false },
  device: { status: 'none' },
  serverTime: '2026-11-29T08:00:00.000Z',
};

/** A punch's answer: the day, and what became of the punch. */
const PUNCHED: MobilePunchResultDto = { ...DAY, outcome: 'recorded' };

const CREATION_OPTIONS: MobileDeviceCreationOptionsDto = {
  challenge: 'cmVn',
  rp: { id: 'egycash.com.eg', name: 'ECMS' },
  user: { id: 'dQ', name: 'E-1001', displayName: 'Employee' },
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
  timeout: 60_000,
  excludeCredentials: [{ id: 'b2xk', type: 'public-key', transports: ['hybrid', 'unknown'] }],
  authenticatorSelection: {
    authenticatorAttachment: 'platform',
    residentKey: 'discouraged',
    requireResidentKey: false,
    userVerification: 'required',
  },
  attestation: 'none',
};

const ACTIVE_DAY: MyMobileAttendanceDto = {
  ...DAY,
  device: {
    status: 'active',
    deviceId: 'd-1',
    keyId: KEY.keyId,
    label: 'Samsung SM-A546E · Chrome 131',
    registeredAt: '2026-11-29T08:00:00.000Z',
  },
};

const alreadyRegistered = (): ApiError =>
  new ApiError(MOBILE_DEVICE_ALREADY_REGISTERED, 'Already registered', 409);

beforeEach(() => {
  vi.resetAllMocks();
});

describe('punchSigningPayload: the text the phone key signs', () => {
  it('is challenge|kind|lat|lng|accuracy|fixedAt, rounded as the position is sent', () => {
    expect(punchSigningPayload('abc', 'in', FIX)).toBe(
      'abc|in|30.04442|31.235712|12.3|2026-11-29T07:58:03.120Z',
    );
  });

  it('writes numbers in their shortest form, so both ends build the same text', () => {
    const fix: Fix = { lat: 30, lng: -0.0000001, accuracyMeters: 5, fixedAt: FIX.fixedAt };
    expect(punchSigningPayload('abc', 'out', fix)).toBe('abc|out|30|0|5|2026-11-29T07:58:03.120Z');
  });
});

describe('runPunch', () => {
  it('asks for the fingerprint first, then signs, then sends what it signed', async () => {
    const steps: string[] = [];
    vi.mocked(startAuthentication).mockImplementation(() => {
      steps.push('fingerprint');
      return Promise.resolve(ASSERTION);
    });
    vi.mocked(loadDeviceKey).mockImplementation(() => {
      steps.push('load key');
      return Promise.resolve(KEY);
    });
    vi.mocked(signWithDeviceKey).mockImplementation(() => {
      steps.push('sign');
      return Promise.resolve('c2lnbmF0dXJl');
    });
    vi.mocked(mobilePunch).mockImplementation(() => {
      steps.push('send');
      return Promise.resolve(PUNCHED);
    });

    const day = await runPunch({ kind: 'in', fix: FIX, options: PUNCH_OPTIONS });

    expect(day).toBe(PUNCHED);
    expect(steps).toEqual(['fingerprint', 'load key', 'sign', 'send']);
    // Only the WebAuthn members reach the browser, and only the transports it knows.
    expect(vi.mocked(startAuthentication).mock.calls[0]?.[0]).toEqual({
      optionsJSON: {
        challenge: PUNCH_OPTIONS.challenge,
        rpId: PUNCH_OPTIONS.rpId,
        timeout: PUNCH_OPTIONS.timeout,
        userVerification: 'required',
        allowCredentials: [{ id: 'Y3JlZA', type: 'public-key', transports: ['internal'] }],
      },
    });
    expect(signWithDeviceKey).toHaveBeenCalledWith(
      punchSigningPayload(PUNCH_OPTIONS.challenge, 'in', FIX),
    );
    expect(mobilePunch).toHaveBeenCalledWith({
      kind: 'in',
      position: { lat: 30.04442, lng: 31.235712, accuracyMeters: 12.3, fixedAt: FIX.fixedAt },
      keyId: KEY.keyId,
      deviceSignature: 'c2lnbmF0dXJl',
      assertion: ASSERTION,
    });
    // The key was used: the browser is asked again to keep it.
    expect(requestPersist).toHaveBeenCalledTimes(1);
  });

  it('moves the fix onto the server’s clock, signs that, and names the card’s work date', async () => {
    // A phone whose clock was set by hand 45 s fast: its fix is stamped 45 s ahead of the server,
    // which takes no fix more than 30 s ahead — every punch was «location unavailable». The card
    // knows the two clocks' difference from the server's last answer.
    vi.mocked(startAuthentication).mockResolvedValue(ASSERTION);
    vi.mocked(loadDeviceKey).mockResolvedValue(KEY);
    vi.mocked(signWithDeviceKey).mockResolvedValue('c2lnbmF0dXJl');
    vi.mocked(mobilePunch).mockResolvedValue(PUNCHED);

    await runPunch({
      kind: 'out',
      fix: FIX,
      options: PUNCH_OPTIONS,
      workDate: '2026-11-28',
      serverOffsetMs: -45_000,
    });

    const onServer = new Date(FIX.fixedAt.getTime() - 45_000);
    expect(signWithDeviceKey).toHaveBeenCalledWith(
      punchSigningPayload(PUNCH_OPTIONS.challenge, 'out', { ...FIX, fixedAt: onServer }),
    );
    expect(mobilePunch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'out',
        position: { lat: 30.04442, lng: 31.235712, accuracyMeters: 12.3, fixedAt: onServer },
        workDate: '2026-11-28',
      }),
    );
  });

  it('a cancelled fingerprint signs and sends nothing', async () => {
    vi.mocked(startAuthentication).mockRejectedValue(new DOMException('no', 'NotAllowedError'));
    const error = await runPunch({
      kind: 'out',
      fix: FIX,
      options: PUNCH_OPTIONS,
    }).catch((e: unknown) => e);
    expect(refusalOf(error)).toBe('fingerprintFailed');
    expect(loadDeviceKey).not.toHaveBeenCalled();
    expect(signWithDeviceKey).not.toHaveBeenCalled();
    expect(mobilePunch).not.toHaveBeenCalled();
  });

  it('a phone that lost its key says so, and sends nothing', async () => {
    vi.mocked(startAuthentication).mockResolvedValue(ASSERTION);
    vi.mocked(loadDeviceKey).mockResolvedValue(null);
    const error = await runPunch({
      kind: 'in',
      fix: FIX,
      options: PUNCH_OPTIONS,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DeviceKeyMissingError);
    expect(refusalOf(error)).toBe('deviceMismatch');
    expect(mobilePunch).not.toHaveBeenCalled();
  });
});

describe('registerThisPhone', () => {
  it('options → key → fingerprint credential → description → registration, active at once', async () => {
    const steps: string[] = [];
    vi.mocked(mobileDeviceOptions).mockImplementation(() => {
      steps.push('options');
      return Promise.resolve(CREATION_OPTIONS);
    });
    vi.mocked(ensureDeviceKey).mockImplementation(() => {
      steps.push('key');
      return Promise.resolve(KEY);
    });
    vi.mocked(startRegistration).mockImplementation(() => {
      steps.push('fingerprint');
      return Promise.resolve(CREDENTIAL);
    });
    vi.mocked(describeThisDevice).mockImplementation(() => {
      steps.push('describe');
      return Promise.resolve({ label: 'Samsung SM-A546E · Chrome 131', platform: 'android' });
    });
    vi.mocked(registerMobileDevice).mockImplementation(() => {
      steps.push('register');
      return Promise.resolve(ACTIVE_DAY);
    });

    await expect(registerThisPhone()).resolves.toEqual({
      outcome: 'registered',
      day: ACTIVE_DAY,
    });

    expect(steps).toEqual(['options', 'key', 'fingerprint', 'describe', 'register']);
    // The phone's one key, whoever is signed in — never a new one for the same phone.
    expect(ensureDeviceKey).toHaveBeenCalledWith();
    const optionsJSON = vi.mocked(startRegistration).mock.calls[0]?.[0].optionsJSON;
    expect(optionsJSON?.challenge).toBe(CREATION_OPTIONS.challenge);
    expect(optionsJSON?.excludeCredentials).toEqual([
      { id: 'b2xk', type: 'public-key', transports: ['hybrid'] },
    ]);
    // The phone's own fingerprint, never a key in another device, and never in the sign-in picker.
    expect(optionsJSON?.authenticatorSelection).toEqual({
      authenticatorAttachment: 'platform',
      residentKey: 'discouraged',
      requireResidentKey: false,
      userVerification: 'required',
    });
    expect(registerMobileDevice).toHaveBeenCalledWith({
      keyId: KEY.keyId,
      publicKey: PUBLIC_KEY,
      credential: CREDENTIAL,
      label: 'Samsung SM-A546E · Chrome 131',
      platform: 'android',
    });
  });

  it('a person who already has a phone is told at the options: no key, no fingerprint', async () => {
    vi.mocked(mobileDeviceOptions).mockRejectedValue(alreadyRegistered());

    await expect(registerThisPhone()).resolves.toEqual({ outcome: 'alreadyRegistered' });
    expect(ensureDeviceKey).not.toHaveBeenCalled();
    expect(startRegistration).not.toHaveBeenCalled();
    expect(registerMobileDevice).not.toHaveBeenCalled();
  });

  it('a phone registered elsewhere in the meantime is the same outcome, not a failure', async () => {
    vi.mocked(mobileDeviceOptions).mockResolvedValue(CREATION_OPTIONS);
    vi.mocked(ensureDeviceKey).mockResolvedValue(KEY);
    vi.mocked(startRegistration).mockResolvedValue(CREDENTIAL);
    vi.mocked(describeThisDevice).mockResolvedValue({
      label: 'iPhone · Safari 18',
      platform: 'ios',
    });
    vi.mocked(registerMobileDevice).mockRejectedValue(alreadyRegistered());

    await expect(registerThisPhone()).resolves.toEqual({ outcome: 'alreadyRegistered' });
  });

  it('a phone that is another employee’s registered phone is told so, not thrown', async () => {
    vi.mocked(mobileDeviceOptions).mockResolvedValue(CREATION_OPTIONS);
    vi.mocked(ensureDeviceKey).mockResolvedValue(KEY);
    vi.mocked(startRegistration).mockResolvedValue(CREDENTIAL);
    vi.mocked(describeThisDevice).mockResolvedValue({
      label: 'iPhone · Safari 18',
      platform: 'ios',
    });
    vi.mocked(registerMobileDevice).mockRejectedValue(
      new ApiError(MOBILE_DEVICE_TAKEN, 'Taken', 409),
    );

    await expect(registerThisPhone()).resolves.toEqual({ outcome: 'phoneTaken' });
  });

  it('a phone or browser that gave no answer: not confirmed, with why, and nothing sent', async () => {
    const closed = new DOMException('no', 'NotAllowedError');
    vi.mocked(mobileDeviceOptions).mockResolvedValue(CREATION_OPTIONS);
    vi.mocked(ensureDeviceKey).mockResolvedValue(KEY);
    vi.mocked(startRegistration).mockRejectedValue(closed);
    const answer = await registerThisPhone();
    expect(answer).toMatchObject({ outcome: 'notConfirmed' });
    expect(answer.outcome === 'notConfirmed' && answer.error).toBe(closed);
    expect(registerMobileDevice).not.toHaveBeenCalled();
  });

  it('a browser that cannot keep a key is told apart: no fingerprint is asked for', async () => {
    vi.mocked(mobileDeviceOptions).mockResolvedValue(CREATION_OPTIONS);
    vi.mocked(ensureDeviceKey).mockRejectedValue(new Error('Opening the key storage failed.'));
    await expect(registerThisPhone()).resolves.toEqual({ outcome: 'noStorage' });
    expect(startRegistration).not.toHaveBeenCalled();
    expect(registerMobileDevice).not.toHaveBeenCalled();
  });

  it('what a request failed with is thrown as it is', async () => {
    const tooMany = new ApiError('RATE_LIMITED', 'Later', 429);
    vi.mocked(mobileDeviceOptions).mockRejectedValue(tooMany);
    await expect(registerThisPhone()).rejects.toBe(tooMany);

    const down = new ApiError('INTERNAL', 'Oops', 500);
    vi.mocked(mobileDeviceOptions).mockResolvedValue(CREATION_OPTIONS);
    vi.mocked(ensureDeviceKey).mockResolvedValue(KEY);
    vi.mocked(startRegistration).mockResolvedValue(CREDENTIAL);
    vi.mocked(describeThisDevice).mockResolvedValue({
      label: 'iPhone · Safari 18',
      platform: 'ios',
    });
    vi.mocked(registerMobileDevice).mockRejectedValue(down);
    await expect(registerThisPhone()).rejects.toBe(down);
  });
});

describe('confirmThisPhone: the registered phone, in a browser that does not hold its key', () => {
  const HERE = { label: 'Samsung SM-A546E · Samsung Internet 27', platform: 'android' } as const;

  it('fingerprint first, then this browser’s key and name, then the server', async () => {
    const steps: string[] = [];
    vi.mocked(startAuthentication).mockImplementation(() => {
      steps.push('fingerprint');
      return Promise.resolve(ASSERTION);
    });
    vi.mocked(ensureDeviceKey).mockImplementation(() => {
      steps.push('key');
      return Promise.resolve(KEY);
    });
    vi.mocked(describeThisDevice).mockResolvedValue(HERE);
    vi.mocked(confirmMobileDevice).mockImplementation(() => {
      steps.push('confirm');
      return Promise.resolve(ACTIVE_DAY);
    });

    await expect(confirmThisPhone(PUNCH_OPTIONS)).resolves.toEqual({
      outcome: 'confirmed',
      keyId: KEY.keyId,
      day: ACTIVE_DAY,
    });
    expect(steps).toEqual(['fingerprint', 'key', 'confirm']);
    expect(confirmMobileDevice).toHaveBeenCalledWith({
      keyId: KEY.keyId,
      publicKey: PUBLIC_KEY,
      assertion: ASSERTION,
      label: HERE.label,
    });
  });

  it('another phone, or a closed prompt: not confirmed — no key is made, nothing is sent', async () => {
    vi.mocked(startAuthentication).mockRejectedValue(new DOMException('no', 'NotAllowedError'));
    await expect(confirmThisPhone(PUNCH_OPTIONS)).resolves.toEqual({ outcome: 'notConfirmed' });
    expect(ensureDeviceKey).not.toHaveBeenCalled();
    expect(confirmMobileDevice).not.toHaveBeenCalled();
  });

  it('a browser that cannot keep a key is told apart: no other try here can help', async () => {
    vi.mocked(startAuthentication).mockResolvedValue(ASSERTION);
    vi.mocked(ensureDeviceKey).mockRejectedValue(new Error('Opening the key storage failed.'));
    await expect(confirmThisPhone(PUNCH_OPTIONS)).resolves.toEqual({ outcome: 'noStorage' });
    expect(confirmMobileDevice).not.toHaveBeenCalled();
  });

  it('another employee’s registered phone is told so; what a request failed with is thrown', async () => {
    vi.mocked(startAuthentication).mockResolvedValue(ASSERTION);
    vi.mocked(ensureDeviceKey).mockResolvedValue(KEY);
    vi.mocked(describeThisDevice).mockResolvedValue(HERE);
    vi.mocked(confirmMobileDevice).mockRejectedValue(
      new ApiError(MOBILE_DEVICE_TAKEN, 'Taken', 409),
    );
    await expect(confirmThisPhone(PUNCH_OPTIONS)).resolves.toEqual({ outcome: 'phoneTaken' });

    const removed = new ApiError(MOBILE_PUNCH_REFUSED, 'Refused', 422, [
      { code: 'deviceNotRegistered', message: 'No phone' },
    ]);
    vi.mocked(confirmMobileDevice).mockRejectedValue(removed);
    await expect(confirmThisPhone(PUNCH_OPTIONS)).rejects.toBe(removed);
  });
});

describe('isAlreadyRegistered', () => {
  it('is the server saying the person already has a phone, and nothing else', () => {
    expect(isAlreadyRegistered(alreadyRegistered())).toBe(true);
    expect(isAlreadyRegistered(new ApiError('CONFLICT', 'Conflict', 409))).toBe(false);
    expect(isAlreadyRegistered(new ApiError(MOBILE_DEVICE_TAKEN, 'Taken', 409))).toBe(false);
    expect(isAlreadyRegistered(new Error(MOBILE_DEVICE_ALREADY_REGISTERED))).toBe(false);
    expect(isAlreadyRegistered(null)).toBe(false);
  });
});

describe('isPhoneTaken', () => {
  it('is the server saying this phone is another employee’s, and nothing else', () => {
    expect(isPhoneTaken(new ApiError(MOBILE_DEVICE_TAKEN, 'Taken', 409))).toBe(true);
    expect(isPhoneTaken(alreadyRegistered())).toBe(false);
    expect(isPhoneTaken(new Error(MOBILE_DEVICE_TAKEN))).toBe(false);
  });
});

describe('refusalOf: why a punch was turned down', () => {
  const refused = (code: string | null): ApiError =>
    new ApiError(
      MOBILE_PUNCH_REFUSED,
      'Refused',
      422,
      code === null ? undefined : [{ code, message: code }],
    );

  it.each([
    'outsideAreas',
    'lowAccuracy',
    'locationUnavailable',
    'locationDenied',
    'deviceNotRegistered',
    'deviceMismatch',
    'fingerprintFailed',
    'notAPhone',
  ] as const)('the server said %s', (reason) => {
    expect(refusalOf(refused(reason))).toBe(reason);
  });

  it('a refusal without a reason the contract knows is not one', () => {
    expect(refusalOf(refused('somethingNew'))).toBeNull();
    expect(refusalOf(refused(null))).toBeNull();
    // There is no approval step any more: a phone is registered or it is not.
    expect(refusalOf(refused('deviceNotApproved'))).toBeNull();
  });

  it('another api failure is not a refusal', () => {
    expect(
      refusalOf(
        new ApiError('VALIDATION_FAILED', 'Bad', 400, [{ code: 'outsideAreas', message: '' }]),
      ),
    ).toBeNull();
    expect(refusalOf(new ApiError('INTERNAL', 'Oops', 500))).toBeNull();
  });

  it('the fingerprint prompt closed, failed or withdrawn', () => {
    expect(refusalOf(new DOMException('no', 'NotAllowedError'))).toBe('fingerprintFailed');
    expect(refusalOf(new DOMException('gone', 'AbortError'))).toBe('fingerprintFailed');
    // The browser library re-throws with the same name and a `code`.
    expect(
      refusalOf({ name: 'NotAllowedError', code: 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY' }),
    ).toBe('fingerprintFailed');
  });

  it('anything else is shown as the error it is', () => {
    expect(refusalOf(new DOMException('bad', 'SecurityError'))).toBeNull();
    expect(refusalOf(new TypeError('Failed to fetch'))).toBeNull();
    expect(refusalOf(null)).toBeNull();
    expect(refusalOf('outsideAreas')).toBeNull();
  });
});

describe('onServerClock: a fix’s time as the server reads it', () => {
  it('moves it by the clocks’ difference, and leaves it be when there is none to trust', () => {
    expect(onServerClock(FIX, 90_000).fixedAt).toEqual(new Date('2026-11-29T07:59:33.120Z'));
    expect(onServerClock(FIX, 0)).toBe(FIX);
    expect(onServerClock(FIX, Number.NaN)).toBe(FIX);
  });
});

describe('optionsExpired: the card asks for a new challenge in time', () => {
  const at = (iso: string): MobilePunchOptionsDto => ({ ...PUNCH_OPTIONS, expiresAt: iso });
  const now = new Date('2026-11-29T08:00:00.000Z');

  it('is fresh while more than 20 seconds remain', () => {
    expect(optionsExpired(at('2026-11-29T08:00:21.000Z'), now)).toBe(false);
    expect(optionsExpired(at('2026-11-29T08:05:00.000Z'), now)).toBe(false);
  });

  it('is read on the server’s clock — a phone five minutes fast would find every one expired', () => {
    const fiveFast = new Date(now.getTime() + 5 * 60_000);
    expect(optionsExpired(at('2026-11-29T08:05:00.000Z'), fiveFast)).toBe(true);
    // The card passes its time plus the server's offset (here −5 min): the challenge is fresh.
    expect(
      optionsExpired(at('2026-11-29T08:05:00.000Z'), new Date(fiveFast.getTime() - 5 * 60_000)),
    ).toBe(false);
  });

  it('is expired within 20 seconds of the end, after it, or when the time cannot be read', () => {
    expect(optionsExpired(at('2026-11-29T08:00:20.000Z'), now)).toBe(true);
    expect(optionsExpired(at('2026-11-29T08:00:05.000Z'), now)).toBe(true);
    expect(optionsExpired(at('2026-11-29T07:59:00.000Z'), now)).toBe(true);
    expect(optionsExpired(at('not a date'), now)).toBe(true);
  });
});

describe('shouldAskAhead: when the card asks for a challenge before the tap', () => {
  const onServer = new Date('2026-11-29T08:00:00.000Z');
  const held = (kind: ChallengeFor, expiresAt = '2026-11-29T08:05:00.000Z') => ({
    kind,
    options: { ...PUNCH_OPTIONS, expiresAt },
  });
  /** A card that can punch and holds nothing: it asks. */
  const CARD: Parameters<typeof shouldAskAhead>[0] = {
    ready: true,
    visible: true,
    online: true,
    busy: false,
    asking: false,
    kind: 'in',
    held: null,
    onServer,
    sinceFailureMs: Number.POSITIVE_INFINITY,
  };

  it('asks when it holds none, one for the other kind, or one about to expire', () => {
    expect(shouldAskAhead(CARD)).toBe(true);
    expect(shouldAskAhead({ ...CARD, held: held('out') })).toBe(true);
    expect(shouldAskAhead({ ...CARD, held: held('in', '2026-11-29T08:00:10.000Z') })).toBe(true);
  });

  it('asks for none while it holds a fresh one', () => {
    expect(shouldAskAhead({ ...CARD, held: held('in') })).toBe(false);
  });

  it('never asks while the fingerprint prompt is open: the newer would replace the one answered', () => {
    // The tap took the challenge, so the card holds none — what the five-second clock used to read
    // as «ask again», which refused every finger still on its way.
    expect(shouldAskAhead({ ...CARD, busy: true })).toBe(false);
    expect(
      shouldAskAhead({ ...CARD, busy: true, held: held('in', '2026-11-29T08:00:10.000Z') }),
    ).toBe(false);
  });

  it('asks once at a time, and not while the punch cannot be made', () => {
    expect(shouldAskAhead({ ...CARD, asking: true })).toBe(false);
    expect(shouldAskAhead({ ...CARD, ready: false })).toBe(false);
    expect(shouldAskAhead({ ...CARD, visible: false })).toBe(false);
    expect(shouldAskAhead({ ...CARD, online: false })).toBe(false);
    expect(shouldAskAhead({ ...CARD, kind: null })).toBe(false);
  });

  it('asks the same way for a phone confirming itself, and never answers one with a punch’s', () => {
    const confirming = { ...CARD, kind: 'confirm' as const };
    expect(shouldAskAhead(confirming)).toBe(true);
    expect(shouldAskAhead({ ...confirming, held: held('in') })).toBe(true);
    expect(shouldAskAhead({ ...confirming, held: held('confirm') })).toBe(false);
  });

  it('waits after a failed ask', () => {
    expect(shouldAskAhead({ ...CARD, sinceFailureMs: OPTIONS_RETRY_MS - 1 })).toBe(false);
    expect(shouldAskAhead({ ...CARD, sinceFailureMs: OPTIONS_RETRY_MS })).toBe(true);
  });
});

describe('the fix a punch carries', () => {
  const now = new Date('2026-11-29T08:00:00.000Z');
  const fixAt = (ageMs: number, accuracyMeters = 10): Fix => ({
    ...FIX,
    accuracyMeters,
    fixedAt: new Date(now.getTime() - ageMs),
  });

  it('is fresh for a minute, allowing the two clocks a little disagreement', () => {
    expect(fixIsFresh(fixAt(0), now)).toBe(true);
    expect(fixIsFresh(fixAt(FIX_MAX_AGE_MS), now)).toBe(true);
    expect(fixIsFresh(fixAt(FIX_MAX_AGE_MS + 1), now)).toBe(false);
    expect(fixIsFresh(fixAt(-3_000), now)).toBe(true);
    expect(fixIsFresh(fixAt(-60_000), now)).toBe(false);
  });

  it('is precise within the default limit, or a tighter one', () => {
    expect(fixIsPrecise(fixAt(0, MOBILE_PUNCH_DEFAULT_MAX_ACCURACY_M))).toBe(true);
    expect(fixIsPrecise(fixAt(0, MOBILE_PUNCH_DEFAULT_MAX_ACCURACY_M + 0.1))).toBe(false);
    expect(fixIsPrecise(fixAt(0, 40), 30)).toBe(false);
    expect(fixIsPrecise(fixAt(0, Number.NaN))).toBe(false);
  });
});

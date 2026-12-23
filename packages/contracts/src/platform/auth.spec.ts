// What offline use adds to the account contracts (ADR-043, offline-mode design §3.12), checked by
// the compiler as much as at run time: `npm run typecheck -w packages/contracts` reads this file.
//
// - `MeDto.offlineEnabled` is OPTIONAL, so a `me` built without it (the web's fixtures, an older
//   server) still compiles and reads as false; the server fills it on every `me`.
// - `MeDto.digits` («الأرقام», 8 December 2026) is optional on the same footing: absent reads as
//   `latn`, the default.
// - `PasskeyCreationOptionsDto.extensions` asks for PRF at registration, and nothing more: an empty
//   `prf` object, never an evaluation (that runs on the phone, with its own salt).
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  PasskeyRegistrationResponseSchema,
  type DigitSystem,
  type MeDto,
  type PasskeyCreationOptionsDto,
} from './auth.js';

const ME: MeDto = {
  id: '64b000000000000000000001',
  email: null,
  username: 'someone',
  mustChangePassword: false,
  name: { firstName: { ar: 'أحمد', en: 'Ahmed' }, lastName: { ar: 'علي', en: 'Ali' } },
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  branchId: null,
  branchIds: [],
  employeeId: '64b000000000000000000002',
  permissions: {},
  isPrivileged: false,
  flags: {},
  totpEnabled: false,
  external: null,
};

const CREATION: PasskeyCreationOptionsDto = {
  challenge: 'Y2hhbGxlbmdl',
  rp: { id: 'ecms.local', name: 'ECMS' },
  user: { id: 'dXNlcg', name: 'someone', displayName: 'أحمد علي' },
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
  timeout: 60_000,
  excludeCredentials: [],
  authenticatorSelection: {
    residentKey: 'required',
    requireResidentKey: true,
    userVerification: 'required',
  },
  attestation: 'none',
};

describe('MeDto.offlineEnabled', () => {
  it('is optional: a `me` without it is a MeDto, and reads as not offered', () => {
    expectTypeOf(ME).toExtend<MeDto>();
    expect(ME.offlineEnabled ?? false).toBe(false);
  });

  it('is a boolean when present', () => {
    expectTypeOf<MeDto['offlineEnabled']>().toEqualTypeOf<boolean | undefined>();
    const offered: MeDto = { ...ME, offlineEnabled: true };
    expect(offered.offlineEnabled).toBe(true);
  });
});

describe('MeDto.digits', () => {
  it('is optional: a `me` without it is a MeDto, and reads as Latin', () => {
    expectTypeOf(ME).toExtend<MeDto>();
    expect(ME.digits ?? 'latn').toBe('latn');
  });

  it('is one of the digit systems when present', () => {
    expectTypeOf<MeDto['digits']>().toEqualTypeOf<DigitSystem | undefined>();
    const arabic: MeDto = { ...ME, digits: 'arab' };
    expect(arabic.digits).toBe('arab');
  });
});

describe('PasskeyCreationOptionsDto.extensions', () => {
  it('is optional, so the options built before it still type', () => {
    expectTypeOf(CREATION).toExtend<PasskeyCreationOptionsDto>();
    expect(CREATION.extensions).toBeUndefined();
  });

  it('asks for PRF with an empty object and nothing else', () => {
    expectTypeOf<NonNullable<PasskeyCreationOptionsDto['extensions']>>().toEqualTypeOf<{
      prf: Record<string, never>;
    }>();
    const withPrf: PasskeyCreationOptionsDto = { ...CREATION, extensions: { prf: {} } };
    expect(withPrf.extensions).toEqual({ prf: {} });
    // @ts-expect-error — registration never evaluates PRF: the phone does that at unlock, locally.
    const evaluated: PasskeyCreationOptionsDto = { ...CREATION, extensions: { prf: { eval: {} } } };
    expect(evaluated.extensions).toBeDefined();
  });
});

describe('PasskeyRegistrationResponseSchema', () => {
  const answer = (members: Record<string, unknown>) => ({
    id: 'Y3JlZA',
    rawId: 'Y3JlZA',
    type: 'public-key',
    response: { clientDataJSON: 'e30', attestationObject: 'o2NmbXQ', ...members },
    clientExtensionResults: {},
    authenticatorAttachment: 'platform',
  });
  const accepts = (members: Record<string, unknown>): boolean =>
    PasskeyRegistrationResponseSchema.safeParse(answer(members)).success;

  it('takes an empty copy of what the attestation already carries (Huawei Browser)', () => {
    expect(accepts({ authenticatorData: '' })).toBe(true);
    expect(accepts({ authenticatorData: '', publicKey: '', publicKeyAlgorithm: 0 })).toBe(true);
  });

  it('still refuses a copy that is not base64url, and an empty member the server verifies', () => {
    expect(accepts({ authenticatorData: 'not base64url!' })).toBe(false);
    expect(accepts({ publicKey: 'a'.repeat(4097) })).toBe(false);
    expect(accepts({ attestationObject: '' })).toBe(false);
    expect(accepts({ clientDataJSON: '' })).toBe(false);
  });
});

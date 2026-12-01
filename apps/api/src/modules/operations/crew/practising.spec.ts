// Who counts as holding a practising licence on the crew board (SEC-4b).
//
// Four decisions live in `practising.ts`, and each one is a tick on a board that says who may
// legally guard money:
//
//   · only an ISSUED cycle counts. A packet sitting at a police station is not a licence;
//   · a lapsed one does not, so the tick comes off by itself;
//   · the two flags are two STAGES of one licence, so at most one is ever true — the legacy
//     carried them as independent flags, which is how one person ended up ticked for both;
//   · an issued licence whose KIND nobody recorded counts as the full one, because the station
//     issued something and «he holds nothing» would be the false answer.
import { afterEach, describe, expect, it } from 'vitest';
import { type PractisingLicenceFacts, type ProfessionalLicenceStatus } from '@ecms/contracts';
import { registerPractisingLicenceLookup } from '../../../platform/directory';
import { NO_PRACTISING_LICENCE, practisingFlagsFor, practisingFlagsOf } from './practising';

const TODAY = '2026-12-01';

const cycle = (
  status: ProfessionalLicenceStatus,
  over: Partial<PractisingLicenceFacts> = {},
): PractisingLicenceFacts => ({ status, kind: 'secured', expiresAt: null, ...over });

const register = (held: Record<string, PractisingLicenceFacts>): void =>
  registerPractisingLicenceLookup(
    async (employeeId) => held[employeeId] ?? null,
    async (ids) =>
      new Map(ids.flatMap((id) => (held[id] === undefined ? [] : [[id, held[id]] as const]))),
  );

const noRegister = (): void =>
  registerPractisingLicenceLookup(
    async () => null,
    async () => new Map(),
  );

afterEach(noRegister);

describe('practisingFlagsOf', () => {
  it('ticks «مزاولة المهنة» for an issued secured licence', () => {
    expect(practisingFlagsOf(cycle('issued', { kind: 'secured' }), TODAY)).toEqual({
      hasLicense: true,
      hasTemporaryLicense: false,
    });
  });

  it('ticks «مزاولة مؤقتة» for an issued temporary one — and never both', () => {
    expect(practisingFlagsOf(cycle('issued', { kind: 'temporary' }), TODAY)).toEqual({
      hasLicense: false,
      hasTemporaryLicense: true,
    });
  });

  it('ticks the FULL licence when the kind was never recorded', () => {
    // The station issued something, so «he is licensed» is true and «he holds nothing» is not.
    // The register's own screen shows the gap for a clerk to fill.
    expect(practisingFlagsOf(cycle('issued', { kind: null }), TODAY)).toEqual({
      hasLicense: true,
      hasTemporaryLicense: false,
    });
  });

  it('ticks nothing while the packet is still being extracted', () => {
    for (const status of [
      'notStarted',
      'documentsGenerated',
      'filedWithStation',
      'underCriminalCheck',
    ] as const) {
      expect(practisingFlagsOf(cycle(status), TODAY), status).toEqual(NO_PRACTISING_LICENCE);
    }
  });

  it('ticks nothing for a refused cycle', () => {
    expect(practisingFlagsOf(cycle('rejected'), TODAY)).toEqual(NO_PRACTISING_LICENCE);
  });

  it('ticks on the expiry day itself — a licence expiring today has not expired', () => {
    expect(practisingFlagsOf(cycle('issued', { expiresAt: TODAY }), TODAY).hasLicense).toBe(true);
  });

  it('ticks nothing the day after it lapsed — the board corrects itself', () => {
    expect(practisingFlagsOf(cycle('issued', { expiresAt: '2026-11-30' }), TODAY)).toEqual(
      NO_PRACTISING_LICENCE,
    );
  });

  it('ticks a licence with no expiry on file, as the weapon register reads a dateless one', () => {
    expect(practisingFlagsOf(cycle('issued', { expiresAt: null }), TODAY).hasLicense).toBe(true);
  });
});

describe('practisingFlagsFor', () => {
  it('answers for the roster, and omits nobody the register knows', async () => {
    register({
      full: cycle('issued', { kind: 'secured' }),
      temp: cycle('issued', { kind: 'temporary' }),
      waiting: cycle('filedWithStation'),
    });

    const flags = await practisingFlagsFor(['full', 'temp', 'waiting', 'unknown']);

    expect(flags.get('full')).toEqual({ hasLicense: true, hasTemporaryLicense: false });
    expect(flags.get('temp')).toEqual({ hasLicense: false, hasTemporaryLicense: true });
    expect(flags.get('waiting')).toEqual(NO_PRACTISING_LICENCE);
    // Nobody the register has never heard of — the caller falls back to «nothing held».
    expect(flags.has('unknown')).toBe(false);
  });

  it('reads the CAIRO day — a licence expiring today holds until Cairo midnight', async () => {
    register({ guard: cycle('issued', { expiresAt: '2026-11-30' }) });
    // 2026-11-30T22:30:00Z is already 00:30 on the FIRST of December in Cairo, so it has lapsed.
    const late = await practisingFlagsFor(['guard'], new Date('2026-11-30T22:30:00Z'));
    expect(late.get('guard')).toEqual(NO_PRACTISING_LICENCE);
    // Two hours earlier it is still the 30th there, and the licence still holds.
    const earlier = await practisingFlagsFor(['guard'], new Date('2026-11-30T20:30:00Z'));
    expect(earlier.get('guard')?.hasLicense).toBe(true);
  });

  it('ticks nothing at all when no register is installed — fail-closed', async () => {
    noRegister();
    expect([...(await practisingFlagsFor(['a', 'b']))]).toEqual([]);
  });

  it('asks the register nothing for an empty roster', async () => {
    let asked = 0;
    registerPractisingLicenceLookup(
      async () => null,
      async () => {
        asked += 1;
        return new Map();
      },
    );
    expect([...(await practisingFlagsFor([]))]).toEqual([]);
    expect(asked).toBe(0);
  });

  it('asks ONCE for the whole roster, however long it is', async () => {
    const roster = Array.from({ length: 250 }, (_, index) => `e${index}`);
    let calls = 0;
    registerPractisingLicenceLookup(
      async () => null,
      async (ids) => {
        calls += 1;
        return new Map(ids.map((id) => [id, cycle('issued')] as const));
      },
    );
    expect((await practisingFlagsFor(roster)).size).toBe(250);
    expect(calls).toBe(1);
  });
});

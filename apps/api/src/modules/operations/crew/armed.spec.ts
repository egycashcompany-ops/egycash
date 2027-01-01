// Who counts as ARMED on the crew board, now that the answer comes from the Security register
// (SEC-4b, ADR-042).
//
// Three decisions live in `armed.ts`, and all three are the kind that are easy to get wrong in a
// way nobody notices for a year — a tick quietly on, or quietly off, for a man carrying a gun:
//
//   · a licence past its expiry does NOT arm its holder. That is the whole reason for reading a
//     register instead of a checkbox;
//   · a licence with NO expiry on file DOES. The register cannot say it lapsed, and 69 of the 192
//     personal licences in the live data are exactly that;
//   · the day is the CAIRO day. Between midnight and 02:00 the server's UTC clock is still on
//     yesterday, and a licence expiring today would read as lapsed for two hours every night.
//
// The seam is faked here rather than the collection: Operations reads the platform's door and may
// not import Security, so a fake registration is the honest test of what Operations does with the
// answer.
import { afterEach, describe, expect, it } from 'vitest';
import { type WeaponLicenceFacts } from '@ecms/contracts';
import { registerWeaponLicenceLookup } from '../../../platform/directory';
import { armedEmployeeIds, licenceIsLive } from './armed';

const licence = (expiresAt: string | null): WeaponLicenceFacts => ({
  ownership: 'company',
  kind: 'secured',
  expiresAt,
});

/** A register holding these people's licences, and nobody else's. */
const register = (held: Record<string, WeaponLicenceFacts>): void =>
  registerWeaponLicenceLookup(
    async (employeeId) => held[employeeId] ?? null,
    async (ids) =>
      new Map(ids.flatMap((id) => (held[id] === undefined ? [] : [[id, held[id]] as const]))),
  );

/** No Security module in this deployment at all. */
const noRegister = (): void =>
  registerWeaponLicenceLookup(
    async () => null,
    async () => new Map(),
  );

afterEach(noRegister);

describe('licenceIsLive', () => {
  it('arms its holder while the expiry is still ahead', () => {
    expect(licenceIsLive(licence('2026-12-31'), '2026-11-30')).toBe(true);
  });

  it('arms its holder ON the expiry day — a licence expiring today has not expired', () => {
    expect(licenceIsLive(licence('2026-11-30'), '2026-11-30')).toBe(true);
  });

  it('does not arm its holder the day after', () => {
    expect(licenceIsLive(licence('2026-11-29'), '2026-11-30')).toBe(false);
  });

  it('arms its holder when no expiry is on file — «he holds one, no date recorded»', () => {
    // The one line here that could be read either way, which is why it is pinned. Reading it the
    // other way would take the tick off 69 of the 192 personal licences in the live data.
    expect(licenceIsLive(licence(null), '2026-11-30')).toBe(true);
  });
});

describe('armedEmployeeIds', () => {
  it('names the holders of a live licence and nobody else', async () => {
    register({
      live: licence('2027-01-01'),
      undated: licence(null),
      lapsed: licence('2020-01-01'),
    });

    // On a day of its own: read on the real clock, the live licence lapsed with the year 2027.
    const armed = await armedEmployeeIds(
      ['live', 'undated', 'lapsed', 'noLicence'],
      new Date('2026-11-30T12:00:00Z'),
    );

    expect([...armed].sort()).toEqual(['live', 'undated']);
  });

  it('reads the CAIRO day, not the server’s — a licence expiring today holds at 00:30 UTC', async () => {
    // 2026-11-30T00:30:00Z is 02:30 on the 30th in Cairo, so a licence expiring on the 30th is
    // live. Read on the UTC clock it would be live too — the trap is the OTHER side of midnight.
    register({ guard: licence('2026-11-30') });
    expect([...(await armedEmployeeIds(['guard'], new Date('2026-11-30T00:30:00Z')))]).toEqual([
      'guard',
    ]);

    // 2026-11-30T22:30:00Z is already 00:30 on the FIRST of December in Cairo. The licence lapsed
    // with the Cairo day, and a board reading UTC would still be showing the gun.
    expect([...(await armedEmployeeIds(['guard'], new Date('2026-11-30T22:30:00Z')))]).toEqual([]);
  });

  it('arms nobody when no register is installed — fail-closed, for a flag about weapons', async () => {
    noRegister();
    expect([...(await armedEmployeeIds(['a', 'b', 'c']))]).toEqual([]);
  });

  it('asks the register nothing for an empty roster', async () => {
    let asked = 0;
    registerWeaponLicenceLookup(
      async () => null,
      async () => {
        asked += 1;
        return new Map();
      },
    );

    expect([...(await armedEmployeeIds([]))]).toEqual([]);
    expect(asked).toBe(0);
  });

  it('asks ONCE for the whole roster, however long it is', async () => {
    const roster = Array.from({ length: 250 }, (_, index) => `e${index}`);
    let calls = 0;
    registerWeaponLicenceLookup(
      async () => null,
      async (ids) => {
        calls += 1;
        return new Map(ids.map((id) => [id, licence(null)] as const));
      },
    );

    expect((await armedEmployeeIds(roster)).size).toBe(250);
    expect(calls).toBe(1);
  });
});

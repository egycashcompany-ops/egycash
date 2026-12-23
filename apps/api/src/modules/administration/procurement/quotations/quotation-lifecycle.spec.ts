// The quotation's state machine, tested as the pure table it is (design §5.16 specs 1 to 6; P3 plan
// §7.2, §12.1) — no database, no request, no clock. The whole table ships in P3.4, the award's rows
// included, so an edit that quietly opens a path (a withdrawn offer revived, a settled one changed)
// fails here rather than in an audit. Beside it, the one reading of time a quotation has: whether an
// offer has expired, on Cairo's calendar.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADMINISTRATION_QUOTATION_ACTIONS,
  ADMINISTRATION_QUOTATION_STATUSES as STATUSES,
  QUOTATION_EDITABLE,
  QUOTATION_LIVE,
  cairoYmd,
  ymdToUtcDate,
  type AdministrationQuotationStatus,
} from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { reachableFrom, statusesWhere, transitionsFrom } from '../../shared/lifecycle';
import {
  QUOTATION_ACTS,
  QUOTATION_ACT_KEYS,
  QUOTATION_TRANSITIONS as TABLE,
  isExpired,
} from './quotation-lifecycle';

const HERE = dirname(fileURLToPath(import.meta.url));
const TERMINAL: AdministrationQuotationStatus[] = ['selected', 'notSelected', 'withdrawn'];

describe('the table (P3 plan §7.2)', () => {
  it('holds Q1 to Q4, in the plan’s order', () => {
    expect(TABLE.map((row) => `${row.from ?? '—'} → ${row.to} · ${row.action}`)).toEqual([
      '— → received · record',
      'received → withdrawn · withdraw',
      'received → selected · select',
      'received → notSelected · notSelect',
    ]);
  });

  it('spec 1: every contract status is in the table and reachable from the start', () => {
    expect(TABLE.find((row) => row.from === null)?.to).toBe('received');
    expect([...reachableFrom(TABLE, 'received')].sort()).toEqual([...STATUSES].sort());
  });

  it('spec 2: no row is a self-loop, and every end is a real status', () => {
    for (const row of TABLE) {
      expect(row.from, `${row.action} → ${row.to}`).not.toBe(row.to);
      expect(STATUSES).toContain(row.to);
      if (row.from !== null) expect(STATUSES).toContain(row.from);
    }
  });

  it('spec 3: every status but `received` is an end, and the guard set reads the same', () => {
    expect(STATUSES.filter((status) => transitionsFrom(TABLE, status).length === 0)).toEqual(
      TERMINAL,
    );
    expect(statusesWhere(QUOTATION_EDITABLE)).toEqual(['received']);
    // A withdrawn offer alone makes room for its supplier's next; a settled one still stands.
    expect(STATUSES.filter((status) => !QUOTATION_LIVE[status])).toEqual(['withdrawn']);
  });

  it('spec 4: no status offers one action by two rows', () => {
    for (const status of STATUSES) {
      const actions = transitionsFrom(TABLE, status).map((row) => row.action);
      expect(new Set(actions).size, status).toBe(actions.length);
    }
  });

  it('spec 5: a person’s rows ask the RFQ’s edit key, which the manifest declares; the award’s and the cancel’s are the system’s', () => {
    expect(
      TABLE.map((row) => [row.action, row.permission, row.system ?? false, row.stamps ?? null]),
    ).toEqual([
      ['record', 'administrationRfq.edit', false, null],
      ['withdraw', 'administrationRfq.edit', false, 'withdrawn'],
      ['select', null, true, null],
      ['notSelect', null, true, null],
    ]);
    // A quotation has no key of its own, so none waits to be declared.
    const manifest = readFileSync(join(HERE, '../../administration.module.ts'), 'utf8');
    const declared =
      /declarePermissions\(\s*'administration',\s*'administrationRfq',[\s\S]*?\n\);/.exec(manifest);
    expect(declared?.[0]).toMatch(/\[[^\]]*'edit'[^\]]*\]/);
    expect(manifest).not.toContain("'administrationQuotation'");
  });

  it('spec 6: a reason is required of the withdrawal alone', () => {
    expect(TABLE.filter((row) => row.requiresReason === true).map((row) => row.action)).toEqual([
      'withdraw',
    ]);
  });
});

describe('the acts a quotation offers (P3 plan §4.4)', () => {
  it('are the contract’s, each from the guard set its write is held to, under the RFQ’s edit key', () => {
    expect(QUOTATION_ACTS.map((act) => act.key)).toEqual([...ADMINISTRATION_QUOTATION_ACTIONS]);
    for (const act of QUOTATION_ACTS) {
      expect([...act.from], act.key).toEqual(statusesWhere(QUOTATION_EDITABLE));
      expect(QUOTATION_ACT_KEYS[act.key], act.key).toBe('administrationRfq.edit');
    }
  });
});

describe('whether an offer has expired', () => {
  const until = ymdToUtcDate('2026-12-31');
  const at = (instant: string): boolean => isExpired(until, cairoYmd(new Date(instant)));

  it('holds all of its last day, and is expired from the day after', () => {
    expect(isExpired(until, '2026-12-30')).toBe(false);
    expect(isExpired(until, '2026-12-31')).toBe(false);
    expect(isExpired(until, '2027-01-01')).toBe(true);
  });

  it('turns at Cairo’s midnight, not at UTC’s', () => {
    // 21:59 UTC is 23:59 in Cairo; one minute later it is the next day there, and still the 31st in
    // UTC.
    expect(at('2026-12-31T21:59:59.000Z')).toBe(false);
    expect(at('2026-12-31T22:00:00.000Z')).toBe(true);
  });

  it('turns at Cairo’s midnight under summer time too', () => {
    const summer = ymdToUtcDate('2026-07-15');
    expect(isExpired(summer, cairoYmd(new Date('2026-07-15T20:59:59.000Z')))).toBe(false);
    expect(isExpired(summer, cairoYmd(new Date('2026-07-15T21:00:00.000Z')))).toBe(true);
  });
});

// The Fleet signatories' one-off copy into the database — what it writes, decided without one.
//
// The names themselves are not repeated here: this file is a test, and a test is not where people's
// names belong. What it pins is everything a careless edit would lose without a name being needed —
// a name for every block of every paper, the papers that share their people, the spellings that
// differ from paper to paper on purpose, the offices and notes the code still carries, and the rule
// that decides which papers a stored set-up leaves to the code. The writing itself, against a real
// database, is `tests/integration/fleet-go-live-signatories-to-db.spec.ts`.
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_FLEET_CUSTODY_PAPER_SIGNATURES,
  FLEET_CUSTODY_LETTERS,
  FLEET_CUSTODY_PAPERS,
  FLEET_CUSTODY_PAPER_ROLES,
  FleetCustodyPaperSetSchema,
  FleetCustodySignBlockSchema,
  FleetLicenseExpenseSignaturesSchema,
  FleetSettingKeys,
} from '@ecms/contracts';
import {
  clearSettingRegistry,
  getSettingDeclaration,
} from '../../../platform/settings/settings.registry';
import { registerFleetSettings } from '../fleet.settings';
import {
  FLEET_SIGNATORIES_TO_DB_GO_LIVE_MARK,
  SHIPPED_CUSTODY_PAPER_NAMES,
  SHIPPED_LICENSE_EXPENSE_SIGNATURES,
  SHIPPED_REPORT_NAMES,
  papersLeftToCode,
  shippedPaper,
} from './settings-defaults-to-db';

const names = (paper: (typeof FLEET_CUSTODY_PAPERS)[number]): string[] =>
  shippedPaper(paper).blocks.map((block) => block.name);
const nameOf = (paper: (typeof FLEET_CUSTODY_PAPERS)[number], role: string): string =>
  shippedPaper(paper).blocks.find((block) => block.role === role)?.name ?? '';
/** Spaces and the hamza seat dropped — the same person, however a paper spells him. */
const loose = (name: string): string => name.replace(/\s+/gu, '').replace(/[أإآ]/gu, 'ا');

describe('the run', () => {
  it('is versioned like every go-live step, under its own key', () => {
    expect(FLEET_SIGNATORIES_TO_DB_GO_LIVE_MARK).toBe('go-live:fleet-signatories-to-db:v1');
  });
});

describe('the custody papers it writes', () => {
  it('has a name for every block of every paper, in print order, and none is blank', () => {
    expect(Object.keys(SHIPPED_CUSTODY_PAPER_NAMES)).toEqual([...FLEET_CUSTODY_PAPERS]);
    for (const paper of FLEET_CUSTODY_PAPERS) {
      expect(SHIPPED_CUSTODY_PAPER_NAMES[paper], paper).toHaveLength(
        FLEET_CUSTODY_PAPER_ROLES[paper].length,
      );
      for (const name of SHIPPED_CUSTODY_PAPER_NAMES[paper])
        expect(name.trim(), paper).not.toBe('');
    }
  });

  it('writes each paper as the code still describes it — offices, flags and note — with its names', () => {
    for (const paper of FLEET_CUSTODY_PAPERS) {
      const written = shippedPaper(paper);
      const code = DEFAULT_FLEET_CUSTODY_PAPER_SIGNATURES[paper];
      expect(written.note, paper).toBe(code.note);
      expect(
        written.blocks.map(({ role, office, on }) => ({ role, office, on })),
        paper,
      ).toEqual(code.blocks.map(({ role, office, on }) => ({ role, office, on })));
      expect(names(paper), paper).toEqual([...SHIPPED_CUSTODY_PAPER_NAMES[paper]]);
    }
  });

  it('writes a set the contract accepts, paper by paper — a written paper is never read past', () => {
    const papers = Object.fromEntries(FLEET_CUSTODY_PAPERS.map((p) => [p, shippedPaper(p)]));
    expect(FleetCustodyPaperSetSchema.safeParse(papers).success).toBe(true);
    // …and stored exactly: the contract trims only the ends, his inner double spaces stay.
    for (const paper of FLEET_CUSTODY_PAPERS) {
      for (const block of shippedPaper(paper).blocks) {
        expect(FleetCustodySignBlockSchema.parse(block).name).toBe(block.name);
      }
    }
    const all = FLEET_CUSTODY_PAPERS.flatMap(names);
    expect(all.some((name) => /\S {2,}\S/u.test(name))).toBe(true);
  });

  it('hands out a copy — writing into one paper never changes another, nor the code', () => {
    const tyres = shippedPaper('tyres');
    tyres.blocks[0]!.name = 'changed';
    tyres.blocks[0]!.office = 'changed';
    expect(shippedPaper('tyres').blocks[0]!.name).not.toBe('changed');
    expect(shippedPaper('wash').blocks[0]!.name).not.toBe('changed');
    expect(DEFAULT_FLEET_CUSTODY_PAPER_SIGNATURES.tyres.blocks[0]!.office).not.toBe('changed');
  });

  it('the washing memo is his tyres paper — its names too', () => {
    expect(shippedPaper('wash')).toEqual(shippedPaper('tyres'));
  });

  it('keeps each paper’s own spelling of the same director', () => {
    const tyres = nameOf('tyres', 'director');
    const maintenance = nameOf('maintenance', 'director');
    const fuel = nameOf('fuel', 'director');
    // Three spellings on three papers…
    expect(new Set([tyres, maintenance, fuel]).size).toBe(3);
    // …of one man: the tyres and maintenance papers differ only in spacing and the hamza seat, and
    // the fuel paper writes his first name alone.
    expect(loose(tyres)).toBe(loose(maintenance));
    expect(loose(tyres).startsWith(loose(fuel))).toBe(true);
  });

  it('spells the finance manager as each letter does — «الأستاذ» on the charge, «الاستاذ» elsewhere', () => {
    const charge = nameOf('charge', 'finance');
    expect(charge.startsWith('الأستاذ')).toBe(true);
    expect(nameOf('replenish', 'finance').startsWith('الاستاذ')).toBe(true);
    expect(nameOf('settle', 'finance')).toBe(nameOf('replenish', 'finance'));
    expect(charge.replace('الأستاذ', 'الاستاذ')).toBe(nameOf('replenish', 'finance'));
  });

  it('the three letters name the same director and general manager', () => {
    for (const role of ['director', 'endorser']) {
      expect(new Set(FLEET_CUSTODY_LETTERS.map((paper) => nameOf(paper, role))).size, role).toBe(1);
    }
  });
});

describe('which papers a stored set-up leaves to the code', () => {
  const full = (): Record<string, unknown> =>
    Object.fromEntries(FLEET_CUSTODY_PAPERS.map((paper) => [paper, shippedPaper(paper)]));

  it('every paper, when nothing is stored', () => {
    expect(papersLeftToCode(null)).toEqual([...FLEET_CUSTODY_PAPERS]);
    expect(papersLeftToCode(undefined)).toEqual([...FLEET_CUSTODY_PAPERS]);
    expect(papersLeftToCode({})).toEqual([...FLEET_CUSTODY_PAPERS]);
  });

  it('none, when every paper is saved — even with a name left blank on purpose', () => {
    const saved = full();
    const blank = structuredClone(DEFAULT_FLEET_CUSTODY_PAPER_SIGNATURES.fuel);
    saved['fuel'] = blank;
    expect(papersLeftToCode(saved)).toEqual([]);
  });

  it('a paper missing, or saved under a shape the contract no longer accepts — that paper alone', () => {
    const saved = full();
    delete saved['settle'];
    const wrongOrder = shippedPaper('charge');
    wrongOrder.blocks.reverse();
    saved['charge'] = wrongOrder;
    saved['tyres'] = { blocks: 'old shape' };
    expect(papersLeftToCode(saved)).toEqual(['tyres', 'settle', 'charge']);
  });
});

describe('the licence memos’ signatures it writes', () => {
  it('fills all three, as the contract takes them', () => {
    for (const value of Object.values(SHIPPED_LICENSE_EXPENSE_SIGNATURES)) {
      expect(value.trim()).not.toBe('');
    }
    expect(FleetLicenseExpenseSignaturesSchema.parse(SHIPPED_LICENSE_EXPENSE_SIGNATURES)).toEqual(
      SHIPPED_LICENSE_EXPENSE_SIGNATURES,
    );
  });

  it('the general manager’s block keeps its several lines', () => {
    expect(SHIPPED_LICENSE_EXPENSE_SIGNATURES.generalManager.split('\n').length).toBeGreaterThan(1);
  });
});

describe('the printed reports’ names it writes', () => {
  afterEach(() => clearSettingRegistry());

  it('is the three names — the titles and the endorsement line never left the code', () => {
    expect(Object.keys(SHIPPED_REPORT_NAMES).sort()).toEqual(
      [
        FleetSettingKeys.ReportPreparedByName,
        FleetSettingKeys.ReportApprovedByName,
        FleetSettingKeys.ReportEndorsedByName,
      ].sort(),
    );
  });

  it('each is a value its setting accepts, where the code default is now empty', () => {
    registerFleetSettings();
    for (const [key, value] of Object.entries(SHIPPED_REPORT_NAMES)) {
      const declaration = getSettingDeclaration(key);
      expect(declaration?.defaultValue, key).toBe('');
      expect(declaration?.schema.safeParse(value).success, key).toBe(true);
    }
  });
});

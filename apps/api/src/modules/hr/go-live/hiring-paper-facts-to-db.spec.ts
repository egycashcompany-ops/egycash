// The one-off copy of the company's facts from the stored hiring papers (A29), without a database:
// the pattern read (`captureFacts`) against rows built from the NEW papers with invented values, and
// the guards on the caller — the api awaits it before the sync and passes what it holds, the worker
// never runs it, and its source holds no word of the papers and no figure. The copy itself is proved
// against a real mongo in `tests/integration/hr-hiring-paper-facts-to-db.spec.ts`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HIRING_PAPERS, type HiringPaper } from '../contracts/hiring-templates/hiring-papers';
import { preparedSections } from '../contracts/hiring-templates/hiring-templates.sync';
import {
  HIRING_PAPER_FACTS_TO_DB_MARK,
  captureFacts,
  type PaperSections,
} from './hiring-paper-facts-to-db';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..');

/** Source with comments removed: a call commented out must not keep a guard green. */
const code = (path: string): string =>
  readFileSync(join(API_ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
const raw = (path: string): string => readFileSync(join(API_ROOT, path), 'utf8');

const paper = (key: string): HiringPaper => {
  const found = HIRING_PAPERS.find((p) => p.key === key);
  if (found === undefined) throw new Error(`no paper ${key}`);
  return found;
};
const CONTRACT = paper('egycash.hiring.contract');
const FORM_ONE = paper('egycash.hiring.insurance-form-1');
const BANK_LETTER = paper('egycash.hiring.bank-letter');

/** Invented facts — never the company's. */
const INVENTED: Record<string, string> = {
  headOfficeAddress: 'شارع التجربة، حي العينة، المدينة',
  legalRepresentativeName: 'المستشار التجريبي',
  signatoryName: 'منير سامح التجريبي',
  insuranceNumber: '0000002',
  insuredBasicWage: '0003',
  insuranceAddress: '12 شارع العينة، المدينة',
  payrollBankName: 'بنك التجربة الوطني',
  payrollBankCode: '00004',
};

/** "The row as the previous revision stored it": the NEW sections with the values in place. */
const storedWith = (sections: PaperSections, values: Record<string, string>): PaperSections => {
  const fill = (text: string) =>
    text.replace(/\{\{company\.([a-zA-Z]+)\}\}/g, (match, field: string) => values[field] ?? match);
  return {
    header: fill(sections.header),
    body: fill(sections.body),
    footer: fill(sections.footer),
  };
};
const sectionsOf = (p: HiringPaper): PaperSections => preparedSections(p).sections;

describe('captureFacts — the values, by pattern, from the stored row', () => {
  it('reads back exactly the values a stored row printed, for each of the three papers', () => {
    expect(captureFacts(sectionsOf(CONTRACT), storedWith(sectionsOf(CONTRACT), INVENTED))).toEqual({
      matched: true,
      values: {
        headOfficeAddress: INVENTED.headOfficeAddress,
        legalRepresentativeName: INVENTED.legalRepresentativeName,
        signatoryName: INVENTED.signatoryName,
      },
    });
    expect(captureFacts(sectionsOf(FORM_ONE), storedWith(sectionsOf(FORM_ONE), INVENTED))).toEqual({
      matched: true,
      values: {
        insuranceNumber: INVENTED.insuranceNumber,
        insuredBasicWage: INVENTED.insuredBasicWage,
        insuranceAddress: INVENTED.insuranceAddress,
      },
    });
    expect(
      captureFacts(sectionsOf(BANK_LETTER), storedWith(sectionsOf(BANK_LETTER), INVENTED)),
    ).toEqual({
      matched: true,
      values: {
        payrollBankName: INVENTED.payrollBankName,
        payrollBankCode: INVENTED.payrollBankCode,
      },
    });
  });

  it('stores Arabic-Indic figures as Latin ones — the form still prints them in Arabic', () => {
    const arabic = {
      ...INVENTED,
      insuranceNumber: '٠٠٠٠٠٠٢',
      insuredBasicWage: '٠٠٠٣',
      insuranceAddress: '١٢ شارع العينة، المدينة',
    };
    const result = captureFacts(sectionsOf(FORM_ONE), storedWith(sectionsOf(FORM_ONE), arabic));
    expect(result).toEqual({
      matched: true,
      values: {
        insuranceNumber: '0000002',
        insuredBasicWage: '0003',
        insuranceAddress: '12 شارع العينة، المدينة',
      },
    });
  });

  it('refuses a row whose words changed around the value — nothing is guessed at', () => {
    const stored = storedWith(sectionsOf(CONTRACT), INVENTED);
    const reworded = {
      ...stored,
      body: stored.body.replace('بصفته المدير العام للشركة', 'بصفته مديراً للشركة'),
    };
    expect(captureFacts(sectionsOf(CONTRACT), reworded)).toEqual({ matched: false });
    // Any other section changed is refused too.
    expect(captureFacts(sectionsOf(CONTRACT), { ...stored, footer: `${stored.footer} ` })).toEqual({
      matched: false,
    });
  });

  it('refuses one fact read twice as two different values', () => {
    const stored = storedWith(sectionsOf(FORM_ONE), INVENTED);
    // The establishment's number is printed twice: in its boxes, and overleaf.
    const split = {
      ...stored,
      body: stored.body.replace(
        '<span class="at f2-ins">0000002</span>',
        '<span class="at f2-ins">0000005</span>',
      ),
    };
    expect(split.body).not.toBe(stored.body);
    expect(captureFacts(sectionsOf(FORM_ONE), split)).toEqual({ matched: false });
  });

  it('refuses a capture that holds markup, a placeholder or an entity', () => {
    for (const value of ['<b>منير</b>', '{{employee.fullName}}', 'منير&amp;سامح']) {
      const stored = storedWith(sectionsOf(CONTRACT), { ...INVENTED, signatoryName: value });
      expect(captureFacts(sectionsOf(CONTRACT), stored), value).toEqual({ matched: false });
    }
  });

  it('refuses a value its rule refuses — eight digits do not fit seven boxes, a wage is four', () => {
    const tooLong = storedWith(sectionsOf(FORM_ONE), { ...INVENTED, insuranceNumber: '00000012' });
    expect(captureFacts(sectionsOf(FORM_ONE), tooLong)).toEqual({ matched: false });
    const shortWage = storedWith(sectionsOf(FORM_ONE), { ...INVENTED, insuredBasicWage: '003' });
    expect(captureFacts(sectionsOf(FORM_ONE), shortWage)).toEqual({ matched: false });
  });

  it('refuses a row that reads two ways — a value holding the words that follow it', () => {
    // The head office comes right before the legal representative, joined by the paper's own
    // words. An (invented) head office that holds those words could be split at either of them.
    const body = sectionsOf(CONTRACT).body;
    const office = '{{company.headOfficeAddress}}';
    const join = body.slice(
      body.indexOf(office) + office.length,
      body.indexOf('{{company.legalRepresentativeName}}'),
    );
    expect(join.trim()).not.toBe('');
    expect(join).not.toMatch(/[<>{}&]/);
    const twoWays = storedWith(sectionsOf(CONTRACT), {
      ...INVENTED,
      headOfficeAddress: `شارع التجربة${join}العينة`,
    });
    expect(captureFacts(sectionsOf(CONTRACT), twoWays)).toEqual({ matched: false });
    // The same row with a head office that does not hold them reads one way, and is read.
    expect(
      captureFacts(sectionsOf(CONTRACT), storedWith(sectionsOf(CONTRACT), INVENTED)).matched,
    ).toBe(true);
  });

  it('puts the values back to give the stored row, byte for byte', () => {
    for (const p of [CONTRACT, FORM_ONE, BANK_LETTER]) {
      const stored = storedWith(sectionsOf(p), INVENTED);
      const result = captureFacts(sectionsOf(p), stored);
      expect(result.matched, p.key).toBe(true);
      if (!result.matched) continue;
      expect(storedWith(sectionsOf(p), result.values as Record<string, string>), p.key).toEqual(
        stored,
      );
    }
  });

  it('reads nothing from a paper that prints no fact, and refuses it if it differs at all', () => {
    const relatives = paper('egycash.hiring.relatives');
    expect(captureFacts(sectionsOf(relatives), sectionsOf(relatives))).toEqual({
      matched: true,
      values: {},
    });
    expect(captureFacts(sectionsOf(relatives), { ...sectionsOf(relatives), body: 'x' })).toEqual({
      matched: false,
    });
  });
});

describe('the step is called by the deploy, and holds no value', () => {
  const STEP = 'src/modules/hr/go-live/hiring-paper-facts-to-db.ts';

  it('holds no word of the papers and no figure — the values are read from the database', () => {
    const source = raw(STEP);
    expect(source).not.toMatch(
      /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u,
    );
    expect(source).not.toMatch(/[0-9]{4,}/);
  });

  it('the api awaits it right BEFORE the sync, and passes the sync what it holds', () => {
    const server = code('src/server.ts');
    const copy = server.indexOf('const facts = await runHiringPaperFactsBeforeSync();');
    const sync = server.indexOf('await syncHiringTemplates({ hold: facts.hold });');
    expect(copy).toBeGreaterThan(-1);
    expect(sync).toBeGreaterThan(copy);
    // Only that one sync: none before the copy, none without the hold.
    expect(server.match(/syncHiringTemplates\(/g)).toHaveLength(1);
  });

  it('the worker runs neither', () => {
    const worker = code('src/worker.ts');
    expect(worker).not.toContain('runHiringPaperFactsBeforeSync');
    expect(worker).not.toContain('copyHiringPaperFactsToDb');
  });

  it('runs once per version of the copy', () => {
    expect(HIRING_PAPER_FACTS_TO_DB_MARK).toBe('go-live:hr-hiring-paper-facts-to-db:v1');
    expect(HIRING_PAPER_FACTS_TO_DB_MARK).toMatch(/:v1$/u);
  });

  it('writes the settings and the run row in one transaction, and audits after the commit', () => {
    const source = code(STEP);
    const transaction = source.indexOf('await unitOfWork(async (session) => {');
    const write = source.indexOf('hiringPaperSettingsRepository.create(');
    const record = source.indexOf(
      'recordHrGoLiveRun(HIRING_PAPER_FACTS_TO_DB_MARK, counts, session)',
    );
    const audit = source.indexOf('auditService.record(');
    expect(transaction).toBeGreaterThan(-1);
    expect(write).toBeGreaterThan(transaction);
    expect(record).toBeGreaterThan(write);
    expect(audit).toBeGreaterThan(record);
    expect(source).toContain('if (isTest) return { hold: [] };');
  });

  it('declares its collections on the module manifest', () => {
    const manifest = code('src/modules/hr/hr.module.ts');
    expect(manifest).toContain("'hr_go_live_runs'");
    expect(manifest).toContain("'hr_hiring_paper_settings'");
  });
});

// «عقد جديد» for a candidate (A28) on the screens — where the hire moved, what holds it back, and
// how the papers are chosen. Read from source: the page needs a live client.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorCodes, type Locale } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { toast } from '../../../shared/ui/toast/toast-store';
import { oneYearFromIso } from './pages/CandidateContractPage';
import { toastNotGenerated } from './pages/ContractCreatePage';
import { isoOfParts, partsOfIso, START_PARTS } from './components/PaperValuesForm';

const HERE = dirname(fileURLToPath(import.meta.url));
const code = (path: string): string =>
  readFileSync(resolve(HERE, path), 'utf8')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const READY = code('../employee-management/employees/pages/EmployeesReadyPage.tsx');
const PAGE = code('pages/CandidateContractPage.tsx');
const TILE = code('components/PaperTile.tsx');
const FORM = code('components/PaperValuesForm.tsx');
const ROUTES = code('routes.tsx');

describe('«جاهزون للتعيين»', () => {
  it('prints the papers first: «طباعة العقد والمستندات» in place of «تعيين»', () => {
    expect(READY).toContain("t('employees.ready.printPapers')");
    expect(READY).toContain('navigate(`/contracts/new?offerId=${o.id}`)');
    expect(READY).not.toContain('/employees/new?offerId=');
    expect(translate('ar', 'employees.ready.printPapers')).toBe('طباعة العقد والمستندات');
  });

  it('opens «عقد جديد» in the candidate\'s mode, under the key to print', () => {
    expect(ROUTES).toContain("sp.get('offerId')");
    expect(ROUTES).toContain('<RequirePermission permission="contract.print">');
    expect(ROUTES).toContain('<CandidateContractPage offerId={offerId} />');
  });
});

describe('the candidate\'s page', () => {
  it('keeps «تعيين» off until something was printed', () => {
    expect(PAGE).toContain('disabled={!printed}');
    expect(PAGE).toContain('const printed = draft.printedAt !== null;');
    expect(PAGE).toContain('<Can permission="employee.create">');
  });

  it('prints what is ticked, or one paper alone, the tab opened on the click itself', () => {
    expect(PAGE).toContain('void print(selected.map((p) => p.key))');
    expect(PAGE).toContain('onPrint={() => void print([p.key])}');
    expect(PAGE.indexOf('openPrintWindow(')).toBeLessThan(PAGE.indexOf('render.mutateAsync({ keys, print: true })'));
  });

  it('shows the candidate\'s own papers in one row beside the title, in print order', () => {
    // The server lists their department's and job's papers in print order; the page keeps that order.
    expect(PAGE).toContain('const papers = draft?.papers ?? [];');
    expect(PAGE).toContain('toolbar={row}');
    expect(PAGE).toContain('flex min-w-0 flex-wrap gap-2 pb-1');
    expect(PAGE).toContain("t('contracts.candidate.selectAll')");
  });

  it('opens a paper\'s «تعديل» as a form in the page, beside that paper as it prints', () => {
    expect(PAGE).toContain('onEdit={() => setOpened(p.key)}');
    expect(PAGE).toContain('<PaperValuesForm paper={active}');
    expect(PAGE).toContain('render\n        .mutateAsync({ keys: [active.key], print: false })');
    expect(FORM).toContain('onBlur={() => {');
    // The employee code is shown, never typed: the hire gives the one kept at the first print.
    expect(FORM).toContain("new Set(['employee.employeeCode'])");
    expect(FORM).toContain('readOnly = READ_ONLY_VALUES,');
    expect(FORM).toContain('const fixed = readOnly.has(v.key);');
    expect(FORM).toContain('disabled={disabled || fixed}');
  });

  // «نسبها by default التاريخ مع امكانيه التعديل».
  it('shows the start date form 1 boxes in three rows as one date, «تاريخ بدء الاشتراك», the record\'s unless another is chosen', () => {
    expect(isoOfParts('5', '11', '2026')).toBe('2026-11-05');
    expect(isoOfParts('15', '11', '2026')).toBe('2026-11-15');
    expect(isoOfParts('', '', '')).toBe('');
    expect(isoOfParts('15', '11', '26')).toBe('');
    expect(partsOfIso('2026-12-01')).toEqual([
      { key: 'employment.startDay', value: '01' },
      { key: 'employment.startMonth', value: '12' },
      { key: 'employment.startYear', value: '2026' },
    ]);
    // Cleared: the three parts blank, which gives the record's own date back.
    expect(partsOfIso('').map((p) => p.value)).toEqual(['', '', '']);
    expect(START_PARTS).toEqual(['employment.startDay', 'employment.startMonth', 'employment.startYear']);
    expect(FORM).toContain('type="date"');
    expect(FORM).toContain("label={t('contracts.candidate.startDate')}");
    // The candidate's page keeps the three parts at once.
    expect(PAGE).toContain('for (const change of changes) kept.set(change.key, change.value);');
  });

  it('saves every change to the server as it is made, one after another', () => {
    expect(PAGE).toContain('chain.current = chain.current.then(');
    expect(PAGE).toContain('version: current.version');
  });

  it('moves the contract\'s end with its start: one year, to the day before', () => {
    expect(oneYearFromIso('2026-11-15')).toBe('2027-11-14');
    expect(oneYearFromIso('2028-02-29')).toBe('2029-02-28');
    expect(oneYearFromIso('2027-01-01')).toBe('2027-12-31');
  });
});

describe('the paper tiles — the owner\'s own pattern', () => {
  it('is a hidden checkbox the card answers to, blue with a check when ticked', () => {
    expect(TILE).toContain('type="checkbox"');
    expect(TILE).toContain('peer absolute h-px w-px overflow-hidden whitespace-nowrap opacity-0');
    expect(TILE).toContain('peer-checked:border-blue-400');
    expect(TILE).toContain("peer-checked:before:content-['✓']");
  });

  it('keeps «تعديل» and «طباعة» outside the label, so they never tick it', () => {
    expect(TILE.indexOf('</label>')).toBeLessThan(TILE.indexOf('onClick={onEdit}'));
  });
});

describe('the words', () => {
  it('names everything on the page in both languages', () => {
    for (const locale of ['ar', 'en'] as Locale[]) {
      for (const key of [
        'contracts.candidate.subtitle',
        'contracts.candidate.details',
        'contracts.candidate.formTitle',
        'contracts.candidate.previewOf',
        'contracts.candidate.edit',
        'contracts.candidate.printOne',
        'contracts.candidate.printSelected',
        'contracts.candidate.printFirst',
        'contracts.candidate.hired',
        'contracts.candidate.savedAuto',
        'contracts.candidate.codeAtPrint',
      ]) {
        expect(translate(locale, key), `${locale} ${key}`).not.toBe(key);
      }
    }
  });

  it('labels the page\'s fields with words that exist, never with a key', () => {
    const used = [...PAGE.matchAll(/t\('([a-zA-Z.]+)'/g)].map((m) => m[1] ?? '');
    for (const locale of ['ar', 'en'] as Locale[]) {
      for (const key of used) {
        expect(translate(locale, key), `${locale} ${key}`).not.toBe(key);
      }
    }
  });
});

// A29 — the company's facts are «بيانات الشركة في أوراق التعيين», never typed for one person:
// «عقد جديد» and a draft contract's «تعديل» do not offer them among the values to type, and an issue
// about one says where it is set.
describe('the company\'s facts on «عقد جديد»', () => {
  const CREATE = code('pages/ContractCreatePage.tsx');
  const DETAIL = code('pages/ContractDetailPage.tsx');
  const EDITOR = code('pages/TemplateEditorPage.tsx');

  it('offers no company fact for typing — only the other values the template prints', () => {
    for (const page of [CREATE, DETAIL]) {
      expect(page).toContain('.filter((key) => !isCompanyVariable(key, catalog));');
      expect(page).toContain('typable.map((key) => (');
      expect(page).not.toContain('placeholders.map((key) => (');
    }
  });

  it('words an issue about a company fact by its place on «قوالب العقود»', () => {
    for (const page of [CREATE, EDITOR]) {
      expect(page).toContain('isPaperSettingIssue(issue) ? (');
      expect(page).toContain("t('contracts.create.companyIssue', {");
    }
    expect(translate('ar', 'contracts.create.companyIssue', { label: 'المفوض بالتوقيع عن الشركة' })).toBe(
      'المفوض بالتوقيع عن الشركة: لم تُحدَّد بعد في «بيانات الشركة في أوراق التعيين» (صفحة «قوالب العقود»).',
    );
  });

  // A toast's title is one line, cut short with … past its width: the draft's being saved is the
  // title, and where the company facts are completed is its description, which wraps.
  describe('when «إنشاء وتوليد» saved the draft and generation was refused', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });
    const t = (key: string, params?: Record<string, string | number>): string =>
      translate('ar', key, params);
    const refused = (field?: string): ApiError =>
      new ApiError(
        ErrorCodes.CONTRACT_VARIABLES_MISSING,
        'missing required values',
        422,
        field === undefined
          ? undefined
          : [{ field, code: 'VALUE_MISSING', message: 'required value is empty' }],
      );

    it('says the draft was saved as the title, and where the company facts are set under it', () => {
      const info = vi.spyOn(toast, 'info');
      toastNotGenerated(t, refused('company.signatoryName'));
      expect(info.mock.calls).toEqual([
        [
          'تم حفظ المسودة.',
          '«بيانات الشركة في أوراق التعيين» ناقصة. أكملها في صفحة «قوالب العقود» قبل توليد المستند.',
        ],
      ]);
      expect(translate('en', 'contracts.create.missingCompanyFacts')).toBe(
        'The company facts on the hiring papers are incomplete. Complete them on the «Contract templates» page before generating.',
      );
      expect(CREATE).toContain('toastNotGenerated(t, error);');
    });

    it('keeps the other two refusals their one-line toast, as they were', () => {
      const info = vi.spyOn(toast, 'info');
      toastNotGenerated(t, refused('employee.fullName'));
      toastNotGenerated(t, refused());
      toastNotGenerated(t, new ApiError('BUSINESS_RULE', 'approval required', 422));
      expect(info.mock.calls).toEqual([
        [translate('ar', 'contracts.create.missingVariables')],
        [translate('ar', 'contracts.create.missingVariables')],
        [translate('ar', 'contracts.create.generateBlocked')],
      ]);
    });
  });

  it('sends back no company fact a draft still holds from before', () => {
    expect(DETAIL).toContain(
      'Object.fromEntries(Object.entries(contract.overrides).filter(([key]) => !isCompanyVariable(key))),',
    );
    expect(DETAIL).not.toContain('useState<Record<string, string>>(contract.overrides)');
  });
});

// «عقد جديد» for a candidate (A28) on the screens — where the hire moved, what holds it back, and
// how the papers are chosen. Read from source: the page needs a live client.
import { readFileSync } from 'node:fs';
import { codeFromBox, fixedPrefix } from './components/CandidateCodeField';
import { codeMayBeSaved } from './components/CandidateCodeDialog';
import { nextCodeSort } from '../employee-management/employees/pages/EmployeesReadyPage';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorCodes, type Locale, type PaperCopies } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { toast } from '../../../shared/ui/toast/toast-store';
import { oneYearFromIso } from './pages/CandidateContractPage';
import { toastNotGenerated } from './pages/ContractCreatePage';
import { copiesOf } from './components/PaperTile';
import { grossChange, isoOfParts, issuedSalary, partsOfIso, START_PARTS } from './components/PaperValuesForm';

const HERE = dirname(fileURLToPath(import.meta.url));
const code = (path: string): string =>
  readFileSync(resolve(HERE, path), 'utf8')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const READY = code('../employee-management/employees/pages/EmployeesReadyPage.tsx');
const PAGE = code('pages/CandidateContractPage.tsx');
const TILE = code('components/PaperTile.tsx');
const FORM = code('components/PaperValuesForm.tsx');
const CODE_FIELD = code('components/CandidateCodeField.tsx');
const QUERIES = code('api/contract-queries.ts');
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

// «when pressing it it will show pop up … connect both of them together … sorted from the smaller to
// bigger or bigger to smaller».
describe('the employee code on «جاهزون للتعيين»', () => {
  const draft = { employeeCode: '0103069', employeeId: null, branch: { code: '010', name: { ar: 'أ', en: 'A' } } };
  const free = { takenBy: null, keptForAnother: false };

  it('saves a changed, well-formed, free code of the candidate\'s branch — or none', () => {
    expect(codeMayBeSaved('0103070', draft, free)).toBe(true);
    expect(codeMayBeSaved('', draft, undefined)).toBe(true);
    expect(codeMayBeSaved('0103069', draft, free)).toBe(false);
    expect(codeMayBeSaved('01030', draft, free)).toBe(false);
    expect(codeMayBeSaved('0203070', draft, free)).toBe(false);
    expect(codeMayBeSaved('0103070', draft, { ...free, takenBy: '0403070' })).toBe(false);
    expect(codeMayBeSaved('0103070', draft, { ...free, keptForAnother: true })).toBe(false);
    expect(codeMayBeSaved('0103070', { ...draft, employeeId: 'e1' }, free)).toBe(false);
  });

  it('shows a kept code with «تعديل» beside it, and «إضافة الكود» where there is none', () => {
    expect(READY).toContain("{o.employeeCode ?? '—'}");
    expect(READY).toContain("t(none ? 'employees.ready.addCode' : 'common.edit')");
    expect(translate('ar', 'employees.ready.addCode')).toBe('إضافة الكود');
  });

  it('sorts smallest first, then largest first, then as the list came', () => {
    expect(nextCodeSort(null)).toBe('asc');
    expect(nextCodeSort('asc')).toBe('desc');
    expect(nextCodeSort('desc')).toBeNull();
    expect(READY).toContain("sortBy: codeSort === null ? 'respondedAt' : 'employeeCode'");
  });

  it('is the contract\'s own record: a code saved or taken there has the list read again', () => {
    const DIALOG = code('components/CandidateCodeDialog.tsx');
    expect(DIALOG).toContain('useCandidateDraft(offerId)');
    expect(DIALOG).toContain('useUpdateCandidate(offerId)');
    expect(DIALOG).toContain('<CandidateCodeField');
    expect(QUERIES).toContain('if (body.employeeCode !== undefined) void client.invalidateQueries({ queryKey: CODES_ON_LIST });');
    expect(QUERIES).toContain('if (body.print) void client.invalidateQueries({ queryKey: CODES_ON_LIST });');
  });

  it('names what it shows in both languages', () => {
    for (const locale of ['ar', 'en'] as Locale[]) {
      for (const key of ['employees.ready.addCode', 'employees.ready.codeSaved', 'employees.ready.codePrinted']) {
        expect(translate(locale, key), `${locale} ${key}`).not.toBe(key);
      }
    }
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
    expect(PAGE.indexOf('openPrintWindow(')).toBeLessThan(PAGE.indexOf('render.mutateAsync({ keys, print: true, copies })'));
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
    // The employee code has its own box above; among a paper's values it is shown, never typed.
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

  it('takes the employee code in a box, the last one issued stated under it as «تسجيل موظف» does', () => {
    expect(PAGE).toContain('<CandidateCodeField');
    expect(CODE_FIELD).toContain('rule="integer"');
    expect(CODE_FIELD).toContain(
      "t('employees.register.lastCode', { code: maskEmployeeCodeBranch(lastCode) })",
    );
    // Read live, under the key every change of an employee refreshes — never a copy in the draft.
    expect(CODE_FIELD).toContain('useContractLastEmployeeCode().data?.code');
    expect(QUERIES).toContain("queryKey: ['hr', 'employees', 'last-code', 'contract']");
    expect(QUERIES).toContain('refetchInterval: 15_000');
    expect(CODE_FIELD).toContain("t('employees.register.codeTaken', { code: use.takenBy })");
    expect(CODE_FIELD).toContain('if (!changed || error !== undefined) return;');
  });

  it('gives the code the branch\'s three digits, and takes only the number after them', () => {
    expect(fixedPrefix('010')).toBe('010');
    expect(fixedPrefix('BR1')).toBe('');
    expect(codeFromBox('010', '3070')).toBe('0103070');
    expect(codeFromBox('010', '')).toBe('');
    // The whole code, typed out of habit or pasted, is not given its branch twice.
    expect(codeFromBox('010', '0103070')).toBe('0103070');
    expect(codeFromBox('', '0103070')).toBe('0103070');
  });

  it('never prints or hires under a code other than the one in the box', () => {
    expect(PAGE.match(/if \(!codeIsSaved\(\)\)/g)).toHaveLength(2);
    const printing = PAGE.slice(PAGE.indexOf('const print = async'));
    expect(printing.indexOf('codeIsSaved()')).toBeLessThan(printing.indexOf('render.mutateAsync({ keys, print: true, copies })'));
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
        'contracts.candidate.codeStartsWith',
        'contracts.candidate.codeWrongBranch',
        'contracts.candidate.codeShape',
        'contracts.candidate.codeKept',
        'contracts.candidate.codeNotSaved',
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

/** «عايز أشيل 4 خانات … وأجيب مكانه ( الراتب ) كما هو مرفق فى الصورة» (owner, 2026-12-31). */
describe('«الراتب» on the contract and form 1', () => {
  it('is the register screen\'s own section, with «أجر/دخل الاشتراك», in place of the paper\'s salary boxes', () => {
    expect(FORM).toContain('<SalaryFields');
    expect(FORM).toMatch(/^\s+onPaper$/m);
    expect(FORM).toContain('(gross === undefined || !inSalary(v.key))');
    expect(translate('ar', 'employees.salary.subscription')).toBe('أجر/دخل الاشتراك');
  });

  it('saves the gross as its box is left — and an emptied box gives the record\'s own back', () => {
    expect(grossChange('8350', '10000', false)).toBe('8350');
    expect(grossChange('8350.50', '8350.5', true)).toBeNull();
    expect(grossChange('10000', '10000', false)).toBeNull();
    for (const empty of ['', '.', '0', '0.']) {
      expect(grossChange(empty, '10000', false), empty).toBeNull();
      expect(grossChange(empty, '8350', true), empty).toBe('');
    }
  });

  // A second box left while the first is being saved put the first one's old value back.
  it('counts what a save keeps when its turn comes, not when its box was left', () => {
    expect(PAGE).toContain('new Map(current.values.filter((v) => v.overridden)');
    expect(PAGE).not.toContain('draft.values.filter');
    // And a box shows what the server holds once its save has settled, refused or not.
    expect(FORM).toContain('void onSave(changes).then(() => letGo(');
  });

  it('shows a contract already held with the figures it was issued with', () => {
    const value = (key: string, text: string) => ({ key, label: { ar: key, en: key }, value: text, overridden: false });
    expect(
      issuedSalary([
        value('salary.fixed', '6,000'),
        value('salary.attendanceBonus', '٢٬٣٥٠٫٥'),
        value('salary.grossInWords', 'ثمانية آلاف جنيه'),
      ]),
    ).toEqual({ fixed: 6000, attendanceBonus: 2350.5, inWords: 'ثمانية آلاف جنيه' });
  });
});

/** «حط الرقم دا تلقائي بجانب العقد وأنا ممكن أغير فيه». */
describe('the number of copies', () => {
  const contract = { key: 'egycash.hiring.contract', kind: 'contract' } as const;
  const receipt = { key: 'egycash.hiring.work-receipt', kind: 'form' } as const;

  it('stands under the papers printed more than once, at their own number until it is changed', () => {
    expect(copiesOf(receipt, [], () => undefined)).toEqual({});
    expect(copiesOf(contract, [], () => undefined).copies).toBe(4);
    let changed: PaperCopies = [{ key: 'other', copies: 2 }];
    const change = (next: PaperCopies): void => {
      changed = next;
    };
    copiesOf(contract, changed, change).onCopies?.(3);
    copiesOf(contract, changed, change).onCopies?.(1);
    expect(changed).toEqual([{ key: 'other', copies: 2 }, { key: contract.key, copies: 1 }]);
    expect(copiesOf(contract, changed, change).copies).toBe(1);
  });

  it('goes with every print, and says how to print on both sides', () => {
    expect(PAGE).toContain('{...copiesOf(p, copies, setCopies)}');
    expect(PAGE).toContain("t('hiringPack.bothSides')");
    expect(translate('ar', 'hiringPack.bothSides')).toContain('على الوجهين');
    expect(translate('en', 'hiringPack.bothSides')).toContain('both sides');
  });
});

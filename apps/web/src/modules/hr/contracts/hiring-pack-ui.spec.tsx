// «مستندات التعيين» (A27) on the screens — where «طباعة المستندات» is, what it does first, and the
// template settings that decide what it prints. Read from source: these screens need a live client.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HIRING_PACK_CONTRACT_NOTES, type Locale } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { toast } from '../../../shared/ui/toast/toast-store';
import { toastContractNote } from './components/contract-note-toast';

const HERE = dirname(fileURLToPath(import.meta.url));
const code = (path: string): string =>
  readFileSync(resolve(HERE, path), 'utf8')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const BUTTON = code('components/PrintHiringPackButton.tsx');
const DOCS_PAGE = code('../recruitment/hiring-documents/pages/HiringDocsDetailPage.tsx');
const HIRE_PAGE = code('../employee-management/employees/pages/EmployeeCreatePage.tsx');
const CONTRACT_PAGE = code('pages/ContractDetailPage.tsx');
const CREATE_PAGE = code('pages/ContractCreatePage.tsx');
const EDITOR = code('pages/TemplateEditorPage.tsx');

describe('the print button', () => {
  it('opens the tab on the click itself, before asking the server — or the popup blocker wins', () => {
    expect(BUTTON.indexOf('openPrintWindow(')).toBeGreaterThan(-1);
    expect(BUTTON.indexOf('openPrintWindow(')).toBeLessThan(BUTTON.indexOf('pack.mutateAsync(employeeId)'));
    expect(BUTTON).toContain('writePrintWindow(win, set.html, { prepare: arrangeSheets })');
  });

  it('is offered only to whoever may print contracts', () => {
    expect(BUTTON).toContain('<Can permission="contract.print">');
  });

  it('says why the contract is missing, and still prints the forms', () => {
    expect(BUTTON).toContain('toastContractNote(t, set.contractNote);');
    for (const locale of ['ar', 'en'] as Locale[]) {
      for (const note of HIRING_PACK_CONTRACT_NOTES) {
        expect(translate(locale, `hiringPack.note.${note}`), `${locale} ${note}`).not.toBe(`hiringPack.note.${note}`);
      }
      expect(translate(locale, 'hiringPack.note.missingCompanyFactsTitle'), locale).not.toBe(
        'hiringPack.note.missingCompanyFactsTitle',
      );
    }
  });
});

// Why the set — or a hire — carries no contract, said by ONE helper on the three screens that print
// or hire. A toast's title is one line, cut short with … past its width: the company facts' note
// (A29) is a short title with where to complete them under it; every other note keeps its title.
describe('the note, as a toast', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const t = (key: string, params?: Record<string, string | number>): string =>
    translate('ar', key, params);

  it('says the company facts note as a short title, with where to complete them under it', () => {
    const warning = vi.spyOn(toast, 'warning');
    toastContractNote(t, 'missingCompanyFacts');
    expect(warning.mock.calls).toEqual([
      [
        'طُبعت النماذج فقط.',
        '«بيانات الشركة في أوراق التعيين» ناقصة في صفحة «قوالب العقود». أكملها ثم أعد الطباعة.',
      ],
    ]);
    expect(translate('en', 'hiringPack.note.missingCompanyFactsTitle')).toBe(
      'Only the forms were printed.',
    );
    expect(translate('en', 'hiringPack.note.missingCompanyFacts')).toBe(
      'The company facts on the hiring papers are incomplete on the «Contract templates» page. Complete them, then print again.',
    );
  });

  it('keeps every other note its one-line title, and says nothing when there is none', () => {
    const warning = vi.spyOn(toast, 'warning');
    const others = HIRING_PACK_CONTRACT_NOTES.filter((note) => note !== 'missingCompanyFacts');
    for (const note of others) toastContractNote(t, note);
    toastContractNote(t, null);
    expect(warning.mock.calls).toEqual(
      others.map((note) => [translate('ar', `hiringPack.note.${note}`)]),
    );
  });

  it('is the one helper the three screens raise it with', () => {
    const TAB = code('components/EmployeePapersTab.tsx');
    const CANDIDATE = code('pages/CandidateContractPage.tsx');
    expect(BUTTON).toContain('toastContractNote(t, set.contractNote);');
    expect(TAB).toContain('toastContractNote(t, set.contractNote);');
    expect(CANDIDATE).toContain('toastContractNote(t, done.contractNote);');
    for (const screen of [BUTTON, TAB, CANDIDATE]) expect(screen).not.toContain('hiringPack.note.');
  });
});

describe('where it is', () => {
  it('heads «مستندات التعيين», and greets a fresh hire there', () => {
    expect(DOCS_PAGE).toContain('<PrintHiringPackButton employeeId={h.employeeId}');
    expect(DOCS_PAGE).toContain("sp.get('hired') === '1'");
    expect(DOCS_PAGE).toContain("t('hiringPack.hiredBanner')");
  });

  it('is where «تعيين» lands: the employee\'s set, opened if missing', () => {
    expect(HIRE_PAGE).toContain('openDocs.mutateAsync(employee.id)');
    expect(HIRE_PAGE).toContain('navigate(`/hiring-documents/${docs.id}?hired=1`)');
    // Without the key to open the set, the hire lands where it always did.
    expect(HIRE_PAGE).toContain("can('hiringDocuments.create')");
    expect(HIRE_PAGE).toContain('navigate(`/employees/${employee.id}`)');
  });

  it('follows a generated contract — «بعد إنشاء وتوليد المستند»', () => {
    expect(CONTRACT_PAGE).toContain('{actionable && (');
    expect(CONTRACT_PAGE).toContain('<PrintHiringPackButton employeeId={c.employeeId}');
  });
});

describe('the templates', () => {
  it('never offers a form as the template of a contract, and offers the employee\'s job first', () => {
    expect(CREATE_PAGE).toContain("x.kind !== 'form'");
    expect(CREATE_PAGE).toContain('x.allJobs || x.jobTitleIds.includes(jobTitleId)');
    expect(CREATE_PAGE).toContain('if (own !== undefined) setTemplateKey(own.key);');
  });

  it('are saved with their kind, jobs and print order, and preview as they print', () => {
    expect(EDITOR).toContain('...printFields(),');
    expect(EDITOR).toContain('signatures, kind },');
    expect(EDITOR).toContain("kind === 'form' || contractTypeId === '' ? null : contractTypeId");
    // A form needs no contract type; a form printed for no job is incomplete.
    expect(EDITOR).toContain("if (kind === 'contract' && contractTypeId === '')");
    expect(EDITOR).toContain('if (!allJobs && jobTitleIds.length === 0)');
  });

  it('name every new setting in both languages', () => {
    for (const locale of ['ar', 'en'] as Locale[]) {
      for (const key of [
        'contracts.templates.kind',
        'contracts.templates.kinds.contract',
        'contracts.templates.kinds.form',
        'contracts.templates.printOrder',
        'contracts.templates.jobs',
        'contracts.templates.allJobs',
        'contracts.templates.jobsCount',
        'hiringPack.print',
        'hiringPack.printFromContract',
        'hiringPack.preparing',
        'hiringPack.popupBlocked',
        'hiringPack.empty',
        'hiringPack.contractCreated',
        'hiringPack.hiredBanner',
      ]) {
        expect(translate(locale, key), `${locale} ${key}`).not.toBe(key);
      }
    }
    expect(translate('ar', 'hiringPack.print')).toBe('طباعة المستندات');
  });
});

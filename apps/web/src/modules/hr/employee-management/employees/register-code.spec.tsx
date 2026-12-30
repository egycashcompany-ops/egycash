// «تسجيل موظف» — the code first, the branch from the code, the department from the job title.
//
// «عايز أول حاجة قبل الاسم الكامل (عربي) تبقي كود الموظف وتكتب تحته أخر كود موجود … وأول لما أكتب
// الكود تعرف على طول الفرع بتاعه … ولما الفرع يتحدد تفلتر … وأنا لو أخترت المسمي الوظيفي يختار على
// طول الإدارة والقسم التابع ليها». The rules are pure and tested as such; where they sit on the form
// is read from the page's source, since the page needs a live client to render.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { maskEmployeeCodeBranch, type JobTitlePlacementDto, type Locale } from '@ecms/contracts';
import { translate } from '../../../../platform/localization/i18n';
import { branchOfCode, idsMatching, orderTitlesForBranch, placementForTitle } from './lib/register-code';

const HERE = dirname(fileURLToPath(import.meta.url));
const PAGE = readFileSync(join(HERE, 'pages/DirectRegisterPage.tsx'), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/^\s*\/\/.*$/gm, '');

const BRANCHES = [
  { id: 'b-991', code: '991' },
  { id: 'b-997', code: '997' },
];

describe('the code names its branch', () => {
  it('reads the branch off the first three digits, as soon as there are three', () => {
    expect(branchOfCode('991', BRANCHES)?.id).toBe('b-991');
    expect(branchOfCode('9972863', BRANCHES)?.id).toBe('b-997');
    expect(branchOfCode('99', BRANCHES)).toBeUndefined();
    expect(branchOfCode('7772863', BRANCHES)).toBeUndefined();
  });

  it('states the last code by its number alone — «xxx2862», not the next one', () => {
    expect(maskEmployeeCodeBranch('9972862')).toBe('xxx2862');
    expect(translate('ar', 'employees.register.lastCode', { code: 'xxx2862' })).toBe('آخر كود مسجَّل: xxx2862');
  });
});

describe('«الرقم التأميني» — on both registrations, required by neither', () => {
  const EXTERNAL = readFileSync(join(HERE, 'components/ExternalEmployeeDialog.tsx'), 'utf8');

  it('closes the identity card, after the email, and is sent only when typed', () => {
    const at = PAGE.indexOf("<Field label={t('employees.insurance.number')}>");
    expect(at).toBeGreaterThan(PAGE.indexOf("<Field label={t('applicants.form.email')}>"));
    expect(at).toBeLessThan(PAGE.indexOf("t('employees.detail.employment')"));
    expect(PAGE).toContain("insuranceNumber.trim() === '' ? {} : { insurance:");
  });

  it('is optional on «موظف خارجي»', () => {
    expect(EXTERNAL).toContain("<Field label={t('employees.insurance.number')} htmlFor=\"external-insurance\">");
    const ready = EXTERNAL.slice(EXTERNAL.indexOf('const ready ='), EXTERNAL.indexOf('const submit ='));
    expect(ready).not.toContain('insuranceNumber');
  });
});

describe('the job title fills in the department and section', () => {
  const placements: JobTitlePlacementDto[] = [
    { jobTitleId: 'driver', departmentId: 'd-move', sectionId: 's-cars', employees: 40 },
    { jobTitleId: 'guard', departmentId: 'd-sec', sectionId: null, employees: 12 },
    { jobTitleId: 'gone', departmentId: 'd-closed', sectionId: null, employees: 3 },
  ];
  const departments = [{ id: 'd-move' }, { id: 'd-sec' }];

  it('picks where most of the branch\'s people with that title sit', () => {
    expect(placementForTitle('driver', placements, departments)).toEqual({
      departmentId: 'd-move',
      sectionId: 's-cars',
    });
    expect(placementForTitle('guard', placements, departments)).toEqual({ departmentId: 'd-sec', sectionId: '' });
  });

  it('fills in nothing for a title nobody holds there, or a department the branch no longer offers', () => {
    expect(placementForTitle('clerk', placements, departments)).toBeNull();
    expect(placementForTitle('gone', placements, departments)).toBeNull();
  });

  it('offers the branch\'s own titles first, most-held first, and hides none', () => {
    const titles = [{ id: 'clerk' }, { id: 'guard' }, { id: 'driver' }];
    const { here, elsewhere } = orderTitlesForBranch(titles, placements);
    expect(here.map((t) => t.id)).toEqual(['driver', 'guard']);
    expect(elsewhere.map((t) => t.id)).toEqual(['clerk']);
  });
});

// «عايز الإدارة والمسمي الوظيفي والقسم يكون قابل للبحث فى الأختيارات من خلال Input ميبقاش فقط
// Selection من Dropdown».
describe('the department, the section and the job are typed into', () => {
  const units = [
    { id: '64a1f0c2e4b0a1b2c3d4e5f6', name: 'الإسماعيلية — 101' },
    { id: '64a1f0c2e4b0a1b2c3d4e5f7', name: 'الأمن — 102' },
    { id: '64a1f0c2e4b0a1b2c3d4e5f8', name: 'Accounts — 201' },
  ];
  const label = (u: (typeof units)[number]): string => u.name;

  it('keeps every unit, in order, while nothing is typed', () => {
    expect(idsMatching(units, label, '')).toEqual(units.map((u) => u.id));
    expect(idsMatching(units, label, '   ')).toEqual(units.map((u) => u.id));
  });

  it('matches the name the way it is typed — hamza and ta marbuta folded, any case', () => {
    expect(idsMatching(units, label, 'الاسماعيليه')).toEqual(['64a1f0c2e4b0a1b2c3d4e5f6']);
    expect(idsMatching(units, label, 'accounts')).toEqual(['64a1f0c2e4b0a1b2c3d4e5f8']);
  });

  it('matches the name and never the id behind it', () => {
    // Every id above holds «64a1» and «e5f»; only the codes in the names say «102».
    expect(idsMatching(units, label, '64a1')).toEqual([]);
    expect(idsMatching(units, label, 'e5f')).toEqual([]);
    expect(idsMatching(units, label, '102')).toEqual(['64a1f0c2e4b0a1b2c3d4e5f7']);
  });

  it('offers the three as boxes to type into, and the branch still as the code\'s', () => {
    expect(PAGE.match(/<Combobox\b/g)).toHaveLength(3);
    expect(PAGE).toContain('options={idsMatching(departments, departmentLabel, departmentTyped)}');
    expect(PAGE).toContain('options={idsMatching(sections, sectionLabel, sectionTyped)}');
    // The branch's own titles first, as the old list's groups put them — and, once a department is
    // chosen, the jobs placed under it ahead of the others (ADR-038).
    expect(PAGE).toContain('[...titlesHere, ...titlesElsewhere],');
    expect(PAGE).toContain('options={idsMatching(placedFirst.jobs, jobTitleLabel, jobTitleTyped)}');
  });

  it('does the same in the external employee dialog, whose branch is typed into too', () => {
    const DIALOG = readFileSync(join(HERE, 'components/ExternalEmployeeDialog.tsx'), 'utf8');
    expect(DIALOG.match(/<Combobox\b/g)).toHaveLength(3);
    expect(DIALOG).toContain('id="external-department"');
    expect(DIALOG).toContain('id="external-section"');
    expect(DIALOG).toContain('id="external-job"');
    // «اعمل سيرش بحرف او اتنين» — the branch too, matched on its name.
    expect(DIALOG).toMatch(/<SearchableSelect\s+id="external-branch"/);
    expect(DIALOG).toContain('if (next !== branchId) pickBranch(next);');
    // The lists open inside the dialog's body, which is cut short unless the dialog is tall.
    expect(DIALOG).toMatch(/onClose=\{close\}[\s\S]{0,200}\btall\b/);
  });

  // A box reports a re-pick of what it already holds; a native list never did.
  it('throws nothing away when the department or the job already held is picked again', () => {
    expect(PAGE).toContain('if (id === departmentId) return;');
    expect(PAGE).toContain('if (id !== jobTitleId) pickJobTitle(id);');
    const DIALOG = readFileSync(join(HERE, 'components/ExternalEmployeeDialog.tsx'), 'utf8');
    expect(DIALOG).toContain('if (id === departmentId) return;');
  });
});

describe('the form', () => {
  it('asks for the code first, before the Arabic full name', () => {
    const identity = PAGE.slice(PAGE.indexOf("t('employees.personal.identity')"));
    const codeAt = identity.indexOf("label={t('employees.register.code')}");
    expect(codeAt).toBeGreaterThan(-1);
    expect(codeAt).toBeLessThan(identity.indexOf("t('applicants.form.fullNameAr')"));
    expect(identity.slice(codeAt, identity.indexOf('</Field>', codeAt))).toContain('rule="integer"');
  });

  it('takes the branch from the code and never lets it be picked apart from it', () => {
    expect(PAGE).toContain('const codeBranch = branchOfCode(code, branches);');
    expect(PAGE).toContain("const branchId = codeBranch?.id ?? '';");
    expect(PAGE).toContain('<Select value={branchId} disabled>');
    expect(PAGE).not.toContain('setBranchId');
  });

  it('narrows the lists to the branch, and fills them from the job title', () => {
    expect(PAGE).toContain("useDepartmentOptions(branchId === '' ? undefined : branchId)");
    expect(PAGE).toContain('useJobTitlePlacements(branchId)');
    expect(PAGE).toContain('if (id !== jobTitleId) pickJobTitle(id);');
    expect(PAGE).toContain('placementForTitle(id, placements, departments)');
  });

  it('refuses to submit a code that names no branch or whose number is taken, and sends the code', () => {
    expect(PAGE).toContain(
      'if (!codeShaped || codeBranch === undefined || checked === undefined || checked.takenBy !== null) {',
    );
    expect(PAGE).toMatch(/entryStatus,\s*code,\s*\};/);
  });
});

describe('translations', () => {
  it('names every new message in both languages', () => {
    const keys = [
      'employees.register.code',
      'employees.register.lastCode',
      'employees.register.codeBranch',
      'employees.register.codeNoBranch',
      'employees.register.codeTaken',
      'employees.register.codeRequired',
      'employees.register.branchFromCode',
      'employees.register.typeCodeFirst',
      'employees.register.titlesHereFirst',
    ];
    for (const locale of ['en', 'ar'] as Locale[]) {
      for (const key of keys) expect(translate(locale, key), `${locale} ${key}`).not.toBe(key);
    }
  });
});

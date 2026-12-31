// «مستندات التعيين» (A27) — the pieces of the printed set that carry rules, without a database.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { type ContractTemplateDoc } from '../contract-templates/contract-template.model';
import {
  arabicFigures,
  renderContractHtml,
  renderFormHtml,
  renderHiringPackHtml,
  type HiringPackPart,
  type Letterhead,
} from './contract-render';
import { dayNameOf, formatTemplateDate } from './contract-variables';
import { appliesToJob, oneYearFrom, templatesForJob } from './hiring-pack.service';

const DRIVER = new Types.ObjectId();
const GUARD = new Types.ObjectId();

const template = (over: Partial<ContractTemplateDoc>): ContractTemplateDoc =>
  ({
    _id: new Types.ObjectId(),
    key: String(new Types.ObjectId()),
    name: { ar: 'قالب', en: 'Template' },
    language: 'ar',
    sections: { header: '', body: '<p>{{employee.fullName}}</p>', footer: '' },
    signatures: [],
    ...over,
  }) as unknown as ContractTemplateDoc;

const LETTERHEAD: Letterhead = { logoDataUri: 'data:image/png;base64,AAAA', lines: ['شركة', 'إدارة الموارد البشرية'] };

describe('which documents an employee\'s job prints', () => {
  const contract = template({ name: { ar: 'العقد', en: 'Contract' }, kind: 'contract', printOrder: 1 });
  const legacy = template({ name: { ar: 'عقد قديم', en: 'Old' } }); // written before A27: no print fields
  const sheet = template({ name: { ar: 'صحيفة البيانات', en: 'Data sheet' }, kind: 'form', allJobs: true, printOrder: 10 });
  const driverCard = template({
    name: { ar: 'بطاقة السائق', en: 'Driver card' },
    kind: 'form',
    allJobs: false,
    jobTitleIds: [DRIVER],
    printOrder: 20,
  });
  const weapon = template({
    name: { ar: 'إقرار سلاح', en: 'Weapon' },
    kind: 'form',
    allJobs: false,
    jobTitleIds: [GUARD],
    printOrder: 30,
  });
  const unassigned = template({ name: { ar: 'بلا وظائف', en: 'None' }, kind: 'form', allJobs: false, jobTitleIds: [] });

  it('prints a form for its jobs only — and one for no job for nobody, not for everybody', () => {
    expect(appliesToJob(driverCard, String(DRIVER))).toBe(true);
    expect(appliesToJob(driverCard, String(GUARD))).toBe(false);
    expect(appliesToJob(unassigned, String(DRIVER))).toBe(false);
    expect(appliesToJob(sheet, String(GUARD))).toBe(true);
  });

  it('reads a template from before A27 as a contract for every job', () => {
    const { contracts, forms } = templatesForJob([legacy], String(DRIVER));
    expect(contracts).toEqual([legacy]);
    expect(forms).toEqual([]);
  });

  it('splits contracts from forms and keeps each job\'s forms in print order', () => {
    const all = [weapon, driverCard, sheet, contract, unassigned];
    const driver = templatesForJob(all, String(DRIVER));
    expect(driver.contracts).toEqual([contract]);
    expect(driver.forms.map((f) => f.name.ar)).toEqual(['صحيفة البيانات', 'بطاقة السائق']);
    expect(templatesForJob(all, String(GUARD)).forms.map((f) => f.name.ar)).toEqual(['صحيفة البيانات', 'إقرار سلاح']);
  });
});

describe('the contract the set makes', () => {
  it('runs one year, ending the day before the anniversary — «مدة هذا العقد هي عام واحد»', () => {
    expect(oneYearFrom(new Date('2026-11-15T00:00:00Z')).toISOString().slice(0, 10)).toBe('2027-11-14');
    expect(oneYearFrom(new Date('2028-02-29T00:00:00Z')).toISOString().slice(0, 10)).toBe('2029-02-28');
  });
});

describe('dates on the company\'s papers', () => {
  it('writes day/month/year in Arabic, as the papers do, and ISO in English', () => {
    expect(formatTemplateDate('2026-11-15', 'ar')).toBe('15/11/2026');
    expect(formatTemplateDate(new Date('2026-04-21T00:00:00Z'), 'ar')).toBe('21/4/2026');
    expect(formatTemplateDate('2026-11-15', 'en')).toBe('2026-11-15');
    expect(formatTemplateDate(null, 'ar')).toBe('');
  });

  it('names the day of the date itself', () => {
    expect(dayNameOf('2026-11-15', 'ar')).toBe('الأحد');
    expect(dayNameOf('2026-11-15', 'en')).toBe('Sunday');
  });
});

describe('a hiring form', () => {
  const form = template({ kind: 'form', sections: { header: '', body: '<p>{{employee.fullName}} — {{employee.phone}}</p>', footer: '' } });

  it('wears the letterhead inside its page frame', () => {
    const html = renderFormHtml(form, [{ key: 'employee.fullName', value: 'أحمد', source: 'employee', overriddenBy: null }], LETTERHEAD);
    expect(html).toContain('class="form-doc"');
    expect(html).toContain('<img src="data:image/png;base64,AAAA"');
    expect(html).toContain('إدارة الموارد البشرية');
    expect(html).toContain('أحمد');
  });

  it('prints a dotted line to fill in by hand where the record holds nothing', () => {
    const html = renderFormHtml(
      form,
      [
        { key: 'employee.fullName', value: 'أحمد', source: 'employee', overriddenBy: null },
        { key: 'employee.phone', value: '', source: 'employee', overriddenBy: null },
      ],
      LETTERHEAD,
    );
    expect(html).toContain('أحمد — <span class="blank">&nbsp;</span>');
  });
});

describe('the printed set', () => {
  const contract = template({ kind: 'contract', sections: { header: '', body: '<p>CONTRACT {{employee.fullName}}</p>', footer: '' } });
  const formA = template({ kind: 'form', sections: { header: '', body: '<p>FORM-A</p>', footer: '' } });
  const formB = template({ kind: 'form', sections: { header: '', body: '<p>FORM-B</p>', footer: '' } });
  const values = [{ key: 'employee.fullName', value: 'أحمد', source: 'employee' as const, overriddenBy: null }];

  const html = renderHiringPackHtml(
    [
      { kind: 'contract', template: contract, values, options: {} },
      { kind: 'form', template: formA, values: [] },
      { kind: 'form', template: formB, values: [] },
    ],
    'ar',
    LETTERHEAD,
  );

  it('is one document, the contract first, every later part on a fresh page', () => {
    expect(html.indexOf('CONTRACT أحمد')).toBeLessThan(html.indexOf('FORM-A'));
    expect(html.indexOf('FORM-A')).toBeLessThan(html.indexOf('FORM-B'));
    expect(html.match(/style="break-before: page;"/g)).toHaveLength(2);
    expect(html.match(/<!doctype html>/g)).toHaveLength(1);
  });

  it('frames the forms and not the contract', () => {
    const contractSection = html.slice(html.indexOf('doc-contract'), html.indexOf('doc-form'));
    expect(contractSection).not.toContain('form-doc');
    expect(html.match(/class="form-doc"/g)).toHaveLength(2);
    // The frame is the border of the forms' own named page, so it closes on every page they run
    // over; the contract stays on the default page, unframed.
    expect(html).toContain('@page form { margin: 12mm; border: 1.5px solid #111;');
    expect(html).toContain('.doc-form { page: form; }');
    expect(html.match(/class="doc doc-form"/g)).toHaveLength(2);
    expect(html).not.toContain('form-frame');
  });
});

describe('the salary on the contract', () => {
  it('splits the gross the way the register screen does, and writes it out in words', async () => {
    const { resolveContractVariables } = await import('./contract-variables');
    const employee = {
      employment: { salary: { amount: 10000, currency: 'EGP' } },
    } as unknown as Parameters<typeof resolveContractVariables>[1]['employee'];
    const { values } = await resolveContractVariables(
      ['salary.gross', 'salary.fixed', 'salary.attendanceBonus', 'salary.grossInWords'],
      { employee, code: '', startDate: '', endDate: null, language: 'ar', overrides: {}, overriddenBy: null },
    );
    expect(Object.fromEntries(values.map((v) => [v.key, v.value]))).toEqual({
      'salary.gross': '10,000',
      'salary.fixed': '7,000',
      'salary.attendanceBonus': '3,000',
      'salary.grossInWords': 'عشرة آلاف جنيه لا غير',
    });
  });

  /** «أجر/دخل الاشتراك … بيتحسب تلقائي من الأجر الشامل مقسوماً على 1.3». */
  it('counts every part from the gross typed in for the person, form 1\'s two wages with it', async () => {
    const { resolveContractVariables } = await import('./contract-variables');
    const employee = {
      employment: { salary: { amount: 10000, currency: 'EGP' } },
    } as unknown as Parameters<typeof resolveContractVariables>[1]['employee'];
    const keys = [
      'salary.gross',
      'salary.fixed',
      'salary.attendanceBonus',
      'salary.grossInWords',
      'salary.insurancePounds',
      'salary.insurancePiasters',
      'salary.grossPounds',
      'salary.grossPiasters',
    ];
    const resolve = async (overrides: Record<string, string>) =>
      (
        await resolveContractVariables(keys, {
          employee, code: '', startDate: '', endDate: null, language: 'ar', overrides, overriddenBy: null,
        })
      ).values;
    const figures = async (overrides: Record<string, string>) =>
      Object.fromEntries((await resolve(overrides)).map((v) => [v.key, v.value]));

    expect(await figures({})).toMatchObject({
      'salary.insurancePounds': '7692',
      'salary.insurancePiasters': '31',
      'salary.grossPounds': '10000',
      'salary.grossPiasters': '00',
    });
    const typed = {
      'salary.gross': '8,350.50',
      'salary.fixed': '5,845.35',
      'salary.attendanceBonus': '2,505.15',
      'salary.grossInWords': 'ثمانية آلاف وثلاثمائة وخمسون جنيهًا وخمسون قرشًا لا غير',
      'salary.insurancePounds': '6423',
      'salary.insurancePiasters': '46',
      'salary.grossPounds': '8350',
      'salary.grossPiasters': '50',
    };
    expect(await figures({ 'salary.gross': '8350.5' })).toEqual(typed);
    // Typed with its thousands marked, or in Arabic figures, it is the same amount.
    expect(await figures({ 'salary.gross': '٨٬٣٥٠٫٥' })).toEqual(typed);
    for (const value of await resolve({ 'salary.gross': '8350.5' })) expect(value.source, value.key).toBe('override');
    // A part typed on its own — the contract screen's own boxes — still prints as typed.
    expect(await figures({ 'salary.gross': '8350.5', 'salary.fixed': '6,000' })).toEqual({ ...typed, 'salary.fixed': '6,000' });
  });
});

describe('his contract as printed (A27)', () => {
  const FOOT =
    '<table class="foot"><tbody><tr><td>EGYCASH-HR-F-10-04</td><td>Issue / Rev. no.: 1/0</td><td>Issue date: 1/5/2022</td></tr></tbody></table>';
  const contract = (body = '<p>نص</p>', footer = ''): ContractTemplateDoc =>
    template({ kind: 'contract', sections: { header: '', body, footer } });
  const part = (over: { body?: string; copies?: number } = {}): HiringPackPart => ({
    kind: 'contract',
    template: contract(over.body),
    values: [],
    options: {},
    ...(over.copies === undefined ? {} : { copies: over.copies }),
  });
  const form: HiringPackPart = { kind: 'form', template: template({ kind: 'form' }), values: [] };

  // «وعايز فى كله تشيل الكود اللى بيبقى مكتوب تحت اللى هو egycash-hr-f issue».
  it('prints no document-control line, not even one an edited template still holds', () => {
    const html = renderContractHtml(contract('<p>نص</p>', `<p>تذييل</p>${FOOT}`), []);
    expect(html).not.toContain('EGYCASH-HR-F');
    expect(html).not.toContain('Issue');
    expect(html).toContain('تذييل');
    const sheet = template({ kind: 'form', sections: { header: '', body: '<p>نص</p>', footer: FOOT } });
    expect(renderFormHtml(sheet, [], LETTERHEAD)).not.toContain('EGYCASH-HR-F');
  });

  // «عايز كل الأرقام عربي في العقد.. تواريخ وأرقام ورقم قومي وهكذا».
  it('writes every figure in Arabic: the national ID, the dates day-first, the amounts, the page number', () => {
    const written = arabicFigures(
      '<p class="t14">رقم قومي 00000000000001 من 31/12/2026 بمبلغ 8,350.50 جنيها &#1571; a1@b2.com</p>',
    );
    expect(written).toBe(
      '<p class="t14">رقم قومي ٠٠٠٠٠٠٠٠٠٠٠٠٠١ من ٣١\u200F/١٢\u200F/٢٠٢٦ بمبلغ ٨٬٣٥٠٫٥٠ جنيها &#1571; a1@b2.com</p>',
    );
    const html = renderContractHtml(contract('<ol><li>بند 12</li></ol>'), []);
    expect(html).toContain('بند ١٢');
    expect(html).toContain("html[lang='ar'] .page ol { list-style-type: arabic-indic; }");
    expect(html).toContain('content: "- " counter(page, arabic-indic) " -"');
    // A contract in English keeps its own figures.
    const english = renderContractHtml({ ...contract('<p>Clause 12</p>'), language: 'en' }, []);
    expect(english).toContain('Clause 12');
    expect(english).toContain('content: "- " counter(page) " -"');
  });

  // «عنوان "البند الثالث" ظاهر فى أخر الصفحة .. عايز أرحله للصفحة التالية».
  it('opens the second page with the clause marked for it', () => {
    const html = renderContractHtml(contract('<p>قبل</p><p class="cclause page2"><b>البند الثالث</b></p><p>بعد</p>'), []);
    expect(html).toContain('<div class="firstpage"><p>قبل</p></div><p class="cclause page2"><b>البند الثالث</b></p><p>بعد</p>');
    expect(renderContractHtml(contract(), [])).not.toContain('<div class="firstpage">');
  });

  // «العقد بيطبع 4 نسخ … نموذج رقم 1 بيطبع نسختين».
  it('prints each paper as many times as its copies, one after another, each on a fresh page', () => {
    const html = renderHiringPackHtml([part({ body: '<p>عقد</p>', copies: 4 }), { ...form, copies: 2 }, form], 'ar', LETTERHEAD);
    const kinds = [...html.matchAll(/<section class="doc doc-(contract|form)/g)].map((m) => m[1]);
    expect(kinds).toEqual(['contract', 'contract', 'contract', 'contract', 'form', 'form', 'form']);
    expect(html.match(/style="break-before: page;"/g)).toHaveLength(6);
  });

  it('numbers a printed set here only when it holds one contract, once — and never a form\'s page', () => {
    const one = renderHiringPackHtml([part(), form], 'ar', LETTERHEAD);
    expect(one).toContain('counter(page, arabic-indic)');
    expect(one).toContain('@page form { @top-center { content: none; } }');
    expect(renderHiringPackHtml([part(), form, part()], 'ar', LETTERHEAD)).not.toContain('counter(page');
    expect(renderHiringPackHtml([part({ copies: 2 })], 'ar', LETTERHEAD)).not.toContain('counter(page');
  });

  it('tells the browser how to count each paper\'s pages, and the figures a contract\'s are numbered in', () => {
    const html = renderHiringPackHtml([part(), form], 'ar', LETTERHEAD);
    expect(html).toContain('<section class="doc doc-contract" data-box="174x257" data-figures="٠١٢٣٤٥٦٧٨٩">');
    expect(html).toMatch(/<section class="doc doc-form" data-box="173\.2x260\.2"/);
  });
});

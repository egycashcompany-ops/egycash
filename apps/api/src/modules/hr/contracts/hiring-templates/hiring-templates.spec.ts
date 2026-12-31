// The owner's fourteen hiring papers as templates (A27, stage 2) — what each one prints, and for
// which jobs, without a database.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { renderContractHtml, renderFormHtml } from '../contracts/contract-render';
import { FORM_ONE_PAGE_1_PNG, FORM_ONE_PAGE_2_PNG } from '../contracts/form-one-scan';
import { type ContractVariableValue } from '../contracts/contract.model';
import { HIRING_PAPER_SETTING_FIELDS, HIRING_PAPER_SETTING_PLACEHOLDERS } from '@ecms/contracts';
import { CATALOG_KEYS, CONTRACT_VARIABLE_CATALOG } from '../shared/variable-catalog';
import { HIRING_PAPERS, optionalForJob, type HiringPaper } from './hiring-papers';
import { jobKey, matchesJob } from '../../shared/job-match';
import { hiringFactPapers, jobsFor, preparedSections } from './hiring-templates.sync';

const paper = (key: string): HiringPaper => {
  const found = HIRING_PAPERS.find((p) => p.key === key);
  if (found === undefined) throw new Error(`no paper ${key}`);
  return found;
};
const CONTRACT = paper('egycash.hiring.contract');
const WEAPON = paper('egycash.hiring.weapon');
const CARDS = HIRING_PAPERS.filter((p) => p.key.startsWith('egycash.hiring.card.'));

/** Which job papers (the weapon declaration and the cards) a job named `name` prints. */
const papersFor = (name: string): string[] =>
  HIRING_PAPERS.filter((p) => p.jobs !== 'all' && matchesJob(p.jobs, name)).map((p) => p.key);

const SAMPLES: ContractVariableValue[] = CONTRACT_VARIABLE_CATALOG.map((v) => ({
  key: v.key,
  value: v.sample,
  source: v.source,
  overriddenBy: null,
}));

describe('the fourteen papers', () => {
  it('are the contract, «نموذج رقم (1)», five more forms for every job and seven job description cards', () => {
    expect(HIRING_PAPERS).toHaveLength(14);
    expect(new Set(HIRING_PAPERS.map((p) => p.key)).size).toBe(14);
    expect(HIRING_PAPERS.filter((p) => p.kind === 'contract')).toEqual([CONTRACT]);
    // The weapon declaration among them — for every job, ticked for crew leaders only.
    expect(HIRING_PAPERS.filter((p) => p.kind === 'form' && p.jobs === 'all')).toHaveLength(6);
    expect(CARDS).toHaveLength(7);
  });

  it('print the contract first, one copy, for every job', () => {
    expect(CONTRACT.jobs).toBe('all');
    expect(CONTRACT.printOrder).toBe(0);
    for (const p of HIRING_PAPERS.filter((x) => x !== CONTRACT)) expect(p.printOrder).toBeGreaterThan(0);
  });

  it('are stored exactly as written — the sanitizer drops nothing from them', () => {
    for (const p of HIRING_PAPERS) expect(preparedSections(p).sections, p.key).toEqual(p.sections);
  });

  it('use only variables the catalog knows, so every one of them can publish', () => {
    for (const p of HIRING_PAPERS) {
      const unknown = preparedSections(p).placeholders.filter((key) => !CATALOG_KEYS.has(key));
      expect(unknown, p.key).toEqual([]);
    }
    expect(preparedSections(CONTRACT).placeholders).toEqual(
      expect.arrayContaining([
        'employee.fullName',
        'employee.nationalId',
        'job.title',
        'contract.startDate',
        'contract.endDate',
        'salary.fixed',
        'salary.attendanceBonus',
        'salary.gross',
        'salary.grossInWords',
      ]),
    );
  });

  it('name every paper in both languages, and label every signature', () => {
    for (const p of HIRING_PAPERS) {
      expect(p.name.ar.trim(), p.key).not.toBe('');
      expect(p.name.en.trim(), p.key).not.toBe('');
      for (const block of p.signatures) expect(block.label.trim(), p.key).not.toBe('');
    }
  });

  it('carry none of the sample employee the bank letter was sent with', () => {
    const all = JSON.stringify(HIRING_PAPERS);
    expect(all).not.toMatch(/\d{14}/); // a national ID
    expect(all).not.toMatch(/01\d{9}/); // a mobile number
    expect(all).not.toMatch(/\d{6}/); // an employee code
    expect(all).not.toMatch(/[A-Z]:\\/); // a path on somebody's computer
  });

  // A29 — JS `\d` is ASCII only, and the company's facts were once written here in Arabic-Indic
  // figures: those, and any longer run of Latin ones, are a value somebody typed into the code.
  it('carry none of the company\'s facts: no Arabic-Indic figure, no run of five digits, placeholders where they print', () => {
    const all = JSON.stringify(HIRING_PAPERS);
    expect(all).not.toMatch(/[\u0660-\u0669\u06F0-\u06F9]/);
    expect(all).not.toMatch(/[0-9]{5,}/);
    const body = paper('egycash.hiring.insurance-form-1').sections.body;
    const places: Record<string, string> = {
      'f1-est': '<span class="cells c7">{{company.insuranceNumber}}</span>',
      'f1-wage': '<span class="cells c4">{{company.insuredBasicWage}}</span>',
      'f2-ins': '{{company.insuranceNumber}}',
      'f2-addr': '{{company.insuranceAddress}}',
    };
    for (const [place, held] of Object.entries(places)) {
      expect(body, place).toContain(`<span class="at ${place}">${held}</span>`);
    }
  });

  it('print the company\'s facts from its settings, each where it belongs, and nowhere else', () => {
    const keysOf = (key: string) => preparedSections(paper(key)).placeholders;
    const contractKeys = HIRING_PAPER_SETTING_FIELDS.filter((def) => def.group === 'contract').map((def) => def.placeholder);
    // The contract's first party: exactly the three contract facts, the offices still in his words.
    expect(keysOf('egycash.hiring.contract').filter((key) => HIRING_PAPER_SETTING_PLACEHOLDERS.includes(key))).toEqual(contractKeys);
    const firstParty = /<u>أولاً<\/u>:-([^<]*)<\/b>/.exec(CONTRACT.sections.body)?.[1] ?? '';
    expect(firstParty).toContain('ويمثلها قانوناً السيد {{company.legalRepresentativeName}} رئيس مجلس الإدارة');
    expect(firstParty).toContain('السيد {{company.signatoryName}} بصفته المدير العام للشركة');
    expect(firstParty).toContain('الكائن مقرها {{company.headOfficeAddress}}، ويمثلها');
    expect(keysOf('egycash.hiring.insurance-form-1')).toEqual(
      expect.arrayContaining(['company.insuranceNumber', 'company.insuredBasicWage', 'company.insuranceAddress']),
    );
    expect(keysOf('egycash.hiring.bank-letter')).toEqual(
      expect.arrayContaining(['company.payrollBankName', 'company.payrollBankCode']),
    );
    expect(hiringFactPapers().map((p) => p.key)).toEqual([
      'egycash.hiring.contract',
      'egycash.hiring.insurance-form-1',
      'egycash.hiring.bank-letter',
    ]);
    // Every fact is printed by one of the three, and no other paper prints any.
    const printed = new Set(hiringFactPapers().flatMap((p) => preparedSections(p).placeholders));
    for (const key of HIRING_PAPER_SETTING_PLACEHOLDERS) expect(printed.has(key), key).toBe(true);
    for (const p of HIRING_PAPERS.filter((x) => !hiringFactPapers().includes(x))) {
      expect(preparedSections(p).placeholders.filter((key) => HIRING_PAPER_SETTING_PLACEHOLDERS.includes(key)), p.key).toEqual([]);
    }
  });
});

describe('what they print', () => {
  it('fills the contract from the employee — the salary split and in words, one year', () => {
    const html = renderContractHtml({ ...CONTRACT, language: 'ar' }, SAMPLES);
    expect(html).toContain('عقد عمل محدد المدة');
    // «عايز كل الأرقام عربي في العقد.. تواريخ وأرقام ورقم قومي وهكذا».
    expect(html).toContain('السيد/ أحمد محمد علي المقيم في القاهرة ويحمل رقم قومي ٢٩٠٠١٠١١٢٣٤٥٦٧');
    expect(html).toContain('تبدأ من ٢٠٢٦-٠٨-٠١ وتنتهي في ٢٠٢٧-٠٧-٣١');
    expect(html).toContain('<td>٧٬٠٠٠ جنيها</td>');
    expect(html).toContain('<td>٣٬٠٠٠ جنيها</td>');
    expect(html).toContain('( فقط عشرة آلاف جنيه لا غير )');
    expect(html.slice(html.indexOf('<body>'))).not.toMatch(/>[^<]*[0-9][^<]*</);
    expect(html).not.toContain('{{');
  });

  it('prints every form but the bank letter BLANK, for the employee to write on by hand', () => {
    // «نموزج 1 و العقد و خطاب البنك هما الوحيدين اللي هيتملو … و الباقي لازم يكون فاضي».
    const forms = HIRING_PAPERS.filter((x) => x.kind === 'form');
    const filled = new Set(['egycash.hiring.bank-letter', 'egycash.hiring.insurance-form-1']);
    for (const p of forms.filter((x) => !filled.has(x.key))) {
      expect(preparedSections(p).placeholders, p.key).toEqual([]);
      const printed = renderFormHtml({ ...p, language: 'ar' }, SAMPLES, { logoDataUri: 'data:,', lines: ['شركة'] });
      expect(printed, p.key).not.toContain('أحمد محمد علي');
    }
    // The bank letter is filled, and leaves a line where the record has nothing.
    const letter = paper('egycash.hiring.bank-letter');
    const printed = renderFormHtml({ ...letter, language: 'ar' }, SAMPLES, { logoDataUri: 'data:,', lines: ['شركة'] });
    expect(printed).not.toContain('{{');
    const empty = renderFormHtml({ ...letter, language: 'ar' }, [], { logoDataUri: 'data:,', lines: ['شركة'] });
    expect(empty).toContain('<span class="blank">&nbsp;</span>');
  });

  // «وعايز فى كله تشيل الكود اللى بيبقى مكتوب تحت اللى هو egycash-hr-f issue وهكذا».
  it('prints no document-control line on any paper', () => {
    for (const p of HIRING_PAPERS) {
      expect(p.sections.footer, p.key).toBe('');
      expect(JSON.stringify(p), p.key).not.toMatch(/EGYCASH-HR-F|Issue/);
    }
    // A newer revision: the boot rewrites the rows it wrote before.
    for (const key of ['data-sheet', 'work-receipt', 'relatives']) expect(paper(`egycash.hiring.${key}`).revision, key).toBe(3);
  });

  it('prints his contract in his type: starred clauses, the third opening the second page', () => {
    const body = CONTRACT.sections.body;
    // «عايز أحذف بسم الله الرحمن الرحيم اللى فوق عنوان (عقد عمل محدد المدة)».
    expect(body).not.toContain('بسم الله');
    expect(body.replace(/<[^>]+>/g, '').startsWith('عقد عمل محدد المدة')).toBe(true);
    expect(body).toMatch(/<p class="[^"]*\bpage2\b[^>]*>(<[^>]+>)*البند الثالث</);
    expect(body.match(/\bpage2\b/g)).toHaveLength(1);
    expect(body).toContain('<ul class="t14 l1 star">');
    expect(body).toContain('لدمة لا تقل عن خمس سنوات والا فيلتزن');
    expect(body).toContain('ونسة للتأمينات الإجتماعية');
    expect(CONTRACT.sections.header).toBe('');
    // 4: no basmala and no document-control line, the third clause on the second page.
    expect(CONTRACT.revision).toBe(4);
  });

  // «ومش عايز فى النهاية أسم الطرف التاني يظهر فى التوقيع».
  it('leaves the second party\'s name at the signatures to the hand — it is in the opening only', () => {
    const body = CONTRACT.sections.body;
    expect(body.match(/\{\{employee\.fullName\}\}/g)).toHaveLength(1);
    expect(body.indexOf('{{employee.fullName}}')).toBeLessThan(body.indexOf('البند الأول'));
    expect(body.slice(body.lastIndexOf('<table'))).toContain('الاسم/');
  });

  it('keeps his words as he spells them', () => {
    expect(paper('egycash.hiring.card.atm-specialist').sections.body).toContain('لماكينات الصراف اللآلي .');
    expect(paper('egycash.hiring.card.cit-specialist').sections.body).toContain('القيام بهمام تجهيز');
    expect(paper('egycash.hiring.card.treasurer').sections.body).toContain('عهده إداراة العمليات');
    expect(paper('egycash.hiring.card.atm-crew-leader').sections.body).toContain('اثتاء عمليه التغذيه');
    expect(paper('egycash.hiring.card.security-guard').sections.body).toContain('متاابعة ومراقبة');
    expect(WEAPON.sections.body).toContain('إدراة الـمـوارد الـبـشـريـة');
    expect(paper('egycash.hiring.bank-letter').sections.body).toContain('تفضلو بقبول فائق الاحترام');
    expect(paper('egycash.hiring.data-sheet').sections.body).toContain('رقم هاتف للطوارئى :');
  });

  it('sets each card in his own shape for it', () => {
    // Four columns and «الإدارة / الإطـار / الـمـسـئـولـية» …
    const columns = paper('egycash.hiring.card.atm-specialist').sections.body;
    expect(columns).toContain('<td><b>الـمـسـمـى الـوظـيـفـي :</b></td><td><b>أخـصـائـى صـراف آلـى</b>');
    expect(columns).toContain('الإطـار الـعـام للـوظـيـفة');
    expect(columns).toContain('نـطـاق الـمـسـئـولـية :');
    // … or each label and its value in one cell, «الادارة / الاطـار / الـمـسـئـولـيه».
    const joined = paper('egycash.hiring.card.security-guard').sections.body;
    expect(joined).toContain('<td><b>الادارة الـتـابـع لـهـا : ');
    expect(joined).toContain('الاطـار الـعـام للـوظـيـفة');
    expect(joined).toContain('نـطـاق الـمـسـئـولـيه :');
    // Both end with the name and signature left blank.
    for (const card of CARDS) expect(card.sections.body, card.key).toContain('<td><b>الإسم :</b></td></tr><tr><td><b>التوقيع :</b></td>');
  });

  it('puts the employee\'s code into the bank letter, twice, and leaves the bank branch to fill in', () => {
    const body = paper('egycash.hiring.bank-letter').sections.body;
    expect(body.match(/\{\{employee\.employeeCode\}\}/g)).toHaveLength(2);
    // The payroll bank and the company's code there: the company's settings (A29), never a figure here.
    expect(body).toContain('<b>السادة {{company.payrollBankName}} فرع / ');
    expect(body).toContain('ربط الحساب بكود الشركة ({{company.payrollBankCode}})');
    expect(paper('egycash.hiring.bank-letter').revision).toBe(3);
    expect(body).toMatch(/فرع \/ \.{10,}/);
  });

  it('leaves the work receipt\'s day and five lines to write on', () => {
    const body = paper('egycash.hiring.work-receipt').sections.body;
    expect(body).toContain('أنـه فـى يـوم :');
    expect(body.match(/<td class="dots"><\/td>/g)).toHaveLength(5);
  });

  it('leaves the licence\'s expiry to write on the weapon declaration', () => {
    expect(WEAPON.sections.body).toMatch(/بتاريخ إنتهاء (&nbsp;)+\/(&nbsp;)+\/(&nbsp;)+202 /);
  });
});

describe('which job prints which paper — matched by the job\'s name', () => {
  it('folds the spellings a job title is typed with', () => {
    expect(jobKey('أخصائى عد و فرز')).toBe(jobKey('اخصائي عد وفرز'));
    expect(jobKey('أمين خزينة')).toBe(jobKey('امين خزينه'));
    expect(jobKey('أخصائى صراف آلى')).toBe(jobKey('اخصائى صراف الى'));
  });

  it('gives each job its own card', () => {
    expect(papersFor('اخصائى صراف الى')).toEqual(['egycash.hiring.card.atm-specialist']);
    expect(papersFor('اخصائي عد وفرز')).toEqual(['egycash.hiring.card.counting-specialist']);
    expect(papersFor('أخصائي نقل أموال')).toEqual(['egycash.hiring.card.cit-specialist']);
    expect(papersFor('اخصائي تجهيز')).toEqual(['egycash.hiring.card.preparation-specialist']);
    expect(papersFor('امين خزينة')).toEqual(['egycash.hiring.card.treasurer']);
    expect(papersFor('مراقب امن')).toEqual(['egycash.hiring.card.security-guard']);
  });

  it('gives the crew leader his ATM card — another crew leader none', () => {
    expect(papersFor('قائد طاقم')).toEqual(['egycash.hiring.card.atm-crew-leader']);
    expect(papersFor('قائد طاقم صراف آلي')).toEqual(['egycash.hiring.card.atm-crew-leader']);
    expect(papersFor('قائد طاقم نقل أموال')).toEqual([]);
  });

  it('offers the weapon declaration to every job, ticked for crew leaders only — «لكلو بس مطفيه وللقائد معموله mark»', () => {
    expect(WEAPON.jobs).toBe('all');
    expect(optionalForJob(WEAPON.key, 'قائد طاقم')).toBe(false);
    expect(optionalForJob(WEAPON.key, 'قائد طاقم نقل أموال')).toBe(false);
    expect(optionalForJob(WEAPON.key, 'أخصائي نقل أموال')).toBe(true);
    expect(optionalForJob(WEAPON.key, 'مراقب أمن')).toBe(true);
    // A job whose name is unknown is offered it unticked too.
    expect(optionalForJob(WEAPON.key, null)).toBe(true);
    // Every other paper is ticked for every job it prints for.
    for (const p of HIRING_PAPERS.filter((x) => x.key !== WEAPON.key)) {
      expect(optionalForJob(p.key, 'مراقب أمن'), p.key).toBe(false);
    }
  });

  it('takes a grade after the name, and nothing that merely shares a word', () => {
    expect(papersFor('أمين خزينة أول')).toEqual(['egycash.hiring.card.treasurer']);
    expect(papersFor('مشرف تشغيل صراف آلي')).toEqual([]);
    expect(papersFor('سائق')).toEqual([]);
    expect(papersFor('قائد')).toEqual([]);
  });

  it('lists the matching jobs\' ids, and none for a paper every job prints', () => {
    const leader = { _id: new Types.ObjectId(), name: { ar: 'قائد طاقم' } };
    const driver = { _id: new Types.ObjectId(), name: { ar: 'سائق' } };
    expect(jobsFor(paper('egycash.hiring.card.atm-crew-leader').jobs, [leader, driver])).toEqual([leader._id]);
    expect(jobsFor(CONTRACT.jobs, [leader, driver])).toEqual([]);
    expect(jobsFor(WEAPON.jobs, [leader, driver])).toEqual([]);
  });
});

describe('«نموذج رقم (1)» — the social-insurance registration', () => {
  const FORM = paper('egycash.hiring.insurance-form-1');
  const LETTERHEAD = { logoDataUri: 'data:image/png;base64,LOGO', lines: ['شركة'] };
  const value = (key: string, text: string): ContractVariableValue => ({ key, value: text, source: 'employee', overriddenBy: null });
  const html = renderFormHtml({ ...FORM, language: 'ar' }, [
    value('employee.nationalId', '29501011234567'),
    value('employee.fullName', 'أحمد محمد علي'),
    value('employment.startDay', '05'),
    value('employment.startMonth', '11'),
    value('employment.startYear', '2026'),
    value('company.name', 'إيجي كاش'),
  ], LETTERHEAD);

  it('prints for every job, right after the contract, filled from the record', () => {
    expect(FORM).toMatchObject({ kind: 'form', jobs: 'all', printOrder: 5 });
    expect(preparedSections(FORM).placeholders).toEqual(
      expect.arrayContaining(['employee.nationalId', 'employee.fullName', 'employment.startYear', 'company.name']),
    );
  });

  it('prints the job as social insurance names it, and its occupation code — «مسميات الوظائف لدى التأمينات»', () => {
    const { placeholders } = preparedSections(FORM);
    expect(placeholders).toEqual(expect.arrayContaining(['job.insuranceTitle', 'job.occupationCode1', 'job.occupationCode2']));
    expect(placeholders).not.toContain('job.title');
    expect(FORM.sections.body).toContain(
      '<span class="at f1-occ1"><span class="cells c3">{{job.occupationCode1}}</span></span>' +
        '<span class="at f1-occ2"><span class="cells c3">{{job.occupationCode2}}</span></span>',
    );
    // A newer revision: the boot rewrites the row it wrote before. 7: the wages from his gross salary.
    expect(FORM.revision).toBe(7);
  });

  it('writes each digit in its own box, left to right, in Arabic figures, and leaves the rest of a row empty', () => {
    const boxes = (count: number, chars: string) =>
      `<span class="cells c${count}">${[...chars.padEnd(count, ' ')].map((c) => `<i>${c === ' ' ? '&nbsp;' : c}</i>`).join('')}</span>`;
    // «كل الارقام بالعربي».
    expect(html).toContain(`<span class="at f1-nid">${boxes(14, '٢٩٥٠١٠١١٢٣٤٥٦٧')}</span>`);
    expect(html).toContain(`<span class="at f1-day">${boxes(2, '٠٥')}</span>`);
    expect(html).toContain(`<span class="at f1-month">${boxes(2, '١١')}</span>`);
    expect(html).toContain(`<span class="at f1-year">${boxes(4, '٢٠٢٦')}</span>`);
    expect(html).toContain(`<span class="at f1-ins">${boxes(9, '')}</span>`); // the insurance number the record does not hold
    expect(html).toContain('<span class="at f1-cat">✓</span>'); // «عاملين لدى الغير»
  });

  it('registers the basic wage from the company\'s settings, in four boxes', () => {
    // The pounds in the last four of the five boxes, the piasters in their two.
    expect(FORM.sections.body).toContain(
      '<span class="at f1-wage"><span class="cells c4">{{company.insuredBasicWage}}</span></span><span class="at f1-qirsh"><span class="cells c2">00</span></span>',
    );
    const wage = renderFormHtml({ ...FORM, language: 'ar' }, [value('company.insuredBasicWage', '0002')], LETTERHEAD);
    expect(wage).toContain('<span class="at f1-wage"><span class="cells c4"><i>٠</i><i>٠</i><i>٠</i><i>٢</i></span></span>');
  });

  /**
   * «انا عاوز النموزج بردو شبه منا بعتو بظبط مفهوش اي تعديل خالص و بيتملي عادي بس الشكل اللي ادتولك
   * بظبط». His two pages as he sent them, and nothing of the form written again: what the paper
   * itself holds is the values and where they go — no word of the form's own.
   */
  it('prints on his own two pages as he sent them, and writes nothing of the form again', () => {
    expect(html).not.toContain('data:image/png;base64,LOGO');
    expect(html).toContain('<section class="doc doc-form doc-scan" data-pages="2">');
    expect(html).toContain('<div class="scan f1p1">');
    expect(html).toContain('<div class="scan f1p2">');
    expect(html).toContain('@page scan { margin: 0;');
    expect(html).toContain(FORM_ONE_PAGE_1_PNG.slice(0, 120));
    expect(html).toContain(FORM_ONE_PAGE_2_PNG.slice(0, 120));
    // What the paper itself holds: the tick and the piasters' two zeros. The company's number,
    // address and basic wage are its settings (A29).
    const own = FORM.sections.body
      .replace(/\{\{[a-zA-Z0-9.]+\}\}/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, '');
    expect(own).toBe('✓00');
    expect(FORM.sections.header).toBe('');
    // As the boot writes it: every page, place and row of boxes survives the template's sanitizing.
    expect(preparedSections(FORM).sections.body).toBe(FORM.sections.body);
  });

  /**
   * «رقم المنشاه موجود فيها 8 مربعات هنثبت اول مربع و هنحط من تاني مربع الرقم … بالعربي من الشمال
   * لليمين … و في الصفحه التاني في حاجه اسمها رقمها التاميني … و العنوان … كل الارقام بالعربي». The
   * number and the address are the company's settings (A29); the values here are invented.
   */
  it('prints the establishment\'s number from the settings — the first of its eight boxes empty — and, overleaf, its insurance number and address', () => {
    const boxes = (chars: string) => `<span class="cells c7">${[...chars].map((c) => `<i>${c}</i>`).join('')}</span>`;
    const filled = renderFormHtml({ ...FORM, language: 'ar' }, [
      value('company.insuranceNumber', '0000001'),
      value('company.insuranceAddress', '10 شارع التجربة، المدينة'),
    ], LETTERHEAD);
    expect(filled).toContain(`<span class="at f1-est">${boxes('٠٠٠٠٠٠١')}</span>`);
    expect(filled).toContain('<span class="at f2-ins">٠٠٠٠٠٠١</span>');
    expect(filled).toContain('<span class="at f2-addr">١٠ شارع التجربة، المدينة</span>');
    // Not set: empty boxes, and nothing overleaf.
    expect(html).toContain(`<span class="at f1-est">${boxes('       ').replace(/<i> <\/i>/g, '<i>&nbsp;</i>')}</span>`);
    expect(html).toContain('<span class="at f2-ins"><span class="blank">&nbsp;</span></span>');
    expect(html).toContain('<span class="at f2-addr"><span class="blank">&nbsp;</span></span>');
  });

  // «في الصفحه التانيه فالنموزج اقر انا دي سبها متكتبش فيها اسم الموظف».
  it('leaves «أقر أنا» overleaf for the hand — his name only on the first page', () => {
    const overleaf = FORM.sections.body.slice(FORM.sections.body.indexOf('<div class="scan f1p2">'));
    expect(overleaf).not.toContain('{{employee.fullName}}');
    expect(overleaf).not.toContain('f2-name');
    expect(html).toContain('<span class="at f1-name">أحمد محمد علي</span>');
    expect(html.match(/أحمد محمد علي/g)).toHaveLength(1);
  });

  // «و نشيل التاريخ اللي موجو في تحريرا في».
  it('writes no date at «تحريراً في» — its strokes are left for the hand', () => {
    const { placeholders } = preparedSections(FORM);
    for (const key of ['contract.currentDay', 'contract.currentMonth', 'contract.currentYear']) expect(placeholders).not.toContain(key);
    expect(FORM.sections.body).not.toMatch(/f1-t(day|month|year)/);
  });

  // «أجر/دخل الاشتراك ودا بيتحسب تلقائي من الأجر الشامل مقسوماً على 1.3 مع كتابه كل من أجر/دخل
  // الاشتراك و الأجر الشامل فى طلب اشتراك مؤمن عليه (نموذج رقم 1)».
  it('writes the subscription wage and the comprehensive wage of his own salary, the pounds at the end of their boxes', () => {
    const wages = renderFormHtml({ ...FORM, language: 'ar' }, [
      value('salary.insurancePounds', '7692'),
      value('salary.insurancePiasters', '31'),
      value('salary.grossPounds', '10000'),
      value('salary.grossPiasters', '00'),
    ], LETTERHEAD);
    expect(wages).toContain(
      '<span class="at f1-subwage"><span class="cells c5 end"><i>&nbsp;</i><i>٧</i><i>٦</i><i>٩</i><i>٢</i></span></span>' +
        '<span class="at f1-subqirsh"><span class="cells c2"><i>٣</i><i>١</i></span></span>',
    );
    expect(wages).toContain(
      '<span class="at f1-totwage"><span class="cells c5 end"><i>١</i><i>٠</i><i>٠</i><i>٠</i><i>٠</i></span></span>' +
        '<span class="at f1-totqirsh"><span class="cells c2"><i>٠</i><i>٠</i></span></span>',
    );
    // No longer the job's «الراتب الثابت».
    expect(preparedSections(FORM).placeholders.filter((key) => key.startsWith('job.fixedSalary'))).toEqual([]);
  });

  it('keeps an e-mail address in its own figures — every other number in Arabic', () => {
    const mail = renderFormHtml({ ...FORM, language: 'ar' }, [
      value('employee.email', 'm.ahmed95@example.com'),
      value('employee.phone', '01000000000'),
    ], LETTERHEAD);
    expect(mail).toContain('<span class="at f1-email">m.ahmed95@example.com</span>');
    expect(mail).toContain('<span class="at f1-phone">٠١٠٠٠٠٠٠٠٠٠</span>');
    // A tag's classes keep theirs.
    expect(mail).toContain('<span class="at f1-occ1"><span class="cells c3">');
  });

  it('keeps the scan as he sent it: 1700 × 2800 pixels a page, the whole Legal page at 200 dpi', () => {
    for (const page of [FORM_ONE_PAGE_1_PNG, FORM_ONE_PAGE_2_PNG]) {
      const png = Buffer.from(page.slice('data:image/png;base64,'.length), 'base64');
      expect(png.subarray(1, 4).toString()).toBe('PNG');
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1700, 2800]);
    }
  });

  it('writes nothing where the record is empty — the form\'s own dots are the blank', () => {
    expect(html).toContain('.form-doc .scan .blank { display: none; }');
  });
});

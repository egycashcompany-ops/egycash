// The owner's relatives form, as it prints (SEC-2b, design §4.1).
//
// «أنا عايزه يملا بيانات الوثيقة إلكترونياً بس تظهرلى بالشكل دا» — the layout IS the deliverable
// here, so it is pinned: his thirteen blocks in HIS order, each block's own column names, his
// spellings, the declaration and the note. A test that only checked "it renders some HTML" would
// pass while the paper a clerk carries to a police station stopped looking like his.
import { describe, expect, it } from 'vitest';
import {
  type SecurityLicenceRelativesForm,
  type SecurityRelativesApplicantDto,
} from '@ecms/contracts';
import { RELATIVES_PAPER_LABEL, renderRelativesPaperHtml } from './relatives-paper';

const APPLICANT: SecurityRelativesApplicantDto = {
  employeeId: 'e-1',
  code: '9910031',
  fullNameAr: 'محمود محمد محمود أحمد',
  birth: '1990-04-11 — الجيزة',
  job: 'فرد أمن',
  residence: 'المهندسين، الجيزة',
  currentResidence: 'بولاق الدكرور، الجيزة',
  maritalStatus: 'متزوج',
  nationalId: '29004111234567',
  nationalIdUnmasked: true,
};

const EMPTY: SecurityLicenceRelativesForm = {
  father: null,
  mother: null,
  paternalGrandfather: null,
  maternalGrandfather: null,
  wife: null,
  children: [],
  brothers: [],
  sisters: [],
  maternalAunts: [],
  paternalAunts: [],
  paternalUncles: [],
  maternalUncles: [],
};

const page = (form: SecurityLicenceRelativesForm = EMPTY, applicant = APPLICANT): string =>
  renderRelativesPaperHtml(applicant, form);

describe('his layout', () => {
  it('is titled as his file titles it, parentheses and spelling kept', () => {
    expect(RELATIVES_PAPER_LABEL).toBe('نموذج اقارب طالب الترخيص بمزاولة المهنه');
    expect(page()).toContain('(نموذج اقارب طالب الترخيص بمزاولة المهنه)');
  });

  it('runs the thirteen blocks in HIS order — the aunts between the sisters and the uncles', () => {
    const html = page();
    const order = [
      'اسم الوالد رباعيآ',
      'اسم الوالدة رباعيآ',
      'اسم جد الطالب رباعيآ',
      'اسم الجد للوالدة رباعيآ',
      'اسم الزوجة رباعيآ',
      'اسماء الابناء رباعيآ',
      'اسماء الاخوة الذكور',
      'اسماء الاخوات الاناث',
      'اسماء الخالات',
      'اسماء العمات رباعيا',
      'اسماء الاعمام رباعيا',
      'اسماء الاخوال رباعيا',
    ];
    const positions = order.map((heading) => html.indexOf(heading));
    expect(
      positions.every((at) => at >= 0),
      order.join(' / '),
    ).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('keeps each block’s OWN occupation column — five spellings, not one unified word', () => {
    const html = page();
    // «عملة» for the father and the grandfathers, «عملها» for the mother and the wife, «العمل» for
    // the children, «العمل الحالي» for the brothers and uncles, «العمل الحالي للزوج» for the
    // sisters and aunts. Unifying them would be rewriting his paper.
    for (const header of ['عملة', 'عملها', 'العمل', 'العمل الحالي', 'العمل الحالي للزوج']) {
      expect(html, header).toContain(`>${header}<`);
    }
  });

  it('prints his seven applicant cells, read from HR', () => {
    const html = page();
    for (const value of [
      'محمود محمد محمود أحمد',
      '1990-04-11 — الجيزة',
      'فرد أمن',
      'المهندسين، الجيزة',
      'بولاق الدكرور، الجيزة',
      'متزوج',
      '29004111234567',
    ]) {
      expect(html, value).toContain(value);
    }
    // Both residence cells, because his form has both.
    expect(html).toContain('محل الاقامة الحالي');
  });

  it('prints his declaration, with the applicant’s name in the blank and the signature left empty', () => {
    const html = page();
    expect(html).toContain('(إقـــرار )');
    expect(html).toContain('أقر انا/ محمود محمد محمود أحمد');
    expect(html).toContain('ساقوم بالاخطار عن كل ما يطرأ');
    // His «( المقربما فيه)», typo kept, over an empty line — a signature is a thing a person does.
    expect(html).toContain('( المقربما فيه)');
    expect(html).toContain('class="line"');
  });

  it('prints his closing note, which is the instruction the model follows', () => {
    expect(page()).toContain('يراعي عدم اغفال اي من الاقارب');
    expect(page()).toContain('وكذا كتابة المتوفيين إن وجد');
  });

  it('leaves a dotted line where nothing is on file, as his blank form does', () => {
    const html = page(EMPTY, { ...APPLICANT, maritalStatus: null, currentResidence: null });
    expect(html).toContain('………………');
    // An empty block still prints one row to write on, rather than vanishing.
    expect(html.match(/………………/gu)?.length ?? 0).toBeGreaterThan(10);
  });
});

describe('the rows', () => {
  it('marks a relative recorded as deceased — what «وكذا كتابة المتوفيين» asks the form to say', () => {
    const html = page({
      ...EMPTY,
      father: {
        name: 'محمد محمود أحمد علي',
        birth: '1958',
        job: null,
        residence: null,
        deceased: true,
      },
    });
    expect(html).toContain('محمد محمود أحمد علي');
    expect(html).toContain('(متوفى)');
  });

  it('prints a brother’s national ID in its own column', () => {
    const html = page({
      ...EMPTY,
      brothers: [
        {
          name: 'أحمد محمد محمود أحمد',
          nationalId: '29001011234567',
          job: 'محاسب',
          residence: 'الدقي',
          deceased: false,
        },
      ],
    });
    expect(html).toContain('29001011234567');
    expect(html).toContain('>الرقم القومي<');
  });

  it('prints a sister AND her husband, with a national-ID line under each name', () => {
    const html = page({
      ...EMPTY,
      sisters: [
        {
          name: 'فاطمة محمد محمود أحمد',
          nationalId: '29502021234567',
          husbandName: 'خالد سعيد إبراهيم حسن',
          husbandNationalId: '29203031234567',
          husbandJob: 'مهندس',
          residence: 'إمبابة',
          deceased: false,
        },
      ],
    });
    expect(html).toContain('فاطمة محمد محمود أحمد');
    expect(html).toContain('خالد سعيد إبراهيم حسن');
    expect(html).toContain('29502021234567');
    expect(html).toContain('29203031234567');
    // His own layout: «الرقم القومي /» beneath each of the two name columns, not as columns. Two
    // per ROW, and the three couple blocks each print a row (empty ones included, as his blank
    // paper shows those lines too) — so six on a page with one sister and no aunts.
    expect(html.match(/الرقم القومي \//gu)?.length).toBe(6);
    const sisters = html.slice(html.indexOf('اسماء الاخوات الاناث'), html.indexOf('اسماء الخالات'));
    expect(sisters.match(/الرقم القومي \//gu)?.length).toBe(2);
  });

  it('prints every row of a block, not the three his blank paper happens to show', () => {
    const many = Array.from({ length: 6 }, (_, index) => ({
      name: `أخ رقم ${String(index + 1)}`,
      nationalId: null,
      job: null,
      residence: null,
      deceased: false,
    }));
    const html = page({ ...EMPTY, brothers: many });
    for (const row of many) expect(html, row.name).toContain(row.name);
  });

  it('escapes what a clerk typed — every value on this page came from a text box', () => {
    const html = page({
      ...EMPTY,
      father: {
        name: '<script>alert(1)</script>',
        birth: null,
        job: null,
        residence: null,
        deceased: false,
      },
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

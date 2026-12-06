// The four letters as they print (SEC-2a).
//
// Rendering is pure, so it is tested as a function rather than through the endpoint: what the
// station receives is decided here, and the things most likely to go wrong are the ones a reader
// of the HTML would not notice — a blank where a dotted line belongs, a plural where the owner
// wrote a singular, and a name that should not be in the repository at all.
import { describe, expect, it } from 'vitest';
import { SECURITY_LICENCE_LETTER_KINDS, type SecurityLicenceLetterRowDto } from '@ecms/contracts';
import { LICENCE_LETTER_PAPERS, letterDate, renderLicenceLetterHtml } from './letter-papers';

const NOW = new Date('2026-12-01T09:00:00.000Z');

const row = (over: Partial<SecurityLicenceLetterRowDto> = {}): SecurityLicenceLetterRowDto => ({
  seq: 1,
  employeeId: '65b000000000000000000001',
  code: '9910031',
  fullNameAr: 'محمود محمد محمود',
  nationalId: '29003141234567',
  address: '12 شارع أحمد عرابي، العجوزة',
  jobTitleAr: 'حارس أمن',
  ...over,
});

const html = (kind: (typeof SECURITY_LICENCE_LETTER_KINDS)[number], rows = [row()]): string =>
  renderLicenceLetterHtml(kind, rows, NOW);

describe('every one of the four', () => {
  it('renders a whole right-to-left page with its own title', () => {
    for (const kind of SECURITY_LICENCE_LETTER_KINDS) {
      const page = html(kind);
      expect(page, kind).toContain('<!doctype html>');
      expect(page, kind).toContain('dir="rtl"');
      expect(page, kind).toContain(LICENCE_LETTER_PAPERS[kind].fileLabel);
    }
  });

  it('prints the four facts of every row it names', () => {
    for (const kind of SECURITY_LICENCE_LETTER_KINDS) {
      const page = html(kind);
      expect(page, kind).toContain('محمود محمد محمود');
      expect(page, kind).toContain('29003141234567');
      expect(page, kind).toContain('12 شارع أحمد عرابي، العجوزة');
      expect(page, kind).toContain('حارس أمن');
    }
  });

  it('carries NO person’s name in a signature block — a rank, a role, and a line to sign', () => {
    // The decision this test exists for (see the file header of `letter-papers.ts`): his typed
    // signatories are six real people, and a repository is not where their names belong. The ranks
    // and the roles are the letter's structure and are reproduced; the names are a line.
    const signed = html('companyRequestSigned');
    expect(signed).toContain('المديـــر التنفيذى');
    expect(signed).toContain('لــــواء أ ح د /');
    expect(signed).toContain('class="line"');
    const referral = html('stationReferral');
    expect(referral).toContain('كاتب الرخص');
    expect(referral).toContain('مأمور قسم شرطه العجوزة');
    // The six names from his Word files, none of which is anywhere in the rendered page.
    for (const page of [signed, referral, html('criminalRecordCheck')]) {
      for (const name of ['ياسـر', 'جـــمــــال', 'صــــدام', 'حســــــــام', 'زكــريــا']) {
        expect(page.includes(name), name).toBe(false);
      }
    }
  });

  it('escapes what comes out of the database — a name is not markup', () => {
    const page = html('companyRequest', [row({ fullNameAr: 'محمود <script>x</script>' })]);
    expect(page).not.toContain('<script>x</script>');
    expect(page).toContain('&lt;script&gt;');
  });
});

describe('a fact HR has nothing on file for', () => {
  it('prints a dotted line, as his blank papers do — never an empty cell', () => {
    const page = html('companyRequest', [
      row({ nationalId: null, address: null, jobTitleAr: null }),
    ]);
    // Three gaps, three dotted lines, and the name still printed.
    expect(page.match(/class="blank"/gu)).toHaveLength(3);
    expect(page).toContain('محمود محمد محمود');
  });

  it('treats a blank string as nothing on file — a space is not an address', () => {
    expect(html('companyRequest', [row({ address: '   ' })])).toContain('class="blank"');
  });
});

describe('document 1 is document 2 with more rows', () => {
  it('numbers «م» down the rows in the order they were given', () => {
    const page = html('companyRequest', [
      row({ seq: 1, fullNameAr: 'الأول' }),
      row({ seq: 2, fullNameAr: 'الثاني' }),
      row({ seq: 3, fullNameAr: 'الثالث' }),
    ]);
    const order = [...page.matchAll(/class="name">([^<]+)</gu)].map((m) => m[1]);
    expect(order).toEqual(['الأول', 'الثاني', 'الثالث']);
  });

  it('says «وبيــانهم» on the batch sheet and «وبيانـــه» on the one-man letter', () => {
    // His own words, and the only thing that differs between the two beyond the signatures.
    expect(html('companyRequest')).toContain('وبيــانهم');
    expect(html('companyRequestSigned')).toContain('وبيانـــه');
    expect(html('companyRequest')).not.toContain('class="signatures two"');
    expect(html('companyRequestSigned')).toContain('class="signatures two"');
  });

  it('repeats the column names on a second page — the tenth guard still has a header', () => {
    expect(html('companyRequest')).toContain('display: table-header-group');
  });
});

describe('the column the job prints under', () => {
  it('is «الوظيفــه» on the company’s letters and «المهنة» on the station’s', () => {
    for (const kind of ['companyRequest', 'companyRequestSigned'] as const) {
      expect(html(kind), kind).toContain('الوظيفــه');
    }
    for (const kind of ['stationReferral', 'criminalRecordCheck'] as const) {
      expect(html(kind), kind).toContain('المهنة');
    }
  });
});

describe('the dates', () => {
  it('writes today onto the COMPANY letters, in his own «dd / mm / yyyy»', () => {
    expect(letterDate(NOW)).toBe('01 / 12 / 2026');
    expect(html('companyRequest')).toContain('التاريخ : 01 / 12 / 2026');
    expect(html('companyRequestSigned')).toContain('التاريخ : 01 / 12 / 2026');
  });

  it('leaves the STATION’s «بتاريخ» blank — that date is not ours to write', () => {
    const referral = html('stationReferral');
    expect(referral).toContain('بتاريخ');
    expect(referral).not.toContain('01 / 12 / 2026');
  });
});

describe('whose letter each one is', () => {
  it('addresses the station chief from the company, and the sectors from the station', () => {
    expect(html('companyRequest')).toContain('مأمــور قسم شرطـة العجـوزة');
    expect(html('stationReferral')).toContain('مدير الادارة العامة لقطاع الامن الوطني بالجيزة');
    expect(html('criminalRecordCheck')).toContain('التسجيل الجنائي');
  });

  it('keeps his letterhead on each — including the typo on document 4', () => {
    // «مدرية» is his, on the criminal-record letter only. Correcting it would be us editing a
    // police station's letterhead; it is listed in VERBATIM_PAPERS for exactly this.
    expect(html('stationReferral')).toContain('مديرية أمن');
    expect(html('criminalRecordCheck')).toContain('مدرية أمن');
  });

  it('prints the company letterhead and its logo on the company’s two', () => {
    for (const kind of ['companyRequest', 'companyRequestSigned'] as const) {
      expect(html(kind), kind).toContain('شركة إيجى كاش للحلول النقدية');
      expect(html(kind), kind).toContain('<img class="logo" src="data:image');
    }
  });
});

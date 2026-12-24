// The printed brief. The promises: it is one self-contained document with no script; what people
// typed is text in it and never markup; a figure the reader may not see is not on the paper at all.
import { describe, expect, it } from 'vitest';
import { type ExecutiveDecisionDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { briefDocument, briefLead } from './brief-document';
import { companyOf, figureOfBranches } from './figure-fixture';

const calm = companyOf([
  figureOfBranches('attendance', [
    { branchId: 'cairo', value: 95, of: 100 },
    { branchId: 'tanta', value: 38, of: 40 },
  ]),
]);
const troubled = companyOf([
  figureOfBranches('attendance', [
    { branchId: 'cairo', value: 50, of: 100 },
    { branchId: 'tanta', value: 30, of: 40 },
  ]),
  figureOfBranches('shipmentsDelivered', [
    { branchId: 'cairo', value: 10, of: 40 },
    { branchId: 'tanta', value: 20, of: 20 },
    { branchId: null, value: 0, of: 2 },
  ]),
]);
const orderFrom = (supplier: string): ExecutiveDecisionDto => ({
  requestType: 'administration.purchaseOrder',
  id: 'o1',
  number: 'PO-9',
  requesterName: 'سامي',
  departmentName: null,
  branchId: 'cairo',
  detail: {
    kind: 'purchaseOrder',
    lineCount: 2,
    supplierName: { ar: supplier, en: supplier },
    finalTotal: 5700,
    currency: 'EGP',
  },
  waitingSince: '2026-12-20T09:00:00.000Z',
  path: '/administration/purchase-orders/o1',
  mayDecide: true,
  version: 3,
  notes: [],
});
const brief = (dto = calm, isShort = false) =>
  briefDocument({ dto, decisions: { rows: [], total: 0, isShort }, appointments: [], diary: null });

describe('briefLead', () => {
  it('names a branch once, under the worst thing said of it', () => {
    expect(briefLead(troubled)).toBe('يحتاج إلى تدخل: القاهرة. يحتاج إلى متابعة: طنطا.');
  });
  it('says nothing is past its limit only when every figure was read and held to it', () => {
    const soFar = translate('ar', 'executive.brief.wellSoFar');
    expect(briefLead(calm)).toBe(translate('ar', 'executive.brief.allWell'));
    expect(briefLead({ ...calm, runningHour: 9 })).toBe(soFar);
    const unread = figureOfBranches('shipmentsDelivered', null, { state: 'unavailable' });
    expect(briefLead(companyOf([...calm.figures, unread]))).toBe(soFar);
  });
});

describe('briefDocument', () => {
  it('is a right-to-left Arabic document with no script and nothing fetched', () => {
    const html = brief();
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).not.toMatch(/<script|<link|https?:\/\//);
  });

  it('prints what a person typed as text', () => {
    const html = briefDocument({
      dto: calm,
      decisions: null,
      diary: null,
      appointments: [
        {
          id: 'a1',
          day: '2026-12-23',
          time: '11:30',
          title: '<img src=x onerror=alert(1)>',
          detail: '<b>x</b>',
          done: false,
          version: 0,
        },
      ],
    });
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });

  it('leaves out a figure hidden from the reader', () => {
    const gold = figureOfBranches('goldHeld', null, { state: 'hidden' });
    expect(brief(companyOf([gold]))).not.toContain(translate('ar', 'executive.figure.goldHeld'));
  });

  it('keeps the shipments of no branch, so the column adds up to the company’s line', () => {
    expect(brief(troubled)).toContain(`<td>${translate('ar', 'executive.matrix.unplaced')}</td>`);
    expect(brief(calm)).not.toContain(translate('ar', 'executive.matrix.unplaced'));
  });

  it('says a figure or a list could not be read, and never prints it as «nothing»', () => {
    const unread = figureOfBranches('shipmentsDelivered', null, { state: 'unavailable' });
    expect(brief(companyOf([unread]))).toContain(translate('ar', 'executive.figure.unavailable'));
    expect(brief(calm, true)).toContain(translate('ar', 'executive.decisions.unavailable'));
    expect(brief(calm, true)).not.toContain(translate('ar', 'executive.decisions.none'));
    expect(brief({ ...calm, runningHour: 9 })).toContain(translate('ar', 'executive.asOf.running'));
  });

  it('names an unread figure under the lead even when something else is past its limit', () => {
    const unread = figureOfBranches('incidentsOpen', null, { state: 'unavailable' });
    const names = translate('ar', 'executive.figure.incidentsOpen');
    expect(brief(companyOf([...troubled.figures, unread]))).toContain(
      translate('ar', 'executive.alerts.unread', { names }),
    );
    expect(brief(troubled)).not.toContain(names);
  });

  it('cuts a long appointment, which is on the screen in full', () => {
    const long = {
      id: 'a',
      day: '2026-12-23',
      time: '11:30',
      title: 'x'.repeat(200),
      detail: 'y'.repeat(500),
      done: false,
      version: 0,
    };
    const html = briefDocument({ dto: calm, decisions: null, diary: null, appointments: [long] });
    expect(html).toContain(`${'x'.repeat(59)}…`);
    expect(html).not.toContain('x'.repeat(60));
    expect(html).not.toContain('y'.repeat(40));
  });

  it('cuts the long name of an order’s supplier, which would take its row a second line', () => {
    const named = (name: string): string =>
      briefDocument({
        dto: calm,
        decisions: { rows: [orderFrom(name)], total: 1, isShort: false },
        appointments: [],
        diary: null,
      });
    expect(named('س'.repeat(90))).toContain(` · ${'س'.repeat(23)}… · `);
    expect(named('مكتبة النخيل')).toContain(' · مكتبة النخيل · ');
  });

  it('prints the first appointments of a crowded day and how many more there are', () => {
    const appointments = Array.from({ length: 11 }, (_, i) => ({
      id: `a${String(i)}`,
      day: '2026-12-23',
      time: '11:30',
      title: `appointment-${String(i)}`,
      detail: null,
      done: false,
      version: 0,
    }));
    const html = briefDocument({ dto: calm, decisions: null, diary: null, appointments });
    expect(html.match(/appointment-/g)).toHaveLength(6);
    expect(html).toContain(translate('ar', 'executive.brief.more', { count: '5' }));
  });

  it('leaves out the sections the reader may not see', () => {
    const heading = `<h2>${translate('ar', 'executive.brief.decisions')}</h2>`;
    expect(brief()).toContain(heading);
    expect(
      briefDocument({ dto: calm, decisions: null, appointments: null, diary: null }),
    ).not.toContain(heading);
  });
});

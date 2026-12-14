// «طباعة» on a van of «تسليم المحصنات» — the van's load on the company's report form. PROVISIONAL
// («اللى هيطبع هقولك عليه بعدين ايه هو»): what is pinned here is that it says what the screen shows of
// the van and invents nothing, on the app's one report form.
import { describe, expect, it } from 'vitest';
import { formatAmount, formatNumber } from '../../../shared/lib/format';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import { type OperationsSecuredDistributionRowDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { buildFleetReportHtml } from '../../fleet/lib/fleet-report-print';
import { vanLoadSheet, type VanLoadSheetInput } from './van-load-sheet';

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const CURRENCIES = new Map([
  ['egp', { code: 'EGP', name: 'مصري', sortOrder: 0, legacyAliases: [] }],
  ['usd', { code: 'USD', name: 'دولار', sortOrder: 1, legacyAliases: [] }],
  ['sar', { code: 'SAR', name: 'ريال سعودي', sortOrder: 2, legacyAliases: [] }],
]);

const shipment = (
  id: string,
  lines: [string, number][],
  over: Partial<OperationsSecuredDistributionRowDto> = {},
): OperationsSecuredDistributionRowDto =>
  ({
    id,
    mainBankId: 'b-ahly',
    areaName: 'مدينة نصر',
    securedStage: 'inVault',
    origin: { id: 'o', name: 'الدقي', code: 'O', bankId: 'b-ahly', bankName: 'الأهلي' },
    destination: { id: 'd', name: 'عباس العقاد', code: 'D', bankId: 'b-ahly', bankName: 'الأهلي' },
    lines: lines.map(([currencyId, amount]) => ({ currencyId, amount })),
    ...over,
  }) as OperationsSecuredDistributionRowDto;

const VAN: VanLoadSheetInput['van'] = {
  vehicleId: 'v-104',
  vehicleCode: '104',
  captains: [
    { employeeId: 'c2', code: null, fullNameAr: 'زاهر محمد أحمد' },
    { employeeId: 'c3', code: null, fullNameAr: 'كريم سمير علي' },
  ],
  specialist1: [{ employeeId: 's1', code: null, fullNameAr: 'ياسر عبد الحميد' }],
  specialist2: [],
  direction: 'مدينة نصر',
  plannedTime: '09:00',
};

const input = (over: Partial<VanLoadSheetInput> = {}): VanLoadSheetInput => ({
  t: ar,
  day: '2026-11-12',
  van: VAN,
  crewPlanVisible: true,
  rows: [
    shipment('a', [
      ['egp', 5_600_000],
      ['usd', 40_000],
    ]),
    shipment(
      'b',
      [
        ['egp', 9_200_000],
        ['sar', 80_000],
      ],
      { securedStage: 'withCaptain', areaName: null },
    ),
  ],
  bankNameOf: (id) => (id === 'b-ahly' ? 'الأهلي' : ''),
  currencyOf: (id) => CURRENCIES.get(id),
  packagingOf: (id) => (id === 'a' ? { bags: 3, cartons: 0, boxes: 1 } : undefined),
  amount: (value) => value.toLocaleString('en-US'),
  count: (value) => String(value),
  ...over,
});

describe('the van’s load sheet (provisional)', () => {
  const sheet = vanLoadSheet(input());

  it('is titled by the van, under Operations — the vault', () => {
    expect(sheet.title).toBe(ar('operations.handover.sheet.title', { van: 'السيارة 104' }));
    expect(sheet.title).toBe('كشف تحميل السيارة 104');
    // Round 24 — a crew without a van: titled after the crew, never «السيارة null».
    const loose = vanLoadSheet(
      input({ van: { ...VAN, vehicleId: null, vehicleCode: null }, looseNumber: '2' }),
    );
    expect(loose.title).toBe('كشف تحميل الطاقم بدون سيارة (2)');
    expect(loose.title).not.toMatch(/null|undefined|…/);
    expect(sheet.department).toBe(ar('operations.handover.sheet.department'));
    expect(sheet.orientation).toBe('landscape');
    expect(sheet.signatories).toBeUndefined();
  });

  it('says the day, the captains, the specialists the van has, its direction and time', () => {
    expect(sheet.subtitle).toContain('2026-11-12');
    expect(sheet.subtitle).toContain('زاهر محمد أحمد، كريم سمير علي');
    expect(sheet.subtitle).toContain(`${ar('operations.crew.slot.specialist1')}: ياسر عبد الحميد`);
    // No second specialist on this van: no line for one.
    expect(sheet.subtitle).not.toContain(ar('operations.crew.slot.specialist2'));
    expect(sheet.subtitle).toContain(`${ar('operations.crew.direction')}: مدينة نصر`);
    expect(sheet.subtitle).toContain('09:00');
  });

  it('puts the time and the direction right after the day, before the crew — the card’s head line (Round 24c)', () => {
    const at = (part: string): number => sheet.subtitle.indexOf(part);
    const time = at(`${ar('operations.crew.plannedTime')}: 09:00`);
    const direction = at(`${ar('operations.crew.direction')}: مدينة نصر`);
    const captains = at('زاهر محمد أحمد');
    expect(at('2026-11-12')).toBeGreaterThan(-1);
    expect(time).toBeGreaterThan(at('2026-11-12'));
    expect(direction).toBeGreaterThan(time);
    expect(captains).toBeGreaterThan(direction);
    expect(at(ar('operations.crew.slot.specialist1'))).toBeGreaterThan(captains);
  });

  it('leaves the specialists out for a reader the crew plan is hidden from (rather than «—»)', () => {
    const hidden = vanLoadSheet(input({ crewPlanVisible: false }));
    expect(hidden.subtitle).not.toContain(ar('operations.crew.slot.specialist1'));
  });

  it('prints each shipment: bank, branches, area, stage, the money, the packages', () => {
    expect(sheet.header).toEqual([
      ar('operations.board.bank'),
      ar('operations.shipment.origin'),
      ar('operations.shipment.destination'),
      ar('operations.shipment.area'),
      ar('operations.common.status'),
      ar('operations.reportBoard.pound'),
      ar('operations.reportBoard.dollar'),
      ar('operations.board.figures.otherCurrencies'),
      ar('operations.handover.sheet.packages'),
    ]);
    expect(sheet.rows).toEqual([
      [
        'الأهلي',
        'الدقي',
        'عباس العقاد',
        'مدينة نصر',
        ar('operations.board.stage.inVault'),
        '5,600,000',
        '40,000',
        '0',
        '3 / 0 / 1',
      ],
      [
        'الأهلي',
        'الدقي',
        'عباس العقاد',
        '—',
        ar('operations.board.stage.withCaptain'),
        '9,200,000',
        '0',
        '80,000',
        '—',
      ],
    ]);
  });

  it('totals the load under the table — the packages only where the vault counted some', () => {
    expect(sheet.totals).toEqual([
      { label: ar('operations.handover.sheet.count'), value: '2' },
      { label: ar('operations.reportBoard.pound'), value: '14,800,000' },
      { label: ar('operations.reportBoard.dollar'), value: '40,000' },
      { label: ar('operations.board.figures.otherCurrencies'), value: '80,000' },
      { label: ar('operations.distribution.bags'), value: '3' },
      { label: ar('operations.distribution.cartons'), value: '0' },
      { label: ar('operations.distribution.boxes'), value: '1' },
    ]);
    const uncounted = vanLoadSheet(input({ packagingOf: () => undefined }));
    expect(uncounted.totals.map((total) => total.label)).not.toContain(
      ar('operations.distribution.bags'),
    );
  });

  it('an empty van still prints — the page says it carries nothing', () => {
    const empty = vanLoadSheet(input({ rows: [] }));
    expect(empty.rows).toEqual([]);
    expect(buildFleetReportHtml(empty)).toContain(ar('operations.handover.sheet.empty'));
  });

  // Round 33 — «تسليم المحصنات» opens a past day as its record; reprinting it is reading, so it
  // prints — and says it is a record, and what was handed over.
  it('Round 33 — a past day’s sheet says it is a record, for reference only, and what was handed over', () => {
    const handed = 'سُلِّمت محصنتان · سلّمها سامح الخزين · 10:15';
    const recordSheet = vanLoadSheet(
      input({
        rows: [
          shipment('a', [['egp', 5_600_000]], { securedStage: 'dispatched' }),
          shipment('b', [['egp', 9_200_000]], { securedStage: 'completed' }),
        ],
        record: { handedOver: handed },
      }),
    );
    const words = ar('operations.handover.sheet.record', { day: '2026-11-12' });
    expect(words).toBe('سجل يوم 2026-11-12 — للاطلاع فقط، ولا يُسلَّم منه شيء');
    // In the day's place, first — and the day's own line is gone.
    expect(recordSheet.subtitle.startsWith(words)).toBe(true);
    expect(recordSheet.subtitle).not.toContain(
      ar('operations.handover.sheet.day', { day: '2026-11-12' }),
    );
    // What was handed over, after the crew.
    const handedLine = ar('operations.handover.sheet.handedOver', { what: handed });
    expect(recordSheet.subtitle).toContain(handedLine);
    expect(recordSheet.subtitle.indexOf(handedLine)).toBeGreaterThan(
      recordSheet.subtitle.indexOf('زاهر محمد أحمد'),
    );
    // Each محصنة at its stage now — out for delivery, delivered.
    expect(recordSheet.rows.map((cells) => cells[4])).toEqual([
      ar('operations.board.stage.dispatched'),
      ar('operations.board.stage.completed'),
    ]);
    // A van nothing left from says the record, and no handover line.
    const none = vanLoadSheet(input({ record: { handedOver: null } }));
    expect(none.subtitle.startsWith(words)).toBe(true);
    expect(none.subtitle).not.toContain(ar('operations.handover.sheet.handedOver', { what: '' }));
    // Today's sheet (and a day to come's) is unchanged: the day, never «سجل».
    expect(
      sheet.subtitle.startsWith(ar('operations.handover.sheet.day', { day: '2026-11-12' })),
    ).toBe(true);
    expect(sheet.subtitle).not.toContain(words);
    expect(translate('en', 'operations.handover.sheet.record', { day: '2026-11-12' })).toContain(
      'for reference only',
    );
    expect(buildFleetReportHtml(recordSheet)).toContain(words);
  });

  it('goes out on the company’s report form — no script of its own', () => {
    const html = buildFleetReportHtml(sheet);
    expect(html).toContain(ar('operations.handover.sheet.title', { van: 'السيارة 104' }));
    expect(html).toContain('عباس العقاد');
    expect(html).not.toContain('<script');
    expect(html).toContain('size: A4 landscape');
  });
});

// A paper is a file the browser makes: Latin for everyone, whoever prints it (the owner's answer C
// of 8 December 2026) — the counts the screen hands it included.
describe('the load sheet under the Arabic-Indic reader', () => {
  it('is the same paper, in Latin digits', () => {
    const reader = input({
      amount: (value) => formatAmount(value, 'ar'),
      count: (value) => formatNumber(value, 'ar'),
    });
    const latin = buildFleetReportHtml(vanLoadSheet(reader));
    const arab = withReaderDigits('arab', () => buildFleetReportHtml(vanLoadSheet(reader)));
    expect(arab).toBe(latin);
    expect(arab).not.toMatch(/[٠-٩٫٬٪]/u);
  });
});

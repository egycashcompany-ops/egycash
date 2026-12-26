// How the request screens read a request (P2 plan §4.4, §8.6, §9.4, §9.5): every act the record
// draws is one the server listed — in the header, or in the approval panel while it offers the
// decision — and none is added here, nor dropped but a withdrawal beside an enabled cancel and an act
// that has no button; the department filter offers each company department once and sends every copy
// behind it, and a key that resolves to nothing narrows to nobody; an archived rung is named by its
// caption, else by its position; a day prints as itself; and ending a request asks a reason but on a
// draft that never took a number. From P2.W2, the register's figures: a company department's copies counted as one,
// named as the filter names it, and a month in the reader's words.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_PURCHASE_REQUEST_STATUSES,
  type AdministrationPurchaseRequestStatus,
  type OrgUnitOptionDto,
} from '@ecms/contracts';
import { act, pendingTrail, purchaseRequestDetail } from '../purchase-request-fixtures';
import {
  NO_DEPARTMENT_MATCH,
  PURCHASE_REQUEST_STATUS_TONE,
  cancelGoneFor,
  cancelNeedsReason,
  departmentChoices,
  departmentCounts,
  departmentIdsFor,
  formatYearMonth,
  formatYmd,
  remainderGoneFor,
  remainingQty,
  requestActs,
  roundStepCaption,
  summaryColumns,
  unnumberedKey,
} from './purchase-request-view';

const V = 'administrationPurchaseRequest.view';
const C = 'administrationPurchaseRequest.create';
const E = 'administrationPurchaseRequest.edit';
const A = 'administrationPurchaseRequest.approve';
const X = 'administrationPurchaseRequest.cancel';

const keysOf = (acts: { key: string }[]): string[] => acts.map((one) => one.key);

describe('the record’s acts, from the server’s list alone', () => {
  it('draws a draft’s edit, submission and withdrawal in the header, as listed', () => {
    const acts = requestActs(
      purchaseRequestDetail({
        status: 'draft',
        number: null,
        approvalTrail: null,
        availableActions: [act('edit', E), act('submit', C), act('withdraw', V)],
      }),
    );
    expect(keysOf(acts.header)).toEqual(['edit', 'submit', 'withdraw']);
    expect(acts.panel).toEqual([]);
  });

  it('puts the decision and the return in the panel while a trail flag holds', () => {
    const listed = [act('decide', A), act('return', A), act('cancel', X)];
    const decides = requestActs(purchaseRequestDetail({ availableActions: listed }));
    expect(keysOf(decides.panel)).toEqual(['decide', 'return']);
    expect(keysOf(decides.header)).toEqual(['cancel']);
    // An override holder: the panel offers them too.
    const overrides = requestActs(
      purchaseRequestDetail({
        availableActions: listed,
        approvalTrail: pendingTrail({ viewerMayDecide: false, viewerMayOverride: true }),
      }),
    );
    expect(keysOf(overrides.panel)).toEqual(['decide', 'return']);
  });

  it('brings a listed decision up to the header, disabled as listed, when the panel draws no actions', () => {
    const acts = requestActs(
      purchaseRequestDetail({
        availableActions: [act('decide', A, 'notYourStep'), act('return', A, 'notYourStep')],
        approvalTrail: pendingTrail({ viewerMayDecide: false, viewerStep: null }),
      }),
    );
    expect(acts.panel).toEqual([]);
    expect(acts.header.map((one) => [one.key, one.enabled, one.reason])).toEqual([
      ['decide', false, 'notYourStep'],
      ['return', false, 'notYourStep'],
    ]);
  });

  it('keeps a disabled act in the panel with its reason when the pairs bar the reader', () => {
    const acts = requestActs(
      purchaseRequestDetail({
        availableActions: [act('decide', A, 'separationOfDuties')],
      }),
    );
    expect(acts.panel.map((one) => [one.key, one.enabled, one.reason])).toEqual([
      ['decide', false, 'separationOfDuties'],
    ]);
  });

  it('draws a requester’s withdrawal beside a cancel only while the cancel is not enabled', () => {
    const both = (cancelReason: string | null) =>
      keysOf(
        requestActs(
          purchaseRequestDetail({
            availableActions: [act('cancel', X, cancelReason), act('withdraw', V)],
          }),
        ).header,
      );
    // One press, one act: the route cancels as the key's holder (design §22, P2.5 built).
    expect(both(null)).toEqual(['cancel']);
    expect(both('outOfReach')).toEqual(['cancel', 'withdraw']);
  });

  it('draws the acts in the contracts’ order, whatever order the list came in', () => {
    const acts = requestActs(
      purchaseRequestDetail({
        status: 'draft',
        approvalTrail: null,
        availableActions: [act('withdraw', V), act('submit', C), act('edit', E)],
      }),
    );
    expect(keysOf(acts.header)).toEqual(['edit', 'submit', 'withdraw']);
  });

  it('adds nothing the server did not list', () => {
    const acts = requestActs(purchaseRequestDetail({ status: 'approved', availableActions: [] }));
    expect([...acts.header, ...acts.panel]).toEqual([]);
  });

  it('draws no button for an act no dialog here would answer: a key the contracts do not name', () => {
    const acts = requestActs(
      purchaseRequestDetail({
        approvalTrail: pendingTrail({ viewerMayDecide: false, viewerStep: null }),
        availableActions: [act('order', X), act('cancel', X)],
      }),
    );
    expect(keysOf([...acts.header, ...acts.panel])).toEqual(['cancel']);
  });

  it('draws the cancel of what is left to buy on a request partly ordered (P4.W3)', () => {
    const partly = requestActs(
      purchaseRequestDetail({
        status: 'approved',
        availableActions: [act('cancelRemainder', X, 'outOfReach')],
      }),
    );
    expect(partly.header).toEqual([act('cancelRemainder', X, 'outOfReach')]);
    expect(partly.panel).toEqual([]);
  });

  it('says why that cancel is gone: nothing is ordered now, or nothing is left to buy, or it moved', () => {
    const [first] = purchaseRequestDetail().lines;
    if (first === undefined) throw new Error('the fixture has no line');
    const of = (
      status: AdministrationPurchaseRequestStatus,
      ...lines: [qty: number, cancelledQty: number, orderedQty: number][]
    ): string =>
      remainderGoneFor({
        status,
        lines: lines.map(([qty, cancelledQty, orderedQty]) => ({
          ...first,
          qty,
          cancelledQty,
          orderedQty,
        })),
      });
    expect(of('approved', [10, 0, 0], [5, 0, 0])).toBe('nothingOrdered');
    expect(of('approved', [10, 2, 8], [5, 5, 0])).toBe('nothingOpen');
    // One line open is enough to cancel some of, so it was refused for something else.
    expect(of('approved', [10, 0, 10], [5, 0, 0])).toBe('moved');
    for (const status of ['cancelled', 'pendingApproval'] as const) {
      expect(of(status, [10, 0, 0]), status).toBe('moved');
    }
  });

  it('a cancel is gone for what is ordered only while the request is approved, and a withdrawal never is (P4 plan §7.7)', () => {
    const [first, ...rest] = purchaseRequestDetail().lines;
    if (first === undefined) throw new Error('the fixture has no line');
    const approved = (orderedQty: number) =>
      purchaseRequestDetail({ status: 'approved', lines: [...rest, { ...first, orderedQty }] });
    expect(cancelGoneFor(approved(1), 'cancel')).toBe('ordered');
    expect(cancelGoneFor(approved(0), 'cancel')).toBe('moved');
    expect(cancelGoneFor({ ...approved(1), status: 'closed' }, 'cancel')).toBe('moved');
    expect(cancelGoneFor(approved(1), 'withdraw')).toBe('moved');
  });
});

describe('the department filter', () => {
  const unit = (id: string, ar: string, catalogId: string | null): OrgUnitOptionDto =>
    ({ id, code: id, name: { ar, en: ar }, parentId: 'b', catalogId }) as OrgUnitOptionDto;
  const DEPARTMENTS = [
    unit('d-cai', 'الشئون الإدارية', 'cat-adm'),
    unit('d-alx', 'الشئون الإدارية', 'cat-adm'),
    unit('d-it', 'نظم المعلومات', null),
  ];

  it('offers each company department once, every branch copy behind it', () => {
    expect(departmentChoices(DEPARTMENTS).map((choice) => [choice.name.ar, choice.ids])).toEqual([
      ['الشئون الإدارية', ['d-cai', 'd-alx']],
      ['نظم المعلومات', ['d-it']],
    ]);
  });

  it('sends a chosen department’s copies, none when none is chosen, and nobody for a key gone', () => {
    expect(departmentIdsFor(DEPARTMENTS, 'catalog:cat-adm')).toEqual(['d-cai', 'd-alx']);
    expect(departmentIdsFor(DEPARTMENTS, '')).toEqual([]);
    expect(departmentIdsFor(DEPARTMENTS, 'catalog:closed')).toEqual([NO_DEPARTMENT_MATCH]);
    // Options that could not be read answer nobody too, never everybody.
    expect(departmentIdsFor([], 'catalog:cat-adm')).toEqual([NO_DEPARTMENT_MATCH]);
  });
});

describe('what the record prints', () => {
  it('gives every status a tone, a waiting request amber', () => {
    for (const status of ADMINISTRATION_PURCHASE_REQUEST_STATUSES) {
      expect(PURCHASE_REQUEST_STATUS_TONE[status], status).toBeDefined();
    }
    expect(PURCHASE_REQUEST_STATUS_TONE.pendingApproval).toBe('warning');
    expect(PURCHASE_REQUEST_STATUS_TONE.approved).toBe('success');
    expect(PURCHASE_REQUEST_STATUS_TONE.rejected).toBe('danger');
  });

  it('names an archived rung by its caption in the reader’s language, else by its position', () => {
    expect(roundStepCaption({ stepLabel: { ar: 'مدير الإدارة', en: 'Manager' } }, 'ar')).toBe(
      'مدير الإدارة',
    );
    expect(roundStepCaption({ stepLabel: { ar: 'مدير الإدارة', en: '' } }, 'en')).toBeNull();
    expect(roundStepCaption({ stepLabel: null }, 'ar')).toBeNull();
  });

  it('prints a day as itself, never the day before — west of Greenwich too', () => {
    // The suite's own zone is UTC, where reading the day as a UTC instant prints it right as well;
    // New York is where that reading would print the day before.
    const zone = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      expect(new Date('2026-12-01').getDate(), 'the zone took').toBe(30);
      expect(formatYmd('2026-12-01', 'en')).toBe('1 Dec 2026');
      expect(formatYmd('2026-12-10', 'en')).toBe('10 Dec 2026');
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it('calls a request without a number «مسودة» while it is a draft, «بلا رقم» once it ended', () => {
    expect(unnumberedKey('draft')).toBe('administration.purchaseRequests.unnumbered');
    expect(unnumberedKey('cancelled')).toBe('administration.purchaseRequests.noNumber');
  });

  it('reads what is left of a line after its cuts', () => {
    expect(remainingQty({ qty: 10, cancelledQty: 4 })).toBe(6);
  });

  it('asks a reason to end a request, but on a draft that never took a number', () => {
    expect(cancelNeedsReason({ status: 'draft', number: null })).toBe(false);
    expect(cancelNeedsReason({ status: 'draft', number: 'PR-2026-000003' })).toBe(true);
    expect(cancelNeedsReason({ status: 'pendingApproval', number: 'PR-2026-000003' })).toBe(true);
    expect(cancelNeedsReason({ status: 'approved', number: 'PR-2026-000003' })).toBe(true);
  });
});

describe('the register’s figures (P2.W2)', () => {
  const unit = (id: string, ar: string, catalogId: string | null): OrgUnitOptionDto =>
    ({ id, code: id, name: { ar, en: ar }, parentId: 'b', catalogId }) as OrgUnitOptionDto;
  const UNITS = [
    unit('d1', 'الشئون الإدارية', 'cat-adm'),
    unit('d2', 'الإدارية — فرع الإسكندرية', 'cat-adm'),
    unit('d3', 'نظم المعلومات', null),
  ];

  it('counts a company department’s copies as one line, named as the filter names it, most first', () => {
    const rows = departmentCounts(
      [
        { departmentId: 'd3', name: { ar: 'نظم المعلومات', en: 'IT' }, count: 6 },
        { departmentId: 'd1', name: { ar: 'اسم قديم', en: 'Old' }, count: 2 },
        { departmentId: 'd2', name: null, count: 5 },
      ],
      UNITS,
    );
    expect(rows.map((row) => [row.key, row.name?.ar ?? null, row.count])).toEqual([
      ['catalog:cat-adm', departmentChoices(UNITS)[0]?.name.ar, 7],
      [departmentChoices(UNITS)[1]?.key, 'نظم المعلومات', 6],
    ]);
  });

  it('keeps a copy the options do not carry on a line of its own, under the summary’s name', () => {
    const rows = departmentCounts(
      [
        { departmentId: 'dx', name: { ar: 'إدارة مغلقة', en: 'Closed' }, count: 1 },
        { departmentId: 'dy', name: null, count: 1 },
      ],
      UNITS,
    );
    expect(rows.map((row) => [row.key, row.name?.ar ?? null])).toEqual([
      ['unit:dx', 'إدارة مغلقة'],
      ['unit:dy', null],
    ]);
  });

  it('says a month in the reader’s words, whatever the reader’s own zone', () => {
    // The suite runs in UTC, where a month read in the reader's zone would say the same: so the
    // case is also run west of Greenwich, where the first of a month at UTC midnight is still the
    // previous month locally. Node reads a changed TZ afresh for Intl.
    const zone = process.env.TZ;
    try {
      for (const westOfGreenwich of [undefined, 'America/New_York']) {
        if (westOfGreenwich !== undefined) process.env.TZ = westOfGreenwich;
        expect(formatYearMonth('2026-11', 'ar'), westOfGreenwich).toBe('نوفمبر 2026');
        expect(formatYearMonth('2026-01', 'en'), westOfGreenwich).toBe('January 2026');
      }
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
    expect(formatYearMonth('bogus', 'en')).toBe('bogus');
  });

  it('lays the band out three to six a row, so a fifth cell never stands alone', () => {
    // Six — the total and P2's five statuses — are one row on a computer, never four and two.
    expect([1, 2, 3, 4, 5, 6, 7].map(summaryColumns)).toEqual([3, 3, 3, 4, 5, 6, 4]);
  });
});

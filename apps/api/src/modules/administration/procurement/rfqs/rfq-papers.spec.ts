// An RFQ's papers (P3 plan §8.2), pure: which one prints at each status, and what the request says —
// its one supplier, its lines and quantities, two signature blocks, and no price anywhere.
import { ADMINISTRATION_RFQ_STATUSES, type AdministrationSignatoryDto } from '@ecms/contracts';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { papersOf, requestPaper } from './rfq-papers';
import type { AdministrationRfqDoc, AdministrationRfqSupplierSub } from './rfq.model';

const SUPPLIER = '64a000000000000000000071';
const supplier: AdministrationRfqSupplierSub = {
  supplierId: new Types.ObjectId(SUPPLIER),
  code: 'SUP-00001',
  name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' },
};
const other: AdministrationRfqSupplierSub = {
  supplierId: new Types.ObjectId('64a000000000000000000072'),
  code: 'SUP-00002',
  name: { ar: 'مكتبة الواحة', en: 'Oasis Stationers' },
};
const SIGNATORIES: AdministrationSignatoryDto[] = [
  { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: null },
  { role: 'procurementManager', title: 'مدير المشتريات', name: 'مدير تجريبي' },
  { role: 'affairsManager', title: 'مدير الشئون الإدارية', name: null },
];

const issued = {
  _id: new Types.ObjectId(),
  number: 'RFQ-2026-000001',
  status: 'issued',
  businessDate: new Date('2026-12-22T00:00:00.000Z'),
  branchId: new Types.ObjectId(),
  branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
  subject: 'ورق تصوير',
  notes: 'التسليم بالمقر',
  responseDueAt: new Date('2026-12-30T12:00:00.000Z'),
  cancelledAt: null,
  cancelReason: null,
  invitedSuppliers: [supplier, other],
  lines: [
    {
      _id: new Types.ObjectId(),
      itemId: new Types.ObjectId(),
      itemCode: 'ITM-00001',
      itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
      unitId: new Types.ObjectId(),
      unitName: { ar: 'رزمة', en: 'Ream' },
      stockTracked: true,
      qty: 5,
      notes: 'مقاس A4',
      sources: [
        {
          purchaseRequestId: new Types.ObjectId(),
          purchaseRequestNumber: 'PR-2026-000004',
          prLineId: new Types.ObjectId(),
          qty: 5,
        },
      ],
    },
  ],
} as unknown as AdministrationRfqDoc;

describe('which papers print now', () => {
  it('the request, from the draft on and after a cancel; the award sheet not before the award ships', () => {
    for (const status of ADMINISTRATION_RFQ_STATUSES) {
      const number = status === 'draft' ? null : 'RFQ-2026-000001';
      expect(papersOf({ status, number }), status).toEqual(['request']);
    }
  });

  it('nothing of an RFQ cancelled as a draft: no supplier ever held it', () => {
    expect(papersOf({ status: 'cancelled', number: null })).toEqual([]);
  });
});

describe('the request one supplier is handed', () => {
  it('says what it asks for, to that supplier, over the officer’s and the manager’s blocks', () => {
    expect(requestPaper(issued, supplier, SIGNATORIES)).toEqual({
      kind: 'request',
      number: 'RFQ-2026-000001',
      businessDate: '2026-12-22',
      status: 'issued',
      branch: { code: '80', name: { ar: 'فرع أ', en: 'Branch A' } },
      subject: 'ورق تصوير',
      responseDueAt: '2026-12-30T12:00:00.000Z',
      cancelledAt: null,
      signatories: SIGNATORIES.slice(0, 2),
      supplier: {
        supplierId: SUPPLIER,
        code: 'SUP-00001',
        name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' },
      },
      notes: 'التسليم بالمقر',
      lines: [
        {
          itemCode: 'ITM-00001',
          itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
          unitName: { ar: 'رزمة', en: 'Ream' },
          qty: 5,
          notes: 'مقاس A4',
        },
      ],
    });
  });

  it('names no other supplier and no request it buys for', () => {
    const said = JSON.stringify(requestPaper(issued, supplier, SIGNATORIES));
    expect(said).not.toContain('SUP-00002');
    expect(said).not.toContain('PR-2026-000004');
  });

  it('a draft’s has no number and no date', () => {
    const draft = { ...issued, status: 'draft', number: null, businessDate: null } as const;
    expect(requestPaper(draft, supplier, SIGNATORIES)).toMatchObject({
      number: null,
      businessDate: null,
      status: 'draft',
    });
  });

  it('a cancelled one gives the day it ended and not why', () => {
    const cancelled = {
      ...issued,
      status: 'cancelled',
      cancelledAt: new Date('2026-12-24T09:00:00.000Z'),
      cancelReason: 'ألغي الاحتياج',
    } as const;
    const paper = requestPaper(cancelled, supplier, SIGNATORIES);
    expect(paper).toMatchObject({ status: 'cancelled', cancelledAt: '2026-12-24T09:00:00.000Z' });
    expect(JSON.stringify(paper)).not.toContain('ألغي الاحتياج');
  });
});

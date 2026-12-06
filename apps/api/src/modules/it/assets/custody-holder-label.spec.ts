// IT-6 — the holder reads as a person, and says so honestly when it cannot.
//
// Two properties, and the second is the one worth a test. A name that resolves is easy; what has
// to hold is the FALLBACK, because the alternative a screen reaches for under pressure is a
// fabricated label. `assignedToEmployeeName` is null when the directory cannot answer, and the
// custody screen then renders the id it always rendered — a reference somebody can copy into a
// search box beats a guess about whose asset this is.
//
// The seam is asserted here too: IT resolves employees through `platform/directory`, never by
// importing HR. `it-module.spec.ts` holds that line for the module as a whole; this file holds the
// behaviour that line exists to make possible.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { toItAssetAssignmentDto, type ItAssetLabels, type ItHolderLabels } from '../it.mappers';
import { type ItAssetAssignmentDoc } from './assignment.model';

const EMPLOYEE = new Types.ObjectId();
const ASSET = new Types.ObjectId();

const assignment = (): ItAssetAssignmentDoc =>
  ({
    _id: new Types.ObjectId(),
    assetId: ASSET,
    assignedToEmployeeId: EMPLOYEE,
    assignedByUserId: null,
    assignedAt: new Date('2026-03-01T08:00:00.000Z'),
    conditionOnIssue: null,
    expectedReturnAt: null,
    returnedAt: null,
    returnedToUserId: null,
    conditionOnReturn: null,
    notes: null,
    branchId: new Types.ObjectId(),
    __v: 0,
    createdAt: new Date('2026-03-01T08:00:00.000Z'),
    updatedAt: new Date('2026-03-01T08:00:00.000Z'),
  }) as unknown as ItAssetAssignmentDoc;

describe('the custody holder label', () => {
  it('carries the name and code the directory answered with', () => {
    const labels: ItHolderLabels = new Map([
      [String(EMPLOYEE), { code: 'EMP-0042', fullNameAr: 'محمد عبد الله' }],
    ]);
    const dto = toItAssetAssignmentDto(assignment(), labels);
    expect(dto.assignedToEmployeeName).toBe('محمد عبد الله');
    expect(dto.assignedToEmployeeCode).toBe('EMP-0042');
    // The id stays on the row regardless: it is what the filter and every deep link use.
    expect(dto.assignedToEmployeeId).toBe(String(EMPLOYEE));
  });

  /** The case the screen's fallback exists for — and the reason both fields are nullable. */
  it('answers null rather than a guess when the employee cannot be read', () => {
    const dto = toItAssetAssignmentDto(assignment(), new Map());
    expect(dto.assignedToEmployeeName).toBeNull();
    expect(dto.assignedToEmployeeCode).toBeNull();
    expect(dto.assignedToEmployeeId).toBe(String(EMPLOYEE));
  });

  /** A deployment with no HR source at all: the mapper is called with nothing and must not throw. */
  it('and answers null when no labels were resolved at all', () => {
    const dto = toItAssetAssignmentDto(assignment());
    expect(dto.assignedToEmployeeName).toBeNull();
    expect(dto.assignedToEmployeeCode).toBeNull();
  });

  /**
   * The label is NOT stored. A custody interval records who held the asset; a corrected spelling
   * must correct everywhere rather than leave the old one frozen on an interval — which is why the
   * name arrives at response time and the model carries no name column.
   */
  it('is resolved at response time, never denormalized onto the interval', () => {
    const doc = assignment();
    expect(doc).not.toHaveProperty('assignedToEmployeeName');
    expect(doc).not.toHaveProperty('assignedToEmployeeCode');
  });
});

describe('the custody asset label', () => {
  const labels: ItAssetLabels = new Map([
    [String(ASSET), { assetCode: 'IT-LAP-0007', name: 'Dell Latitude 5440', serialNumber: null }],
  ]);

  /**
   * The register is titled "what is out, and who has it" and, until IT-6, answered only the second
   * half — every column described the interval and none named its subject.
   */
  it('names what was received, with its code', () => {
    const dto = toItAssetAssignmentDto(assignment(), undefined, labels);
    expect(dto.assetName).toBe('Dell Latitude 5440');
    expect(dto.assetCode).toBe('IT-LAP-0007');
    expect(dto.assetId).toBe(String(ASSET));
  });

  /**
   * The labels are read through the CALLER'S scope, so an asset outside it is absent from the map.
   * The row still exists — it is the caller's own branch's custody interval — but the label it
   * cannot see reads as null rather than leaking across the boundary.
   */
  it('answers null for an asset outside the reader’s scope', () => {
    const dto = toItAssetAssignmentDto(assignment(), undefined, new Map());
    expect(dto.assetName).toBeNull();
    expect(dto.assetCode).toBeNull();
    expect(dto.assetSerialNumber).toBeNull();
    expect(dto.assetId).toBe(String(ASSET));
  });

  /**
   * «تزود سيريال الأصول لما أعمل Extract» — the register's files name each asset by its serial too,
   * so the row carries it, read with the code and the name under the same scope.
   */
  it('carries the serial with the code and the name', () => {
    const serialled: ItAssetLabels = new Map([
      [
        String(ASSET),
        {
          assetCode: 'AST-00121',
          name: 'Lenovo ThinkCentre neo 50a 24',
          serialNumber: 'TEST-PF-01',
        },
      ],
    ]);
    const dto = toItAssetAssignmentDto(assignment(), undefined, serialled);
    expect(dto.assetSerialNumber).toBe('TEST-PF-01');
    expect(dto.assetCode).toBe('AST-00121');
    expect(dto.assetName).toBe('Lenovo ThinkCentre neo 50a 24');
  });

  it('answers null for an asset registered without a serial — never an empty string', () => {
    expect(toItAssetAssignmentDto(assignment(), undefined, labels).assetSerialNumber).toBeNull();
    expect(toItAssetAssignmentDto(assignment()).assetSerialNumber).toBeNull();
  });

  it('and the two labels are independent — one resolving does not require the other', () => {
    const holders: ItHolderLabels = new Map([
      [String(EMPLOYEE), { code: 'EMP-0042', fullNameAr: 'محمد عبد الله' }],
    ]);
    const dto = toItAssetAssignmentDto(assignment(), holders, new Map());
    expect(dto.assignedToEmployeeName).toBe('محمد عبد الله');
    expect(dto.assetName).toBeNull();
  });
});

// FR-18 — the register says whether the holder's receipt is signed, and never guesses it.
describe('the custody receipt on a register row', () => {
  const RECEIPT = new Types.ObjectId();

  it('an interval from before receipts has none — both fields null, not «unsigned»', () => {
    const dto = toItAssetAssignmentDto(assignment());
    expect(dto.receiptId).toBeNull();
    expect(dto.receiptSigned).toBeNull();
  });

  it('names its receipt and whether the signed copy is filed', () => {
    const row = { ...assignment(), receiptId: RECEIPT } as ItAssetAssignmentDoc;
    const signed = toItAssetAssignmentDto(
      row,
      undefined,
      undefined,
      new Map([[String(RECEIPT), { signed: true }]]),
    );
    expect(signed.receiptId).toBe(String(RECEIPT));
    expect(signed.receiptSigned).toBe(true);
    // A receipt the page did not resolve is shown as awaiting its signature — the safe reading.
    expect(toItAssetAssignmentDto(row, undefined, undefined, new Map()).receiptSigned).toBe(false);
  });
});

// 2026-11-19 — «في عهدة إدارة … — الموقع …»: a department's interval names the department, the
// place and who signed for it, and nobody as its employee holder.
describe('a department custody row', () => {
  const IT = new Types.ObjectId();
  const SERVER_ROOM = new Types.ObjectId();
  const SIGNER = new Types.ObjectId();
  const held = (): ItAssetAssignmentDoc =>
    ({
      ...assignment(),
      holderKind: 'department',
      assignedToEmployeeId: null,
      departmentId: IT,
      locationId: SERVER_ROOM,
      responsibleEmployeeId: SIGNER,
    }) as ItAssetAssignmentDoc;

  it('names the department, the place and the signer — labelled at response time', () => {
    const dto = toItAssetAssignmentDto(
      held(),
      new Map([[String(SIGNER), { code: 'EMP-0042', fullNameAr: 'وليد صفوت جلال' }]]),
      undefined,
      undefined,
      {
        departments: new Map([[String(IT), { ar: 'تكنولوجيا المعلومات', en: 'IT' }]]),
        locations: new Map([[String(SERVER_ROOM), { ar: 'غرفة السيرفرات', en: 'Server room' }]]),
      },
    );
    expect(dto).toMatchObject({
      holderKind: 'department',
      // Not the signer's personal custody, and never the text "null".
      assignedToEmployeeId: null,
      assignedToEmployeeCode: null,
      assignedToEmployeeName: null,
      departmentId: String(IT),
      departmentName: { ar: 'تكنولوجيا المعلومات', en: 'IT' },
      locationId: String(SERVER_ROOM),
      locationName: { ar: 'غرفة السيرفرات', en: 'Server room' },
      responsibleEmployeeId: String(SIGNER),
      responsibleEmployeeCode: 'EMP-0042',
      responsibleEmployeeName: 'وليد صفوت جلال',
    });
  });

  it('keeps the ids when nothing could be named', () => {
    expect(toItAssetAssignmentDto(held())).toMatchObject({
      departmentId: String(IT),
      departmentName: null,
      locationId: String(SERVER_ROOM),
      locationName: null,
      responsibleEmployeeId: String(SIGNER),
      responsibleEmployeeName: null,
    });
  });

  it('reads an interval from before department custody as an employee’s, its department fields null', () => {
    expect(toItAssetAssignmentDto(assignment())).toMatchObject({
      holderKind: 'employee',
      assignedToEmployeeId: String(EMPLOYEE),
      departmentId: null,
      locationId: null,
      responsibleEmployeeId: null,
    });
  });
});

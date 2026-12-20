// «شاشات الحركة تظهر الداتا على حسب الفرع بتاعه بس» — the WRITE half of the branch matrix
// (fleet-module-design.md, «Every Fleet screen by the reader's branch», A1–A6, A8).
//
// For every non-GET route the rule confines that main did not, over the world in
// helpers/fleet-confinement-world.ts:
//   refused   the branch writer (A) aimed at B's record, and the department-copy writer (B, a
//             delegated grant — production's shape) aimed at A's, answer 404 with the body a
//             missing id answers, byte for byte, and NOTHING is written: every Fleet collection and
//             the files are row-for-row what they were (A3);
//   allowed   the same writes aimed at the writer's own branch succeed (A1, A6 — the copy writes
//             its whole branch).
// Beside them: the writes that were confined before (the registry, «التراخيص», «التمام اليومي»,
// «الطقم الثابت») now asked through `fleetScope`; a car filed into a branch outside the reach is
// 400 OUT_OF_REACH; a write naming a second car / card / driver of another branch is refused; the
// top bar narrows a head-office writer; and every company-wide tool (the census's ORG_ONLY list)
// answers 403 to anyone not organization-wide (A2).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getCache } from '../../src/infrastructure/redis/cache';
import { FleetAccidentModel } from '../../src/modules/fleet/accidents/accident.model';
import { FleetUnavailabilityModel } from '../../src/modules/fleet/availability/unavailability.model';
import { FleetDealershipInvoiceModel } from '../../src/modules/fleet/dealership/dealership.model';
import { FleetDriverExtraModel } from '../../src/modules/fleet/driver-extras/driver-extra.model';
import { FleetDriverProfileModel } from '../../src/modules/fleet/driver-profiles/driver-profile.model';
import {
  FleetFuelCardModel,
  FleetFuelCardMovementModel,
} from '../../src/modules/fleet/fuel-cards/fuel-card.model';
import { FleetMaintenanceVisitModel } from '../../src/modules/fleet/maintenance/maintenance.model';
import { FleetNoticeModel } from '../../src/modules/fleet/notices/notice.model';
import { FleetOdometerLogModel } from '../../src/modules/fleet/odometer/odometer.model';
import { FleetReceiptModel } from '../../src/modules/fleet/receipts/receipt.model';
import { FleetVehicleModel } from '../../src/modules/fleet/vehicles/vehicle.model';
import { FleetViolationModel } from '../../src/modules/fleet/violations/violation.model';
import {
  JPEG,
  NEWLY_CONFINED_ROUTES,
  THUMB,
  buildConfinementWorld,
  closeConfinementWorld,
  data,
  failureOf,
  versionOf,
  type ConfinementWorld,
  type SideFixtures,
} from './helpers/fleet-confinement-world';

let w: ConfinementWorld;
let licenceClassId: string;

beforeAll(async () => {
  w = await buildConfinementWorld();
  // «التراخيص» lists the cars of a «… ت» licence class only: put both sides' cars on the board.
  const klass = await w.asAdmin('post', '/fleet/catalog-items', {
    kind: 'licenseClass',
    name: { ar: 'اختبار ت', en: 'Test T' },
  });
  expect(klass.status, JSON.stringify(klass.body)).toBe(201);
  licenceClassId = data<{ id: string }>(klass).id;
  await FleetVehicleModel.updateMany(
    { _id: { $in: [w.A.vehicleId, w.B.vehicleId].map((id) => new Types.ObjectId(id)) } },
    { $set: { licenseClassId: new Types.ObjectId(licenceClassId) } },
  );
}, 300_000);

afterAll(async () => {
  await closeConfinementWorld();
});

beforeEach(async () => {
  await getCache().delByPrefix('rl:');
});

type Actor = 'org' | 'branch' | 'dept' | 'mixed';
type Method = 'post' | 'patch' | 'put' | 'delete';
type Upload = { field: string; bytes: Buffer }[];

/** One request, as `actor` — optionally narrowed by the top bar, optionally multipart. */
const call = (
  actor: Actor,
  method: Method,
  path: string,
  body?: object,
  options: { active?: string; upload?: Upload } = {},
): Promise<request.Response> => {
  const agent = request(w.app);
  let req = agent[method](`/api/v1${path}`).set('Authorization', `Bearer ${w.tokens[actor]}`);
  if (options.active !== undefined) req = req.set('X-Active-Branch', options.active);
  if (options.upload !== undefined) {
    for (const part of options.upload) {
      req = req.attach(part.field, part.bytes, {
        filename: `${part.field}.jpg`,
        contentType: 'image/jpeg',
      });
    }
    return req.then((res) => res);
  }
  return (body === undefined ? req : req.send(body)).then((res) => res);
};

const PHOTO: Upload = [{ field: 'file', bytes: JPEG }];
const PHOTO_AND_THUMB: Upload = [
  { field: 'file', bytes: JPEG },
  { field: 'thumb', bytes: THUMB },
];
const THUMB_ONLY: Upload = [{ field: 'thumb', bytes: THUMB }];

/** Every Fleet collection and the files, row for row — what a refused write must leave alone. */
const everything = async (): Promise<Record<string, unknown[]>> => {
  const db = mongoose.connection.db;
  if (db === undefined) throw new Error('no database');
  const names = (await db.listCollections().toArray())
    .map((c) => c.name)
    .filter((name) => name.startsWith('fleet_') || name === 'files')
    .sort();
  const rows: Record<string, unknown[]> = {};
  for (const name of names) {
    rows[name] = await db.collection(name).find({}).sort({ _id: 1 }).toArray();
  }
  return rows;
};

const v = (model: { collection: { name: string } }, id: string) => versionOf(model, id);
const fresh = (): string => new Types.ObjectId().toString();
let serial = 0;
const next = (): number => {
  serial += 1;
  return serial;
};
const tomorrow = (): string => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

const ok2xx = (res: request.Response, what: string): void => {
  expect(res.status, `${what}: ${JSON.stringify(res.body).slice(0, 300)}`).toBeGreaterThanOrEqual(
    200,
  );
  expect(res.status, `${what}: ${JSON.stringify(res.body).slice(0, 300)}`).toBeLessThan(300);
};

/** As the administrator, expecting success — for a record a case consumes. */
const made = async (method: Method, path: string, body?: object): Promise<{ id: string }> => {
  const res = await w.asAdmin(method, path, body);
  ok2xx(res, `${method} ${path}`);
  return data<{ id: string }>(res);
};

interface WriteCase {
  route: string;
  /**
   * The record the write is aimed at, per side — made afresh for a write that consumes it (a
   * delete). `MISSING` gets an id nothing has. Absent: the request builds its own target.
   */
  target?: (side: SideFixtures) => Promise<string>;
  /** The write, aimed at `side` (its record `id`). */
  send: (actor: Actor, side: SideFixtures, id: string) => Promise<request.Response>;
}

const sideName = (side: SideFixtures): 'A' | 'B' | 'MISSING' =>
  side === w.A ? 'A' : side === w.B ? 'B' : 'MISSING';
const targetOf = async (c: WriteCase, side: SideFixtures): Promise<string> =>
  c.target === undefined ? '' : sideName(side) === 'MISSING' ? fresh() : c.target(side);

const accidentBody = (vehicleId: string) => ({
  vehicleId,
  occurredAt: '2026-12-14',
  culprit: 'طرف ثالث',
  statement: 'خدش',
  companyCost: 100,
  amountCollected: 0,
  paidAmount: 0,
});

// The non-GET routes the rule newly confines, in an order where no write consumes a record a later
// one needs: creates and edits first, a record's deletion last.
const WRITES: WriteCase[] = [
  // ── «الحوادث» ───────────────────────────────────────────────────────────────────────────────
  {
    route: 'POST /fleet/accidents',
    send: (actor, s) => call(actor, 'post', '/fleet/accidents', accidentBody(s.vehicleId)),
  },
  {
    route: 'PATCH /fleet/accidents/:id',
    target: async (s) => s.accidentId,
    send: async (actor, _s, id) =>
      call(actor, 'patch', `/fleet/accidents/${id}`, {
        statement: 'خدش معدل',
        version: await v(FleetAccidentModel, id),
      }),
  },
  {
    route: 'POST /fleet/accidents/:id/status',
    target: async (s) => s.accidentId,
    send: async (actor, _s, id) =>
      call(actor, 'post', `/fleet/accidents/${id}/status`, {
        status: 'closed',
        version: await v(FleetAccidentModel, id),
      }),
  },
  {
    route: 'DELETE /fleet/accidents/:id/transfers/:transferId',
    send: (actor, s) =>
      call(actor, 'delete', `/fleet/accidents/${s.transferAccidentId}/transfers/${s.transferId}`),
  },
  // ── «الإجازات والغياب» ──────────────────────────────────────────────────────────────────────
  {
    route: 'POST /fleet/availability',
    send: (actor, s) =>
      call(actor, 'post', '/fleet/availability', {
        employeeId: s.employeeId,
        from: '2026-12-15',
        to: '2026-12-15',
        reason: 'مأمورية',
      }),
  },
  {
    route: 'PATCH /fleet/availability/:id',
    target: async (s) => s.availabilityId,
    send: async (actor, _s, id) =>
      call(actor, 'patch', `/fleet/availability/${id}`, {
        reason: 'إجازة',
        version: await v(FleetUnavailabilityModel, id),
      }),
  },
  // ── «التوكيل» ──────────────────────────────────────────────────────────────────────────────
  {
    route: 'PATCH /fleet/dealership/:id',
    target: async (s) => s.dealershipId,
    send: async (actor, _s, id) =>
      call(actor, 'patch', `/fleet/dealership/${id}`, {
        invoiceNumber: `INV-${next()}`,
        version: await v(FleetDealershipInvoiceModel, id),
      }),
  },
  {
    route: 'POST /fleet/dealership/:id/image',
    target: async (s) => s.dealershipId,
    send: (actor, _s, id) =>
      call(actor, 'post', `/fleet/dealership/${id}/image`, undefined, { upload: PHOTO }),
  },
  {
    route: 'DELETE /fleet/dealership/:id/image',
    target: async (s) => s.dealershipId,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/dealership/${id}/image`),
  },
  // ── «الورديات الإضافية» ─────────────────────────────────────────────────────────────────────
  {
    route: 'POST /fleet/driver-extras',
    send: (actor, s) =>
      call(actor, 'post', '/fleet/driver-extras', {
        employeeId: s.employeeId,
        date: '2026-12-16',
        dutyId: w.refs.dutyId,
      }),
  },
  {
    route: 'PATCH /fleet/driver-extras/:id',
    target: async (s) => s.driverExtraId,
    send: async (actor, _s, id) =>
      call(actor, 'patch', `/fleet/driver-extras/${id}`, {
        notes: 'ملاحظة',
        version: await v(FleetDriverExtraModel, id),
      }),
  },
  // ── «السائقون» ─────────────────────────────────────────────────────────────────────────────
  {
    route: 'POST /fleet/drivers',
    send: (actor, s) =>
      call(actor, 'post', '/fleet/drivers', {
        employeeId: s.bareEmployeeId,
        licenseNumber: `CNF-NEW-${next()}`,
      }),
  },
  {
    route: 'PATCH /fleet/drivers/:id',
    target: async (s) => s.driverProfileId,
    send: async (actor, _s, id) =>
      call(actor, 'patch', `/fleet/drivers/${id}`, {
        area: 'منطقة',
        version: await v(FleetDriverProfileModel, id),
      }),
  },
  {
    route: 'POST /fleet/drivers/:id/license-image',
    target: async (s) => s.driverProfileId,
    send: (actor, _s, id) =>
      call(actor, 'post', `/fleet/drivers/${id}/license-image`, undefined, { upload: PHOTO }),
  },
  {
    route: 'DELETE /fleet/drivers/:id/license-image',
    target: async (s) => s.driverProfileId,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/drivers/${id}/license-image`),
  },
  // ── «كروت البنزين» ─────────────────────────────────────────────────────────────────────────
  {
    route: 'POST /fleet/fuel-cards',
    send: (actor, s) =>
      call(actor, 'post', '/fleet/fuel-cards', {
        // One card per car per company: the spare car's is «وطنية», so this one is the other's.
        vehicleId: s.spareVehicleId,
        company: 'chillout',
        name: 'كارت جديد',
        number: `9911 55${next()} 3000`,
        expiresAt: '2027-06-30',
        password: '0000',
      }),
  },
  {
    route: 'PATCH /fleet/fuel-cards/:id',
    target: async (s) => s.fuelCardId,
    send: async (actor, _s, id) =>
      call(actor, 'patch', `/fleet/fuel-cards/${id}`, {
        name: 'كارت معدل',
        version: await v(FleetFuelCardModel, id),
      }),
  },
  {
    route: 'POST /fleet/fuel-cards/:id/approve',
    target: async (s) => s.pendingFuelCardId,
    send: async (actor, _s, id) =>
      call(actor, 'post', `/fleet/fuel-cards/${id}/approve`, {
        version: await v(FleetFuelCardModel, id),
      }),
  },
  {
    route: 'POST /fleet/fuel-cards/transfer',
    send: (actor, s) =>
      call(actor, 'post', '/fleet/fuel-cards/transfer', {
        fromCardId: s.fuelCardId,
        toCardId: s.pendingFuelCardId,
        amount: 10,
      }),
  },
  {
    route: 'POST /fleet/fuel-cards/transfers',
    send: (actor, s) =>
      call(actor, 'post', '/fleet/fuel-cards/transfers', {
        transfers: [
          { fromCardId: s.fuelCardId, targets: [{ toCardId: s.pendingFuelCardId, amount: 10 }] },
        ],
      }),
  },
  {
    route: 'PATCH /fleet/fuel-cards/movements/:id',
    target: async (s) => s.movementId,
    send: (actor, _s, id) =>
      call(actor, 'patch', `/fleet/fuel-cards/movements/${id}`, { amount: 400 }),
  },
  {
    route: 'PATCH /fleet/fuel-cards/:id/request',
    target: async (s) => s.fuelCardId,
    send: async (actor, _s, id) =>
      call(actor, 'patch', `/fleet/fuel-cards/${id}/request`, {
        amount: 100,
        version: await v(FleetFuelCardModel, id),
      }),
  },
  {
    route: 'POST /fleet/fuel-cards/:id/image',
    target: async (s) => s.fuelCardId,
    send: (actor, _s, id) =>
      call(actor, 'post', `/fleet/fuel-cards/${id}/image`, undefined, { upload: PHOTO_AND_THUMB }),
  },
  {
    route: 'POST /fleet/fuel-cards/:id/image/thumb',
    target: async (s) => s.fuelCardId,
    send: (actor, _s, id) =>
      call(actor, 'post', `/fleet/fuel-cards/${id}/image/thumb`, undefined, { upload: THUMB_ONLY }),
  },
  {
    route: 'DELETE /fleet/fuel-cards/:id/image',
    target: async (s) => s.fuelCardId,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/fuel-cards/${id}/image`),
  },
  // ── «الصيانة» ──────────────────────────────────────────────────────────────────────────────
  {
    route: 'POST /fleet/maintenance',
    send: (actor, s) =>
      call(actor, 'post', '/fleet/maintenance', {
        vehicleId: s.spareVehicleId,
        inDate: '2026-12-10',
        workshopId: w.refs.workshopId,
        workTypeId: w.refs.workTypeId,
        driverInEmployeeId: s.employeeId,
      }),
  },
  {
    route: 'PATCH /fleet/maintenance/:id',
    target: async (s) => s.maintenanceId,
    send: async (actor, _s, id) =>
      call(actor, 'patch', `/fleet/maintenance/${id}`, {
        workTypeId: w.refs.workTypeId,
        version: await v(FleetMaintenanceVisitModel, id),
      }),
  },
  {
    route: 'POST /fleet/maintenance/:id/check-out',
    target: async (s) => s.maintenanceId,
    send: async (actor, s, id) =>
      call(actor, 'post', `/fleet/maintenance/${id}/check-out`, {
        outDate: '2026-12-11',
        driverOutEmployeeId: s.employeeId,
        version: await v(FleetMaintenanceVisitModel, id),
      }),
  },
  {
    route: 'POST /fleet/maintenance/:id/reopen',
    target: async (s) => s.maintenanceId,
    send: async (actor, _s, id) =>
      call(actor, 'post', `/fleet/maintenance/${id}/reopen`, {
        version: await v(FleetMaintenanceVisitModel, id),
      }),
  },
  // ── «الإخطارات» ────────────────────────────────────────────────────────────────────────────
  {
    route: 'POST /fleet/notices',
    send: (actor, s) =>
      call(actor, 'post', '/fleet/notices', {
        template: 'deltaInsurance',
        values: { driverName: 'سائق' },
        vehicleId: s.vehicleId,
      }),
  },
  {
    route: 'PATCH /fleet/notices/:id',
    target: async (s) => s.noticeId,
    send: async (actor, _s, id) =>
      call(actor, 'patch', `/fleet/notices/${id}`, {
        noticeNumber: `N-${next()}`,
        version: await v(FleetNoticeModel, id),
      }),
  },
  {
    route: 'POST /fleet/notices/:id/done',
    // A notice is closed only once its cheque scan is on file.
    target: async (s) => {
      const scan = await w
        .asAdmin('post', `/fleet/notices/${s.noticeId}/images/check`)
        .attach('file', JPEG, { filename: 'check.jpg', contentType: 'image/jpeg' });
      ok2xx(scan, 'cheque scan');
      return s.noticeId;
    },
    send: async (actor, _s, id) =>
      call(actor, 'post', `/fleet/notices/${id}/done`, {
        done: true,
        version: await v(FleetNoticeModel, id),
      }),
  },
  {
    route: 'POST /fleet/notices/:id/images/:kind',
    target: async (s) => s.noticeId,
    send: (actor, _s, id) =>
      call(actor, 'post', `/fleet/notices/${id}/images/notice`, undefined, { upload: PHOTO }),
  },
  {
    route: 'DELETE /fleet/notices/:id/images/:kind',
    target: async (s) => s.noticeId,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/notices/${id}/images/notice`),
  },
  // ── «العداد» ───────────────────────────────────────────────────────────────────────────────
  {
    route: 'POST /fleet/odometer',
    send: (actor, s) =>
      call(actor, 'post', '/fleet/odometer', {
        vehicleId: s.vehicleId,
        date: '2026-12-12',
        reading: 1500 + next(),
      }),
  },
  {
    route: 'PATCH /fleet/odometer/:id',
    target: async (s) => s.odometerId,
    send: async (actor, _s, id) =>
      call(actor, 'patch', `/fleet/odometer/${id}`, {
        notes: 'تصحيح',
        version: await v(FleetOdometerLogModel, id),
      }),
  },
  // ── «الإيصالات» ────────────────────────────────────────────────────────────────────────────
  {
    route: 'POST /fleet/receipts',
    send: (actor, s) =>
      call(actor, 'post', '/fleet/receipts', {
        date: '2026-12-13',
        vehicleId: s.vehicleId,
        kind: 'wash',
        amount: 20,
        driverName: 'سائق',
      }),
  },
  {
    route: 'PATCH /fleet/receipts/:id',
    target: async (s) => s.receiptId,
    send: async (actor, _s, id) =>
      call(actor, 'patch', `/fleet/receipts/${id}`, {
        kind: 'wash',
        amount: 60,
        version: await v(FleetReceiptModel, id),
      }),
  },
  {
    route: 'POST /fleet/receipts/:id/image',
    target: async (s) => s.receiptId,
    send: (actor, _s, id) =>
      call(actor, 'post', `/fleet/receipts/${id}/image`, undefined, { upload: PHOTO }),
  },
  {
    route: 'DELETE /fleet/receipts/:id/image',
    target: async (s) => s.receiptId,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/receipts/${id}/image`),
  },
  // ── «المخالفات» ────────────────────────────────────────────────────────────────────────────
  {
    route: 'POST /fleet/violations/vehicle',
    send: (actor, s) =>
      call(actor, 'post', '/fleet/violations/vehicle', {
        vehicleId: s.spareVehicleId,
        year: 2026,
        violationTypeId: w.refs.companyViolationTypeId,
        count: 1,
        unitValue: 100,
      }),
  },
  {
    route: 'POST /fleet/violations/driver',
    send: (actor, s) =>
      call(actor, 'post', '/fleet/violations/driver', {
        vehicleId: s.vehicleId,
        date: '2026-12-05',
        driverEmployeeId: s.employeeId,
        violationTypeId: w.refs.driverViolationTypeId,
        amount: 20,
      }),
  },
  {
    route: 'POST /fleet/violations/driver/batch',
    send: (actor, s) =>
      call(actor, 'post', '/fleet/violations/driver/batch', {
        vehicleId: s.vehicleId,
        rows: [
          {
            date: '2026-12-06',
            driverEmployeeId: s.employeeId,
            violationTypeId: w.refs.driverViolationTypeId,
            amount: 25,
          },
        ],
      }),
  },
  {
    route: 'PATCH /fleet/violations/:id',
    target: async (s) => s.driverViolationId,
    send: async (actor, _s, id) =>
      call(actor, 'patch', `/fleet/violations/${id}`, {
        amount: 35,
        version: await v(FleetViolationModel, id),
      }),
  },
  {
    route: 'PATCH /fleet/violations/move',
    send: (actor, s) =>
      call(actor, 'patch', '/fleet/violations/move', {
        ids: [s.driverViolationId],
        vehicleId: s.spareVehicleId,
        filedYear: 2026,
      }),
  },
  {
    route: 'PATCH /fleet/violations/:id/collected',
    target: async (s) => s.driverViolationId,
    send: async (actor, _s, id) =>
      call(actor, 'patch', `/fleet/violations/${id}/collected`, {
        collected: true,
        version: await v(FleetViolationModel, id),
      }),
  },
  {
    route: 'PATCH /fleet/violations/collected',
    send: (actor, s) =>
      call(actor, 'patch', '/fleet/violations/collected', {
        vehicleId: s.vehicleId,
        year: 2026,
        collected: true,
      }),
  },
  {
    route: 'PUT /fleet/violations/grievance',
    send: (actor, s) =>
      call(actor, 'put', '/fleet/violations/grievance', {
        vehicleId: s.vehicleId,
        year: 2026,
        totalBeforeGrievance: 500,
      }),
  },
  // ── Deletions last: each consumes a record made for it ──────────────────────────────────────
  {
    route: 'DELETE /fleet/accidents/:id',
    target: async (s) => (await made('post', '/fleet/accidents', accidentBody(s.vehicleId))).id,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/accidents/${id}`),
  },
  {
    route: 'DELETE /fleet/availability/:id',
    target: async (s) =>
      (
        await made('post', '/fleet/availability', {
          employeeId: s.employeeId,
          from: '2026-12-20',
          to: '2026-12-20',
          reason: 'مأمورية',
        })
      ).id,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/availability/${id}`),
  },
  {
    route: 'DELETE /fleet/dealership/:id',
    // A bill of its own (reopening a visit, above, takes the visit's bill back off the list).
    target: async (s) => {
      const [invoice] = await FleetDealershipInvoiceModel.create([
        {
          visitId: new Types.ObjectId(s.maintenanceId),
          vehicleId: new Types.ObjectId(s.vehicleId),
          outDate: new Date('2026-12-07T00:00:00.000Z'),
          workKind: 'repair',
          workTypeLabel: 'إصلاح',
          privateCar: false,
        },
      ]);
      return String(invoice?._id);
    },
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/dealership/${id}`),
  },
  {
    route: 'DELETE /fleet/driver-extras/:id',
    target: async (s) =>
      (
        await made('post', '/fleet/driver-extras', {
          employeeId: s.employeeId,
          date: '2026-12-21',
          dutyId: w.refs.dutyId,
        })
      ).id,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/driver-extras/${id}`),
  },
  {
    route: 'DELETE /fleet/fuel-cards/movements/:id',
    target: async (s) => {
      // A fresh charge of its own: removing it leaves the card where it was before it.
      const card = s.pendingFuelCardId;
      const asked = await w.asAdmin('patch', `/fleet/fuel-cards/${card}/request`, {
        amount: 50,
        version: await v(FleetFuelCardModel, card),
      });
      ok2xx(asked, 'request');
      const approved = await w.asAdmin('post', `/fleet/fuel-cards/${card}/approve`, {
        version: await v(FleetFuelCardModel, card),
      });
      ok2xx(approved, 'approve');
      const line = await FleetFuelCardMovementModel.findOne({ cardId: new Types.ObjectId(card) })
        .sort({ _id: -1 })
        .lean()
        .exec();
      return String(line?._id);
    },
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/fuel-cards/movements/${id}`),
  },
  {
    route: 'DELETE /fleet/fuel-cards/:id',
    target: async (s) =>
      (
        await made('post', '/fleet/fuel-cards', {
          vehicleId: s.vehicleId,
          company: 'chillout',
          name: 'كارت للحذف',
          number: `9922 66${next()} 4000`,
          expiresAt: '2027-06-30',
          password: '0000',
        })
      ).id,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/fuel-cards/${id}`),
  },
  {
    route: 'DELETE /fleet/maintenance/:id',
    target: async (s) => s.maintenanceId,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/maintenance/${id}`),
  },
  {
    route: 'DELETE /fleet/notices/:id',
    target: async (s) => s.noticeId,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/notices/${id}`),
  },
  {
    route: 'DELETE /fleet/odometer/:id',
    target: async (s) =>
      (
        await made('post', '/fleet/odometer', {
          vehicleId: s.spareVehicleId,
          date: '2026-12-02',
          reading: 400 + next(),
        })
      ).id,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/odometer/${id}`),
  },
  {
    route: 'DELETE /fleet/receipts/:id',
    target: async (s) => s.receiptId,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/receipts/${id}`),
  },
  {
    route: 'DELETE /fleet/violations/:id',
    target: async (s) => s.vehicleViolationId,
    send: (actor, _s, id) => call(actor, 'delete', `/fleet/violations/${id}`),
  },
];

/** A refusal: 404, the body a missing record answers, and not one row written anywhere. */
const expectRefused = async (
  what: string,
  refused: () => Promise<request.Response>,
  missing: () => Promise<request.Response>,
): Promise<void> => {
  const before = await everything();
  const res = await refused();
  expect(res.status, `${what}: ${JSON.stringify(res.body).slice(0, 300)}`).toBe(404);
  expect(await everything(), `${what} wrote nothing`).toEqual(before);
  const absent = await missing();
  expect(absent.status, `${what} — the missing id`).toBe(404);
  expect(failureOf(res), `${what} reads like a missing id`).toEqual(failureOf(absent));
};

describe('the write matrix covers every newly confined write', () => {
  it('lists each non-GET route of the plan exactly once', () => {
    const covered = WRITES.map((c) => c.route);
    expect(new Set(covered).size, 'a route listed twice').toBe(covered.length);
    expect([...covered].sort()).toEqual(
      NEWLY_CONFINED_ROUTES.filter((r) => !r.startsWith('GET ')).sort(),
    );
    expect(covered).toHaveLength(59);
  });
});

// ── The writes that name a SECOND record of another branch ─────────────────────────────────────
// Run before the matrix, while every fixture is as the world made it.

describe('a write naming another branch’s car, card or driver is refused like a missing one', () => {
  it('a receipt taken off another branch’s fuel card', async () => {
    const receipt = (cardId: string) => () =>
      call('branch', 'post', '/fleet/receipts', {
        date: '2026-12-13',
        vehicleId: w.A.vehicleId,
        kind: 'fuel',
        fuelType: 'petrol92',
        cardId,
        amount: 10,
        driverName: 'سائق',
      });
    await expectRefused('receipt on B’s card', receipt(w.B.fuelCardId), receipt(fresh()));
    // …and an existing receipt moved onto it.
    const moved = (cardId: string) => async () =>
      call('branch', 'patch', `/fleet/receipts/${w.A.receiptId}`, {
        kind: 'fuel',
        fuelType: 'petrol92',
        cardId,
        version: await v(FleetReceiptModel, w.A.receiptId),
      });
    await expectRefused('receipt moved to B’s card', moved(w.B.fuelCardId), moved(fresh()));
  });

  it('fuel moved from A’s card to B’s', async () => {
    const one = (toCardId: string) => () =>
      call('branch', 'post', '/fleet/fuel-cards/transfer', {
        fromCardId: w.A.fuelCardId,
        toCardId,
        amount: 10,
      });
    await expectRefused('transfer A → B', one(w.B.fuelCardId), one(fresh()));
    const batch = (toCardId: string) => () =>
      call('branch', 'post', '/fleet/fuel-cards/transfers', {
        transfers: [
          {
            fromCardId: w.A.fuelCardId,
            targets: [
              { toCardId: w.A.pendingFuelCardId, amount: 5 },
              { toCardId, amount: 5 },
            ],
          },
        ],
      });
    await expectRefused('a batch with one B target', batch(w.B.fuelCardId), batch(fresh()));
  });

  it('a card, a notice, a receipt, a fine or a visit moved onto B’s car', async () => {
    const card = (vehicleId: string) => async () =>
      call('branch', 'patch', `/fleet/fuel-cards/${w.A.fuelCardId}`, {
        vehicleId,
        version: await v(FleetFuelCardModel, w.A.fuelCardId),
      });
    await expectRefused('card to B’s car', card(w.B.vehicleId), card(fresh()));
    const notice = (vehicleId: string) => async () =>
      call('branch', 'patch', `/fleet/notices/${w.A.noticeId}`, {
        vehicleId,
        version: await v(FleetNoticeModel, w.A.noticeId),
      });
    await expectRefused('notice to B’s car', notice(w.B.vehicleId), notice(fresh()));
    const receipt = (vehicleId: string) => async () =>
      call('branch', 'patch', `/fleet/receipts/${w.A.receiptId}`, {
        vehicleId,
        kind: 'wash',
        version: await v(FleetReceiptModel, w.A.receiptId),
      });
    await expectRefused('receipt to B’s car', receipt(w.B.vehicleId), receipt(fresh()));
    const fine = (vehicleId: string) => () =>
      call('branch', 'patch', '/fleet/violations/move', {
        ids: [w.A.driverViolationId],
        vehicleId,
        filedYear: 2026,
      });
    await expectRefused('fine carried onto B’s car', fine(w.B.vehicleId), fine(fresh()));
    const edited = (vehicleId: string) => async () =>
      call('branch', 'patch', `/fleet/violations/${w.A.driverViolationId}`, {
        vehicleId,
        version: await v(FleetViolationModel, w.A.driverViolationId),
      });
    await expectRefused('fine re-filed on B’s car', edited(w.B.vehicleId), edited(fresh()));
    const accident = (vehicleId: string) => async () =>
      call('branch', 'patch', `/fleet/accidents/${w.A.accidentId}`, {
        vehicleId,
        version: await v(FleetAccidentModel, w.A.accidentId),
      });
    await expectRefused('accident moved to B’s car', accident(w.B.vehicleId), accident(fresh()));
  });

  it('an accident file that takes money from B’s car', async () => {
    const taking = (fromVehicleId: string) => () =>
      call('branch', 'post', '/fleet/accidents', {
        ...accidentBody(w.A.spareVehicleId),
        paidAmount: 1000,
        transfer: { fromVehicleIds: [fromVehicleId], amount: 10 },
      });
    await expectRefused('accident taking from B', taking(w.B.vehicleId), taking(fresh()));
  });

  it('a driver of another branch: a profile, an absence, an extra shift', async () => {
    const profile = (employeeId: string) => () =>
      call('branch', 'post', '/fleet/drivers', { employeeId, licenseNumber: 'CNF-X' });
    await expectRefused('profile for B’s employee', profile(w.B.bareEmployeeId), profile(fresh()));
    const away = (employeeId: string) => () =>
      call('branch', 'post', '/fleet/availability', {
        employeeId,
        from: '2026-12-17',
        to: '2026-12-17',
        reason: 'مأمورية',
      });
    await expectRefused('absence for B’s driver', away(w.B.employeeId), away(fresh()));
    const extra = (employeeId: string) => async () =>
      call('branch', 'patch', `/fleet/driver-extras/${w.A.driverExtraId}`, {
        employeeId,
        version: await v(FleetDriverExtraModel, w.A.driverExtraId),
      });
    await expectRefused('extra moved to B’s driver', extra(w.B.employeeId), extra(fresh()));
  });

  it('the top bar narrows a head-office writer exactly as it narrows his boards (A4)', async () => {
    const accident = (id: string) => async () =>
      call(
        'org',
        'patch',
        `/fleet/accidents/${id}`,
        { statement: 'من المكتب', version: await v(FleetAccidentModel, id) },
        { active: w.A.branchId },
      );
    await expectRefused('top bar A, B’s accident', accident(w.B.accidentId), accident(fresh()));
    const reading = (vehicleId: string) => () =>
      call(
        'org',
        'post',
        '/fleet/odometer',
        { vehicleId, date: '2026-12-12', reading: 9000 },
        { active: w.A.branchId },
      );
    await expectRefused(
      'top bar A, a reading on B’s car',
      reading(w.B.vehicleId),
      reading(fresh()),
    );
    // «الشركة كلها» writes both.
    ok2xx(
      await call('org', 'patch', `/fleet/accidents/${w.B.accidentId}`, {
        statement: 'من المكتب',
        version: await v(FleetAccidentModel, w.B.accidentId),
      }),
      'org, no top bar, B',
    );
  });

  it('a branch role at home beside the copy writes both branches (A6)', async () => {
    for (const side of [w.A, w.B]) {
      ok2xx(
        await call('mixed', 'patch', `/fleet/odometer/${side.odometerId}`, {
          notes: 'من الطرفين',
          version: await v(FleetOdometerLogModel, side.odometerId),
        }),
        `mixed → ${sideName(side)}`,
      );
    }
  });
});

// ── The matrix ─────────────────────────────────────────────────────────────────────────────────

describe('a write outside the writer’s branch is a 404 that writes nothing; inside it, it lands', () => {
  for (const c of WRITES) {
    it(c.route, async () => {
      const [a, b, missing] = [
        await targetOf(c, w.A),
        await targetOf(c, w.B),
        await targetOf(c, w.MISSING),
      ];
      // The branch writer (A) at B's record; the department-copy writer (B) at A's.
      await expectRefused(
        'branch → B',
        () => c.send('branch', w.B, b),
        () => c.send('branch', w.MISSING, missing),
      );
      await expectRefused(
        'department copy → A',
        () => c.send('dept', w.A, a),
        () => c.send('dept', w.MISSING, missing),
      );
      // Each at its own branch's record.
      ok2xx(await c.send('branch', w.A, a), 'branch → A');
      ok2xx(await c.send('dept', w.B, b), 'department copy → B (A6: the whole branch)');
    });
  }
});

// ── The writes that were confined before, now asked through `fleetScope` ──────────────────────

const vehicleBody = (branchId: string) => {
  const n = next();
  return {
    code: `${900 + n}`,
    typeId: w.refs.typeId,
    plateNumber: `ق ر ${n}`,
    chassisNumber: `CNF-W-CH-${n}`,
    motorNumber: `CNF-W-MO-${n}`,
    joinedAt: '2025-01-01T00:00:00.000Z',
    licenseExpiresAt: '2027-12-31T00:00:00.000Z',
    radio: { issi: `CNF-W-ISSI-${n}` },
    branchId,
  };
};
const freshCar = async (side: SideFixtures): Promise<string> =>
  (await made('post', '/fleet/vehicles', vehicleBody(side.branchId))).id;

describe('the registry, «التراخيص», «التمام اليومي» and «الطقم الثابت» — the same rule', () => {
  const LEGACY: WriteCase[] = [
    {
      route: 'PATCH /fleet/vehicles/:id',
      target: async (s) => s.vehicleId,
      send: async (actor, _s, id) =>
        call(actor, 'patch', `/fleet/vehicles/${id}`, {
          chassisNumber: `CNF-W-CH-${next()}`,
          version: await v(FleetVehicleModel, id),
        }),
    },
    {
      route: 'POST /fleet/vehicles/:id/status',
      target: freshCar,
      send: async (actor, _s, id) =>
        call(actor, 'post', `/fleet/vehicles/${id}/status`, {
          status: 'outOfService',
          reason: 'عطل',
          version: await v(FleetVehicleModel, id),
        }),
    },
    {
      route: 'POST /fleet/vehicles/:id/license-image',
      target: async (s) => s.vehicleId,
      send: (actor, _s, id) =>
        call(actor, 'post', `/fleet/vehicles/${id}/license-image`, undefined, { upload: PHOTO }),
    },
    {
      route: 'DELETE /fleet/vehicles/:id/license-image',
      target: async (s) => s.vehicleId,
      send: (actor, _s, id) => call(actor, 'delete', `/fleet/vehicles/${id}/license-image`),
    },
    {
      route: 'DELETE /fleet/vehicles/:id',
      target: freshCar,
      send: (actor, _s, id) => call(actor, 'delete', `/fleet/vehicles/${id}`),
    },
    {
      route: 'POST /fleet/licensing/mark',
      send: (actor, s) =>
        call(actor, 'post', '/fleet/licensing/mark', {
          vehicleId: s.vehicleId,
          mark: 'insuranceHandover',
          value: true,
        }),
    },
    {
      route: 'POST /fleet/roster',
      send: (actor, s) =>
        call(actor, 'post', '/fleet/roster', {
          date: tomorrow(),
          rows: [{ vehicleId: s.vehicleId }],
        }),
    },
    {
      route: 'POST /fleet/fixed-roster',
      send: (actor, s) =>
        call(actor, 'post', '/fleet/fixed-roster', { rows: [{ vehicleId: s.vehicleId }] }),
    },
  ];

  for (const c of LEGACY) {
    it(c.route, async () => {
      const [a, b, missing] = [
        await targetOf(c, w.A),
        await targetOf(c, w.B),
        await targetOf(c, w.MISSING),
      ];
      await expectRefused(
        'branch → B',
        () => c.send('branch', w.B, b),
        () => c.send('branch', w.MISSING, missing),
      );
      await expectRefused(
        'department copy → A',
        () => c.send('dept', w.A, a),
        () => c.send('dept', w.MISSING, missing),
      );
      ok2xx(await c.send('branch', w.A, a), 'branch → A');
      ok2xx(await c.send('dept', w.B, b), 'department copy → B');
    });
  }

  it('POST /fleet/vehicles — a car is filed only into a branch the writer reaches (400 OUT_OF_REACH)', async () => {
    const outOfReach = async (res: request.Response, what: string) => {
      expect(res.status, `${what}: ${JSON.stringify(res.body)}`).toBe(400);
      expect(JSON.stringify(res.body), what).toContain('OUT_OF_REACH');
    };
    const before = await everything();
    await outOfReach(
      await call('branch', 'post', '/fleet/vehicles', vehicleBody(w.B.branchId)),
      'branch → B',
    );
    await outOfReach(
      await call('dept', 'post', '/fleet/vehicles', vehicleBody(w.A.branchId)),
      'copy → A',
    );
    await outOfReach(
      await call('org', 'post', '/fleet/vehicles', vehicleBody(w.B.branchId), {
        active: w.A.branchId,
      }),
      'top bar A → B',
    );
    // …and an existing car of his moved there.
    await outOfReach(
      await call('branch', 'patch', `/fleet/vehicles/${w.A.spareVehicleId}`, {
        branchId: w.B.branchId,
        version: await v(FleetVehicleModel, w.A.spareVehicleId),
      }),
      'branch moves A’s car to B',
    );
    expect(await everything(), 'nothing was filed').toEqual(before);
    ok2xx(await call('branch', 'post', '/fleet/vehicles', vehicleBody(w.A.branchId)), 'branch → A');
    ok2xx(await call('dept', 'post', '/fleet/vehicles', vehicleBody(w.B.branchId)), 'copy → B');
  });
});

// ── Company-wide tools (A2): the census's ORG_ONLY list ────────────────────────────────────────

/** The census's own list, read from its source — one list, never a copy to keep in step. */
const ORG_ONLY_ROUTES: string[] = (() => {
  const census = readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      '../../src/modules/fleet/fleet-scope-census.spec.ts',
    ),
    'utf8',
  );
  const start = census.indexOf('const ORG_ONLY: Census = {');
  const block = census.slice(start, census.indexOf('\n};', start));
  return [...block.matchAll(/'((?:GET|POST|PATCH|PUT|DELETE) \/fleet[^']*)'/g)].map(
    (m) => m[1] ?? '',
  );
})();

describe('a company-wide tool answers organization-wide holders only (A2)', () => {
  it('reads the census’s 38 routes', () => {
    expect(ORG_ONLY_ROUTES).toHaveLength(38);
  });

  const requestFor = (actor: Actor, route: string): Promise<request.Response> => {
    const [method, path] = route.split(' ') as [string, string];
    const concrete = path.replace(/:[A-Za-z]+/g, () => fresh());
    const verb = method.toLowerCase() as Method | 'get';
    const agent = request(w.app);
    const req = agent[verb](`/api/v1${concrete}`).set('Authorization', `Bearer ${w.tokens[actor]}`);
    return (verb === 'get' ? req : req.send({})).then((res) => res);
  };

  it.each(ORG_ONLY_ROUTES)('%s', async (route) => {
    const before = await everything();
    for (const actor of ['branch', 'dept', 'mixed'] as const) {
      const res = await requestFor(actor, route);
      expect(res.status, `${actor}: ${JSON.stringify(res.body).slice(0, 200)}`).toBe(403);
    }
    expect(await everything(), 'a refused tool wrote nothing').toEqual(before);
    // The organization-wide holder passes the guard (whatever the empty request then answers).
    expect((await requestFor('org', route)).status).not.toBe(403);
  });
});

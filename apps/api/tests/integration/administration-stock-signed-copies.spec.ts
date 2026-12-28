// The papers of the stores once they are signed, over real HTTP, real grants, a real database and the real
// Files service (P5 plan §4.3, §12.2; design §11.2, §11.4; P5.9b): the copy of a posted goods receipt's
// paper and that of a posted supplier return's form, by one table, for they are filed, read, replaced and
// withdrawn alike. A stock adjustment's copy is `administration-stock-adjustment-decisions.spec.ts`'s, and
// what is printed before anybody signs it `administration-stock-papers.spec.ts`'s.
//
// What a mocked spec cannot see: what Files really keeps of a copy filed, refused, overtaken or withdrawn;
// the version that the next one follows, whichever of two Files calls the latest; the branch that the
// writer's key really reaches, and the answer of whoever may write and not read; the platform's own file
// routes asking these documents' rule; and a return that is posted under an upload.
import request from 'supertest';
import { Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ADMINISTRATION_SIGNED_PAPERS_FILE_CATEGORY as SIGNED,
  type AdministrationStockDocumentSignedCopyDto,
  type FileDto,
} from '@ecms/contracts';
import type * as SocketServer from '../../src/infrastructure/realtime/socket-server';
import { AuditLogModel } from '../../src/platform/audit/audit.model';
import { FileCategoryModel } from '../../src/platform/files/file-category.model';
import { FileModel } from '../../src/platform/files/file.model';
import { AdministrationGoodsReceiptModel } from '../../src/modules/administration/warehouses/goods-receipts/goods-receipt.model';
import { AdministrationSupplierReturnModel } from '../../src/modules/administration/warehouses/supplier-returns/supplier-return.model';
import { data, stopAdministration } from './helpers/administration-fixtures';
import { meanwhile, statuses } from './helpers/goods-receipt-races-world';
import * as receipts from './helpers/goods-receipt-world';
import {
  NOT_IN_STATUS,
  RECEIPTS,
  RECEIVE,
  STALE,
  actsOf,
  answered,
  arrives,
  as,
  heardSoFar,
  refused,
  roomsOf,
  signIn,
  toldBy,
  trail,
  type Answer,
  type Order,
  type Person,
} from './helpers/order-closing-world';
import * as returns from './helpers/supplier-return-world';
import {
  RETURN,
  RETURNS,
  alsoHolds,
  bootReturns,
  returnsHeldAfterEach,
  type Arrived,
  type ReturnWorld,
} from './helpers/supplier-return-world';

// The realtime publisher's one way out is watched; everything still reaches the real emitter.
vi.mock('../../src/infrastructure/realtime/socket-server', async (importOriginal) => {
  const actual = await importOriginal<typeof SocketServer>();
  return { ...actual, emitToRoom: vi.fn(actual.emitToRoom) };
});

type Kind = 'goodsReceipt' | 'supplierReturn';
type Read = receipts.Read;
/** What the cases read of either record. */
interface Doc extends Read {
  branchId: string;
  status: string;
  signedCopy: AdministrationStockDocumentSignedCopyDto | null;
  availableActions: { key: string; enabled: boolean; reason: string | null }[];
}
/** Whoever meets a document of A's store. */
interface People {
  /** Two who keep the store, and write and read there: the first holds the platform's file keys too. */
  keeper: Person;
  second: Person;
  /** Who reads in A alone; who writes there and may read none; and who does both over a department. */
  reader: Person;
  blind: Person;
  unit: Person;
  /** Who does both over the company, and sits in B; and who does both in B alone. */
  company: Person;
  elsewhere: Person;
  /** Who keeps the store by the other document's keys, and holds the platform's file keys. */
  other: Person;
}

let here: ReturnWorld;
let people: Record<Kind, People>;
/** An order that each receipt here brings one ream of, and a receipt that each return gives one back of. */
let order: Order;
let stock: Arrived;

beforeAll(async () => {
  here = await bootReturns('stock-copies');
  const { adel, amira, atA, atB, hala, karim, mona } = here;
  const both = [RECEIPTS, RECEIVE];
  people = {
    goodsReceipt: {
      ...{ keeper: karim, second: mona, elsewhere: hala, other: amira },
      reader: await signIn('copies-reader', [RECEIPTS], 'branch', atA),
      blind: await signIn('copies-blind', [RECEIVE], 'branch', atA),
      unit: await signIn('copies-unit', both, 'department', atA),
      company: await signIn('copies-company', both, 'organization', atB),
    },
    supplierReturn: {
      ...{ keeper: amira, elsewhere: adel, other: karim },
      second: await signIn('copies-second', [RETURNS, RETURN], 'branch', atA),
      ...{ reader: here.reader, blind: here.blind, unit: here.unit, company: here.company },
    },
  };
  order = await receipts.orderOf([[here.paper, 900]]);
  stock = await returns.received(order, [[0, 300]]);
}, 240_000);
afterEach(async () => {
  await returnsHeldAfterEach();
  await copiesStand();
});
afterAll(stopAdministration);

/** Every copy that a document names is a file of its own, among the signed papers, and still there. */
const copiesStand = async (): Promise<void> => {
  const category = await FileCategoryModel.findOne({ key: SIGNED }).lean();
  const signed = { signedCopy: { $ne: null } };
  const named = [
    ...(await AdministrationGoodsReceiptModel.find(signed).lean()).map(
      ({ _id, signedCopy }) => ['goodsReceipt', String(_id), signedCopy] as const,
    ),
    ...(await AdministrationSupplierReturnModel.find(signed).lean()).map(
      ({ _id, signedCopy }) => ['supplierReturn', String(_id), signedCopy] as const,
    ),
  ];
  for (const [entityType, entityId, link] of named) {
    const file = await FileModel.findById(link?.fileId).lean();
    expect(file, `the copy of ${entityType} ${entityId}`).toMatchObject({
      isDeleted: false,
      entityRef: { moduleId: 'administration', entityType, entityId },
      categoryId: category?._id,
      ...{ originalName: link?.fileName, mime: link?.mime, size: link?.size },
    });
  }
};

const pdf = (name: string, bytes = Buffer.from(`%PDF-1.4 ${name}`)) => ({
  ...{ buffer: bytes, filename: `${name}.pdf`, contentType: 'application/pdf' },
});
const megabytes = (count: number) => Buffer.alloc(count * 1024 * 1024, 1);
const copyId = ({ signedCopy }: Pick<Doc, 'signedCopy'>): string => signedCopy?.fileId ?? '';
const record = (res: Answer): Doc => answered<Doc>(res);

/** Each kind of document, by the names that its own world gives its acts. */
const kinds = [
  [
    'goods receipt',
    {
      kind: 'goodsReceipt',
      of: receipts,
      plant: receipts.plantReceipt,
      draft: async (): Promise<Doc> => receipts.begun(order, [receipts.came(order, 0, 1)]),
    },
  ],
  [
    'supplier return',
    {
      kind: 'supplierReturn',
      of: returns,
      plant: returns.plantReturn,
      draft: async (): Promise<Doc> => returns.begun(stock, [returns.back(stock, 0, 1)]),
    },
  ],
] as const;

describe.each(kinds)('the signed copy of a %s (P5 plan §4.3)', (_, { kind, of, plant, draft }) => {
  const posted = async (): Promise<Doc> => of.posted(await draft());
  const shown = async (doc: { id: string }, who = people[kind].keeper): Promise<Doc> =>
    of.shown(doc, who);
  const file = (who: Person, doc: Read, name = 'موقع') =>
    of.fileCopy(who, doc, { file: pdf(name) });
  const withdraw = (who: Person, doc: Read) => of.withdrawCopy(who, doc);
  const open = (who: Person, doc: { id: string }, activeBranchId?: string) =>
    as(who, activeBranchId).get(of.copyAt(doc));
  /** What whoever opens it is sent: its bytes, as text. */
  const bytesOf = async (doc: { id: string }, who = people[kind].reader): Promise<string> => {
    const res = await open(who, doc).buffer(true);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body as Buffer).toString();
  };
  /** Its files, the first filed first: which version of its own each is, and whether it is deleted. */
  const filesOf = async (doc: { id: string }) =>
    (await of.filesOf(doc)).map((row) => [String(row._id), row.fileVersion, row.isDeleted]);
  /** The rows of its copies: whose each is, and the file's id, old and new. */
  const rowsOf = async (doc: { id: string }) =>
    (await trail(kind, doc))
      .filter(({ changes }) => changes.some(({ field }) => field === 'signedCopy'))
      .map(({ action, by, changes }) => [action, by, changes]);
  const copyRow = ({ id }: Person, old: string | null, now: string | null) => [
    ...['update', id],
    [{ field: 'signedCopy', old, new: now }],
  ];
  const hook = `${kind}.signedCopy.beforeWrite` as const;
  /** The platform's own routes of one file, and its upload, as a person who holds its keys. */
  const platform = (who: Person, fileId: unknown = '') => {
    const signed = (req: request.Test) => req.set('Authorization', `Bearer ${who.token}`);
    const { app } = here.world;
    const path = `/api/v1/platform/files`;
    const one = `${path}/${String(fileId)}`;
    const { buffer, ...named } = pdf('من الملفات');
    return {
      read: () => signed(request(app).get(one)),
      versions: () => signed(request(app).get(`${one}/versions`)),
      rename: () => signed(request(app).patch(one)).send({ displayName: 'x', version: 0 }),
      replace: () => signed(request(app).post(`${one}/replace`)).attach('file', buffer, named),
      archive: () => signed(request(app).post(`${one}/archive`)),
      delete: () => signed(request(app).delete(one)),
      purge: () => signed(request(app).delete(`${one}/permanent`)),
      upload: (fields: Record<string, string>) =>
        signed(request(app).post(path)).field(fields).attach('file', buffer, named),
    };
  };

  it('is filed once it is posted, opened, filed again as its next version and withdrawn: each a row, a signal and a version', async () => {
    const { keeper, reader, second } = people[kind];
    const { id } = await posted();
    const doc = await shown({ id });
    expect([doc.status, doc.signedCopy]).toEqual(['posted', null]);
    await of.untouched(doc, async () => {
      refused(await open(reader, doc), 404, 'NOT_FOUND');
      refused(await withdraw(keeper, doc), 404, 'NOT_FOUND');
    });

    const [row, from] = [await of.rowOf(doc), heardSoFar()];
    let first = doc;
    const rooms = await toldBy(async () => {
      first = record(await file(keeper, doc));
    });
    const [stored] = await of.filesOf(doc);
    const link = {
      ...{ fileName: 'موقع.pdf', mime: 'application/pdf', size: pdf('موقع').buffer.length },
    };
    expect(first).toEqual({
      ...{ ...doc, version: doc.version + 1 },
      signedCopy: {
        ...{ ...link, fileId: String(stored?._id), scanStatus: 'unscanned' },
        uploadedAt: stored?.uploadedAt.toISOString(),
      },
    });
    expect(stored).toMatchObject({
      ...{ visibility: 'private', status: 'active', isLatest: true, fileVersion: 1 },
      entityRef: { moduleId: 'administration', entityType: kind, entityId: id },
      uploadedBy: new Types.ObjectId(keeper.id),
    });
    // The link, the version and who last changed it alone: nothing of what was posted.
    expect(await of.rowOf(doc)).toEqual({
      ...{ ...row, __v: row.__v + 1, updatedBy: new Types.ObjectId(keeper.id) },
      signedCopy: { ...link, fileId: stored?._id, uploadedAt: stored?.uploadedAt },
      updatedAt: expect.any(Date) as Date,
    });
    // The company's room hears of the row by itself, for it names no branch, and of the signal after it.
    const [company = '', branch = ''] = roomsOf(kind, doc, doc.branchId);
    expect(rooms).toEqual([company, company, branch]);

    const res = await open(reader, doc);
    expect(res.headers).toMatchObject({
      ...{ 'content-type': 'application/pdf', 'cache-control': 'private, no-store' },
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent('موقع.pdf')}`,
    });
    expect(await bytesOf(doc)).toBe('%PDF-1.4 موقع');

    // Another who keeps the store files a clearer one over it, and both stay in Files.
    const later = record(await file(second, first, 'أوضح'));
    expect(later).toMatchObject({
      ...{ version: doc.version + 2, signedCopy: { fileName: 'أوضح.pdf' } },
    });
    expect(await bytesOf(doc)).toBe('%PDF-1.4 أوضح');
    const versions = answered<FileDto[]>(await platform(keeper, copyId(later)).versions());
    expect(versions.map((one) => [one.id, one.fileVersion, one.isLatest])).toEqual([
      [copyId(later), 2, true],
      [copyId(first), 1, false],
    ]);

    const none = record(await withdraw(keeper, later));
    expect(none).toEqual({ ...doc, version: doc.version + 3 });
    refused(await open(reader, doc), 404, 'NOT_FOUND');
    refused(await platform(keeper, copyId(later)).read(), 404, 'NOT_FOUND');
    // Filed again, it is no version of what was withdrawn, but a file of its own.
    const again = record(await file(keeper, none));
    expect(await filesOf(doc)).toEqual([
      [copyId(first), 1, false],
      [copyId(later), 2, true],
      [copyId(again), 1, false],
    ]);
    expect(await rowsOf(doc)).toEqual([
      copyRow(keeper, null, copyId(first)),
      copyRow(second, copyId(first), copyId(later)),
      copyRow(keeper, copyId(later), null),
      copyRow(keeper, null, copyId(again)),
    ]);
    expect(heardSoFar(), 'a copy is no event').toBe(from);
  });

  it('is taken of none that is a draft or was let go of, and is offered of neither', async () => {
    const { company, elsewhere, keeper, unit } = people[kind];
    const doc = await draft();
    const none = async (one: Doc): Promise<void> => {
      await of.untouched(one, async () => {
        // A fresh version could not help it: the status is said before the version is.
        for (const read of [one, { ...one, version: 9 }]) {
          for (const act of [file, withdraw]) {
            refused(await act(keeper, read), 422, NOT_IN_STATUS, [`status:${one.status}`]);
            refused(await act(unit, read), 403, 'FORBIDDEN');
            refused(await act(elsewhere, read), 404, 'NOT_FOUND');
          }
        }
        refused(await open(keeper, one), 404, 'NOT_FOUND');
      });
      const offered = await Promise.all([keeper, company].map((who) => shown(one, who)));
      expect(offered.flatMap(actsOf).filter((act) => act.startsWith('signedCopy'))).toEqual([]);
    };
    await none(doc);
    await none(record(await of.letGo(keeper, doc)));
    expect(await filesOf(doc)).toEqual([]);
  });

  it('whoever is refused is told in the plan’s order, and no file is left of it', async () => {
    const { atB, world } = here;
    const { blind, company, elsewhere, keeper, other, reader, unit } = people[kind];
    const [bare, holds] = [await posted(), record(await file(keeper, await posted()))];
    const before = await filesOf(holds);
    /** A body whose one part is not named `file`: refused as it is read, before anything in it is. */
    const misnamed = (who: Person, doc: { id: string }) => {
      const { buffer, ...named } = pdf('x');
      return request(world.app)
        .post(`/api/v1/administration${of.copyAt(doc)}`)
        .set('Authorization', `Bearer ${who.token}`)
        .attach('paper', buffer, named);
    };
    const uploaded = (doc: Read, one: ReturnType<typeof pdf>) =>
      of.fileCopy(keeper, doc, { file: one });
    for (const doc of [bare, holds]) {
      const [stale, gone] = [
        { ...doc, version: doc.version - 1 },
        { ...doc, ...receipts.nowhere() },
      ];
      await of.untouched(doc, async () => {
        // The key, before a byte of the body is read.
        for (const who of [reader, other]) {
          refused(await misnamed(who, doc), 403, 'FORBIDDEN');
          refused(await as(who).delete(of.copyAt(doc)), 403, 'FORBIDDEN');
          refused(await file(who, gone), 403, 'FORBIDDEN');
        }
        for (const who of [blind, other]) refused(await open(who, doc), 403, 'FORBIDDEN');
        refused(await misnamed(keeper, gone), 400, 'VALIDATION_FAILED', [
          'file:INVALID:the body must be multipart and hold one file, in a part named "file"',
        ]);
        refused(await as(keeper).upload(of.copyAt(gone), {}, pdf('x')), 400, 'VALIDATION_FAILED');
        refused(await as(keeper).delete(of.copyAt(gone)), 400, 'VALIDATION_FAILED');
        const empty = await as(keeper).post(of.copyAt(gone), { version: doc.version });
        refused(empty, 400, 'VALIDATION_FAILED', [
          'file:REQUIRED:a file part named "file" is required',
        ]);
        for (const one of [gone, doc]) {
          refused(await uploaded(one, pdf('x', Buffer.alloc(0))), 400, 'VALIDATION_FAILED', [
            'file:INVALID:the file is empty',
          ]);
        }
        // Whether it is there, and whether the key reaches it, before what the caller last read of it.
        for (const act of [file, withdraw]) {
          refused(await act(keeper, gone), 404, 'NOT_FOUND');
          refused(await act(elsewhere, stale), 404, 'NOT_FOUND');
          refused(await act(unit, stale), 403, 'FORBIDDEN');
          refused(await act(keeper, stale), 409, STALE);
        }
        const atHome = { activeBranchId: atB.branchId };
        refused(await of.fileCopy(company, stale, atHome), 404, 'NOT_FOUND');
        refused(await of.withdrawCopy(company, stale, atB.branchId), 404, 'NOT_FOUND');
        // And only then what is in it.
        const text = { buffer: Buffer.from('a'), filename: 'x.txt', contentType: 'text/plain' };
        refused(await uploaded(stale, text), 409, STALE);
        const wrong = await uploaded(doc, text);
        refused(wrong, 422, 'FILE_TYPE_NOT_ALLOWED');
        expect(receipts.said(wrong)).toBe(`Type text/plain is not allowed for category ${SIGNED}`);
        const large = await uploaded(doc, pdf('x', megabytes(11)));
        refused(large, 422, 'FILE_TOO_LARGE');
        expect(receipts.said(large)).toBe(`File exceeds the 10 MB limit of category ${SIGNED}`);
      });
    }
    // One past the cap is not read to its end, so not even whose it is was asked.
    const past = await uploaded({ ...bare, ...receipts.nowhere() }, pdf('x', megabytes(16)));
    refused(past, 422, 'FILE_TOO_LARGE');
    expect(receipts.said(past)).toBe('File exceeds the 15 MB cap');
    expect([await filesOf(bare), await filesOf(holds)]).toEqual([[], before]);
  });

  it('is offered to whoever its route would let file it, and opened by whoever reads the record', async () => {
    const { atA, atB } = here;
    const { company, elsewhere, keeper, reader, second, unit } = people[kind];
    const doc = await posted();
    const offered = async (who: Person) =>
      actsOf(await shown(doc, who)).filter((act) => act.startsWith('signedCopy'));
    const offers = async () =>
      Object.fromEntries(
        await Promise.all(
          Object.entries({ keeper, second, reader, unit, company }).map(
            async ([who, person]) => [who, await offered(person)] as const,
          ),
        ),
      );
    const acts = {
      ...{ keeper: ['signedCopy:on'], second: ['signedCopy:on'], reader: [] },
      ...{ unit: ['signedCopy:outOfReach'], company: ['signedCopy:on'] },
    };
    expect(await offers()).toEqual(acts);
    const filed = record(await file(company, doc));
    expect(await offers(), 'and still, once it is filed').toEqual(acts);
    await of.untouched(filed, async () => {
      for (const who of [keeper, second, reader, unit, company]) {
        expect(await bytesOf(doc, who)).toBe('%PDF-1.4 موقع');
      }
      expect((await open(company, doc, atA.branchId)).status).toBe(200);
      refused(await open(company, doc, atB.branchId), 404, 'NOT_FOUND');
      refused(await open(elsewhere, doc), 404, 'NOT_FOUND');
      refused(await open(keeper, receipts.nowhere()), 404, 'NOT_FOUND');
    });
  });

  it('whoever may write and read none files it, replaces it and withdraws it, and is told nothing of it', async () => {
    const { blind } = people[kind];
    const doc = await posted();
    const silent = (res: Answer): void => {
      expect([res.status, res.text, res.body], JSON.stringify(res.body)).toEqual([204, '', {}]);
    };
    silent(await file(blind, doc));
    const first = await shown(doc);
    expect(first).toMatchObject({
      ...{ version: doc.version + 1, signedCopy: { fileName: 'موقع.pdf' } },
    });
    silent(await file(blind, first, 'أوضح'));
    const later = await shown(doc);
    silent(await withdraw(blind, later));
    expect(await shown(doc)).toMatchObject({ version: doc.version + 3, signedCopy: null });
    expect(await filesOf(doc)).toEqual([
      [copyId(first), 1, false],
      [copyId(later), 2, true],
    ]);
    expect(await rowsOf(doc)).toEqual([
      copyRow(blind, null, copyId(first)),
      copyRow(blind, copyId(first), copyId(later)),
      copyRow(blind, copyId(later), null),
    ]);
  });

  it('of two first ones at once one stands, and the other’s upload is taken back', async () => {
    const { keeper, second } = people[kind];
    const doc = await posted();
    const both = await Promise.all([file(keeper, doc, 'أ'), file(second, doc, 'ب')]);
    expect(statuses(both)).toEqual([200, 409]);
    const live = (await filesOf(doc)).filter(([, , isDeleted]) => isDeleted === false);
    expect(live).toEqual([[copyId(await shown(doc)), 1, false]]);
    expect(await rowsOf(doc)).toHaveLength(1);

    // The same, held still at the write: the other's is there by then, whole.
    const held = await posted();
    let kept = held;
    meanwhile(async () => {
      kept = record(await file(second, held, 'أسبق'));
    }, hook);
    refused(await file(keeper, held), 409, STALE);
    const [lost, stays] = await filesOf(held);
    expect([lost?.slice(1), stays]).toEqual([
      [1, true],
      [copyId(kept), 1, false],
    ]);
    expect(await shown(held)).toEqual(kept);
    // Whoever lost reads it again, and files theirs over it.
    const over = record(await file(keeper, kept));
    expect((await filesOf(held)).at(-1)).toEqual([copyId(over), 2, false]);
    expect(await rowsOf(held)).toEqual([
      copyRow(second, null, copyId(kept)),
      copyRow(keeper, copyId(kept), copyId(over)),
    ]);
  });

  it('of two later ones at once the other stays in Files as history, and the next follows it, whoever files it', async () => {
    const { blind, keeper, second } = people[kind];
    const doc = record(await file(keeper, await posted()));
    // Both versions are stored before either is linked, the one that will miss after the one that lands:
    // so what Files calls the latest is not what the record names.
    let release = (): void => undefined;
    const linked = new Promise<void>((resolve) => {
      release = resolve;
    });
    let late: Promise<Answer> | undefined;
    meanwhile(
      () =>
        new Promise<void>((stored) => {
          meanwhile(async () => {
            stored();
            await linked;
          }, hook);
          late = file(second, doc, 'متأخر').then((res) => {
            stored();
            return res;
          });
        }),
      hook,
    );
    const lands = record(await file(keeper, doc, 'أوضح'));
    release();
    if (late === undefined) throw new Error('the other is filed under it');
    refused(await late, 409, STALE);
    const third = (await filesOf(doc)).at(-1)?.[0];
    expect(await filesOf(doc)).toEqual([
      [copyId(doc), 1, false],
      [copyId(lands), 2, false],
      [third, 3, false],
    ]);
    expect(await FileModel.findById(third).lean()).toMatchObject({ isLatest: true });
    expect(await shown(doc)).toEqual(lands);
    expect(await bytesOf(doc)).toBe('%PDF-1.4 أوضح');

    // Files lists the versions to whoever reads the record, and the next is filed by one who does not.
    expect((await file(blind, lands, 'الأخير')).status).toBe(204);
    const next = await shown(doc);
    expect((await filesOf(doc)).at(-1)).toEqual([copyId(next), 4, false]);
    expect(await bytesOf(doc)).toBe('%PDF-1.4 الأخير');
    expect(record(await withdraw(second, next)).signedCopy).toBeNull();
    const deleted = (await filesOf(doc)).map(([, , isDeleted]) => isDeleted);
    expect(deleted).toEqual([false, false, false, true]);
  });

  it('a withdrawal and a later one meet, whichever lands first, and of two withdrawals one is written', async () => {
    const { keeper, second } = people[kind];
    const doc = record(await file(keeper, await posted()));
    let now = doc;
    meanwhile(async () => {
      now = record(await file(second, doc, 'أوضح'));
    }, hook);
    refused(await withdraw(keeper, doc), 409, STALE);
    expect(await shown(doc)).toEqual(now);
    expect(await filesOf(doc)).toEqual([
      [copyId(doc), 1, false],
      [copyId(now), 2, false],
    ]);

    let none = now;
    meanwhile(async () => {
      none = record(await withdraw(second, now));
    }, hook);
    refused(await file(keeper, now, 'متأخر'), 409, STALE);
    expect(await shown(doc)).toEqual({ ...none, signedCopy: null });
    // The version that nobody names is history, and the next is no version of it.
    const again = record(await file(keeper, none));
    const versions = (await filesOf(doc)).map(([, version, isDeleted]) => [version, isDeleted]);
    expect(versions.slice(1)).toEqual([
      [2, true],
      [3, false],
      [1, false],
    ]);

    const both = await Promise.all([withdraw(keeper, again), withdraw(second, again)]);
    expect(statuses(both)).toEqual([200, 409]);
    expect((await shown(doc)).signedCopy).toBeNull();
    expect((await filesOf(doc)).at(-1)).toEqual([copyId(again), 1, true]);
    const last = (await rowsOf(doc)).slice(3);
    expect(last.map(([action, , changes]) => [action, changes])).toEqual([
      ['update', [{ field: 'signedCopy', old: null, new: copyId(again) }]],
      ['update', [{ field: 'signedCopy', old: copyId(again), new: null }]],
    ]);
  });

  it('one that is no longer there, or posted, or where the writer’s key reaches takes none as it is linked, and is told as what it is', async () => {
    const { keeper } = people[kind];
    const doc = await posted();
    const before = await of.rowOf(doc);
    // No route does any of this to a posted one: it is what the link would meet if one ever did.
    const { branchId, status } = before;
    const meets = async (lost: Record<string, unknown>): Promise<Answer> => {
      meanwhile(() => plant(doc, lost), hook);
      const res = await file(keeper, doc);
      await plant(doc, { isDeleted: false, status, branchId });
      return res;
    };
    refused(await meets({ status: 'cancelled' }), 422, NOT_IN_STATUS, ['status:cancelled']);
    refused(await meets({ isDeleted: true }), 404, 'NOT_FOUND');
    const elsewhere = new Types.ObjectId(here.atB.branchId);
    refused(await meets({ branchId: elsewhere }), 404, 'NOT_FOUND');
    expect(await of.rowOf(doc)).toEqual(before);
    expect(await rowsOf(doc)).toEqual([]);
    // Files asks the document before it lets go of an upload: that of one its writer no longer finds stays.
    const deleted = (await filesOf(doc)).map(([, , isDeleted]) => isDeleted);
    expect(deleted).toEqual([true, false, false]);
  });

  it('Files’ own routes change nothing of what came with it, nor delete the copy that it names', async () => {
    const { keeper, other } = people[kind];
    let holder = keeper;
    for (const key of ['file.create', 'file.purge']) {
      holder = await alsoHolds(holder, key, 'organization');
    }
    const attached = answered<Doc>(await of.attach(keeper, await draft()), 201);
    const doc = await of.posted(attached);
    const before = await of.filesOf(doc);
    /** What this person was refused of the documents of the kind: it is they that refuse, and no key. */
    const denied = async () =>
      (
        await AuditLogModel.find({
          ...{ action: 'permissionDenied', 'entityRef.entityId': holder.id },
          'changes.new': new RegExp(`^administration/${kind}:`),
        })
          .sort({ _id: 1 })
          .lean()
      ).map(({ changes }) => String(changes[0]?.new).split(':')[1]);
    const already = (await denied()).length;
    const paper = platform(holder, before[0]?._id);
    expect((await paper.read()).status).toBe(200);
    for (const act of ['rename', 'replace', 'archive', 'delete', 'purge'] as const) {
      refused(await paper[act](), 403, 'FORBIDDEN');
    }
    expect((await denied()).slice(already)).toEqual(['write', 'write', 'write', 'delete', 'write']);
    expect(before).toHaveLength(1);
    expect(await of.filesOf(doc)).toEqual(before);

    const first = record(await file(keeper, doc));
    const copy = platform(holder, copyId(first));
    expect((await copy.read()).status).toBe(200);
    refused(await platform(other, copyId(first)).read(), 404, 'NOT_FOUND');
    refused(await copy.delete(), 403, 'FORBIDDEN');
    // What is put there, over the copy or beside it, is linked to nothing until it is filed here.
    const over = answered<FileDto>(await copy.replace(), 201);
    const category = await FileCategoryModel.findOne({ key: SIGNED }).lean();
    const beside = await platform(holder).upload({
      ...{ moduleId: 'administration', entityType: kind, entityId: doc.id },
      categoryId: String(category?._id),
    });
    expect([over.fileVersion, beside.status]).toEqual([2, 201]);
    expect(await shown(doc)).toEqual(first);
    expect(await bytesOf(doc)).toBe('%PDF-1.4 موقع');
    const later = record(await file(keeper, first, 'أوضح'));
    expect(await FileModel.findById(copyId(later)).lean()).toMatchObject({ fileVersion: 3 });
    // And what it names no more is let go of, as any file that it does not name.
    for (const id of [copyId(first), data<FileDto>(beside).id]) {
      expect((await platform(holder, id).delete()).status).toBe(204);
    }
    refused(await platform(holder, copyId(later)).delete(), 403, 'FORBIDDEN');
    expect(await shown(doc)).toEqual(later);
    expect(await bytesOf(doc)).toBe('%PDF-1.4 أوضح');
  });

  it('is withheld while it is scanned and once it is blocked, and one archived in Files is not there to open', async () => {
    const { keeper, reader } = people[kind];
    const doc = record(await file(keeper, await posted()));
    const scanned = async (scanStatus: string): Promise<void> => {
      await FileModel.updateOne({ _id: copyId(doc) }, { $set: { scanStatus } }).exec();
      const said = { ...doc, signedCopy: { ...doc.signedCopy, scanStatus } };
      expect(await shown(doc)).toEqual(said);
    };
    await scanned('pending');
    refused(await open(reader, doc), 422, 'FILE_SCAN_PENDING');
    await scanned('blocked');
    refused(await open(reader, doc), 422, 'FILE_BLOCKED');
    await scanned('clean');
    expect(await bytesOf(doc)).toBe('%PDF-1.4 موقع');

    const archived = await platform(keeper, copyId(doc)).archive();
    expect(answered<FileDto>(archived)).toMatchObject({ status: 'archived' });
    refused(await open(reader, doc), 404, 'NOT_FOUND');
    // The record names it still, with no state of its scan; and the next takes no version of it.
    expect(await shown(doc)).toEqual({
      ...{ ...doc, signedCopy: { ...doc.signedCopy, scanStatus: null } },
    });
    const next = record(await file(keeper, doc, 'أوضح'));
    expect(await filesOf(doc)).toEqual([
      [copyId(doc), 1, false],
      [copyId(next), 1, false],
    ]);
    expect(await bytesOf(doc)).toBe('%PDF-1.4 أوضح');
    expect(await rowsOf(doc)).toEqual([
      copyRow(keeper, null, copyId(doc)),
      copyRow(keeper, copyId(doc), copyId(next)),
    ]);
  });
});

describe('the signed copy of a goods receipt whose goods go back, or whose order has ended', () => {
  const { copyAt, fileCopy, filesOf, shown } = receipts;
  const copyHook = 'goodsReceipt.signedCopy.beforeWrite';

  it('is refused as stale if a return is posted under its upload, and is filed again as the receipt then stands', async () => {
    const { karim, mona } = here;
    const receipt = await returns.received(order, [[0, 5]]);
    const doc = await shown(receipt);
    const draft = await returns.begun(receipt, [returns.back(receipt, 0, 2)]);
    meanwhile(() => returns.posted(draft), copyHook);
    refused(await fileCopy(karim, doc), 409, STALE);
    expect((await filesOf(doc)).map(({ isDeleted }) => isDeleted)).toEqual([true]);
    const now = await shown(doc);
    expect(now).toMatchObject({
      ...{ version: doc.version + 1, signedCopy: null, lines: [{ returnedQty: 2 }] },
    });
    const filed = record(await fileCopy(mona, now));
    expect(filed.version).toBe(now.version + 1);
    expect((await filesOf(doc)).map(({ _id, isDeleted }) => [String(_id), isDeleted])).toEqual([
      [expect.any(String), true],
      [copyId(filed), false],
    ]);
  });

  it('is filed under a return that is being posted, and both stand', async () => {
    const { amira, karim, reader } = here;
    const receipt = await returns.received(order, [[0, 5]]);
    const doc = await shown(receipt);
    const draft = await returns.begun(receipt, [returns.back(receipt, 0, 3)]);
    let filed: Doc = doc;
    meanwhile(async () => {
      filed = record(await fileCopy(karim, doc));
    }, 'supplierReturn.post.beforeWrite');
    const done = await returns.posted(draft);
    const now = await shown(doc);
    expect(now).toMatchObject({
      ...{ version: doc.version + 2, signedCopy: filed.signedCopy, lines: [{ returnedQty: 3 }] },
    });
    // Each has its own paper: the return's is not on the receipt, nor the receipt's on it.
    expect(done.signedCopy).toBeNull();
    refused(await as(reader).get(returns.copyAt(done)), 404, 'NOT_FOUND');
    const back = record(await returns.fileCopy(amira, done));
    expect(await shown(doc)).toMatchObject({ version: now.version, signedCopy: now.signedCopy });
    expect(copyId(back)).not.toBe(copyId(filed));
    expect(await filesOf(doc)).toHaveLength(1);
    expect(await returns.filesOf(done)).toHaveLength(1);
  });

  it('is held back neither by its order’s end, nor from whoever approved it, nor is that of what goes back afterwards', async () => {
    const { affairs, amira, paper } = here;
    const approver = await alsoHolds(affairs, RECEIVE, 'organization');
    const ended = await receipts.orderOf([[paper, 2]]);
    const doc = await arrives(ended, [[0, 2]]);
    expect(actsOf(await shown(doc, approver))).toContain('signedCopy:on');
    const filed = record(await fileCopy(approver, doc));
    expect((await as(approver).get(copyAt(doc))).status).toBe(200);
    expect(record(await receipts.withdrawCopy(approver, filed)).signedCopy).toBeNull();

    const receipt = await returns.arrived([[paper, 2]]);
    const back = await returns.posted(await returns.begun(receipt, [returns.back(receipt, 0, 1)]));
    // Goods found bad once the whole order came: it was over, so it takes nothing back.
    expect((await returns.rowOf(back)).gaveBack).toBe(false);
    expect(actsOf(back)).toContain('signedCopy:on');
    expect(record(await returns.fileCopy(amira, back)).signedCopy).not.toBeNull();
  });
});

// `fileService.statesOf`: what an owning module judges and links its files by, read by id.
//
// The rows stand in for the collection: the fake `find` keeps those the filter names and hands back
// only the fields the read selected, so a field left out of the select is missing here as it would
// be from MongoDB. `tests/integration/files.spec.ts` reads the same states from a real one.
import { Types } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearFileEntityAuthorizers, registerFileEntityAuthorizer } from './file-authorizers';
import { FileModel } from './file.model';
import { fileService } from './file.service';

const CATEGORY = new Types.ObjectId();
const UPLOADED = new Date('2026-12-20T08:00:00.000Z');

const row = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  _id: new Types.ObjectId(),
  entityRef: { moduleId: 'administration', entityType: 'rfq', entityId: 'R1' },
  categoryId: CATEGORY,
  isLatest: true,
  status: 'active',
  scanStatus: 'clean',
  originalName: 'offer.pdf',
  mime: 'application/pdf',
  size: 1234,
  uploadedAt: UPLOADED,
  isDeleted: false,
  checksum: 'sha256:0',
  storedName: 'stored.pdf',
  storage: { driver: 'local', key: 'files/stored.pdf' },
  ...over,
});

const idOf = (doc: Record<string, unknown>): string => String(doc._id);

/** `find(filter).select(fields).lean().exec()` over `rows`. */
const collection = (rows: Record<string, unknown>[]) =>
  vi.spyOn(FileModel, 'find').mockImplementation(((filter: Record<string, unknown>) => {
    const { _id, ...equal } = filter as { _id: { $in: string[] } } & Record<string, unknown>;
    const found = rows.filter(
      (doc) =>
        _id.$in.includes(idOf(doc)) &&
        Object.entries(equal).every(([field, value]) => doc[field] === value),
    );
    return {
      select: (fields: Record<string, 1>) => ({
        lean: () => ({
          exec: async () =>
            found.map((doc) =>
              Object.fromEntries(['_id', ...Object.keys(fields)].map((key) => [key, doc[key]])),
            ),
        }),
      }),
    };
  }) as never);

afterEach(() => {
  clearFileEntityAuthorizers();
  vi.restoreAllMocks();
});

describe('fileService.statesOf', () => {
  it('answers where a file is filed, its state, and the four facts a link keeps — no more', async () => {
    const doc = row();
    collection([doc]);

    const states = await fileService.statesOf([idOf(doc)]);

    // The whole answer: neither the checksum nor anything that opens the bytes is in it.
    expect(states.get(idOf(doc))).toStrictEqual({
      entityRef: { moduleId: 'administration', entityType: 'rfq', entityId: 'R1' },
      categoryId: String(CATEGORY),
      isLatest: true,
      status: 'active',
      scanStatus: 'clean',
      originalName: 'offer.pdf',
      mime: 'application/pdf',
      size: 1234,
      uploadedAt: UPLOADED,
    });
  });

  it('answers for an archived, a replaced and a blocked file: the module judges them', async () => {
    const archived = row({ status: 'archived' });
    const replaced = row({ isLatest: false });
    const blocked = row({ scanStatus: 'blocked' });
    collection([archived, replaced, blocked]);

    const states = await fileService.statesOf([archived, replaced, blocked].map(idOf));

    expect(states.get(idOf(archived))?.status).toBe('archived');
    expect(states.get(idOf(replaced))?.isLatest).toBe(false);
    expect(states.get(idOf(blocked))?.scanStatus).toBe('blocked');
  });

  it('leaves out a deleted file and one that was never there', async () => {
    const live = row();
    const deleted = row({ isDeleted: true });
    collection([live, deleted]);

    const states = await fileService.statesOf([
      idOf(live),
      idOf(deleted),
      String(new Types.ObjectId()),
    ]);

    expect([...states.keys()]).toEqual([idOf(live)]);
  });

  it('asks no authorizer: the module has authorized its caller on its own record', async () => {
    const authorize = vi.fn().mockResolvedValue(false);
    registerFileEntityAuthorizer('administration', { entityType: 'rfq', authorize });
    const doc = row();
    collection([doc]);

    expect((await fileService.statesOf([idOf(doc)])).size).toBe(1);
    expect(authorize).not.toHaveBeenCalled();
  });

  it('throws when the lookup fails, rather than answering that the files are gone', async () => {
    vi.spyOn(FileModel, 'find').mockImplementation((() => {
      throw new Error('the database is down');
    }) as never);

    await expect(fileService.statesOf([idOf(row())])).rejects.toThrow('the database is down');
  });

  it('reads nothing when asked about nothing', async () => {
    const find = collection([]);
    expect((await fileService.statesOf([])).size).toBe(0);
    expect(find).not.toHaveBeenCalled();
  });
});

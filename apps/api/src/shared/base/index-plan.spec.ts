// How a declared index is found on the server — by name. Getting a default name wrong would make
// the sync see a present index as missing on every deploy, and `createIndex` under a second name
// for the same keys is refused, so the sync would report a failure forever.
import { type Model } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import {
  buildDeclaredIndex,
  defaultIndexName,
  indexBuildPlan,
  indexNameOf,
  storedKeyPattern,
  textFieldsOf,
} from './index-plan';

describe('the name an index is found under', () => {
  it('is the declared name when there is one', () => {
    const [entry] = indexBuildPlan([[{ userId: 1 }, { name: 'ix_user', background: true }]]);
    expect(indexNameOf(entry!)).toBe('ix_user');
  });

  it("is MongoDB's own default otherwise: each key and its direction, joined by underscores", () => {
    expect(defaultIndexName({ a: 1, b: -1 })).toBe('a_1_b_-1');
    expect(defaultIndexName({ 'personal.nationalId': 1 })).toBe('personal.nationalId_1');
    const [entry] = indexBuildPlan([[{ status: 1, createdAt: -1 }, { background: true }]]);
    expect(indexNameOf(entry!)).toBe('status_1_createdAt_-1');
  });

  it('names a text index the way MongoDB does', () => {
    expect(defaultIndexName({ code: 'text' })).toBe('code_text');
    expect(defaultIndexName({ title: 'text', body: 'text' })).toBe('title_text_body_text');
  });
});

describe('the key pattern the server reads back', () => {
  it('is the declared one, in order, for every kind but text', () => {
    expect(storedKeyPattern({ b: 1, a: -1 })).toEqual({ b: 1, a: -1 });
    expect(Object.keys(storedKeyPattern({ b: 1, a: -1 }))).toEqual(['b', 'a']);
  });

  it("puts a text index's fields in weights and `_fts`/`_ftsx` where they were", () => {
    const keys = { companyId: 1, title: 'text', body: 'text', createdAt: -1 };
    const stored = storedKeyPattern(keys);
    expect(stored).toEqual({ companyId: 1, _fts: 'text', _ftsx: 1, createdAt: -1 });
    expect(Object.keys(stored)).toEqual(['companyId', '_fts', '_ftsx', 'createdAt']);
    expect(textFieldsOf(keys)).toEqual(['body', 'title']);
    expect(textFieldsOf({ a: 1 })).toEqual([]);
  });
});

describe('building one declared index by its name', () => {
  // A model stand-in: only what `buildDeclaredIndex` reads — its declarations, its name, and the
  // collection it builds on.
  const fakeModel = (
    declared: [Record<string, unknown>, Record<string, unknown> | undefined][],
  ): { model: Model<unknown>; createIndex: ReturnType<typeof vi.fn> } => {
    const createIndex = vi.fn(async () => 'built');
    const model = {
      modelName: 'Thing',
      schema: { indexes: () => declared },
      collection: { createIndex },
    } as unknown as Model<unknown>;
    return { model, createIndex };
  };

  it('builds only the index named, with its forwarded options and without driver hints', async () => {
    const { model, createIndex } = fakeModel([
      [{ status: 1 }, { name: 'ix_status', background: true }],
      [
        { clientRequestId: 1 },
        {
          name: 'ux_clientRequestId',
          unique: true,
          partialFilterExpression: { clientRequestId: { $type: 'string' } },
          background: true,
        },
      ],
    ]);
    await buildDeclaredIndex(model, 'ux_clientRequestId');
    expect(createIndex).toHaveBeenCalledTimes(1);
    expect(createIndex).toHaveBeenCalledWith(
      { clientRequestId: 1 },
      {
        name: 'ux_clientRequestId',
        unique: true,
        partialFilterExpression: { clientRequestId: { $type: 'string' } },
      },
    );
  });

  it('finds an unnamed declaration under the default name', async () => {
    const { model, createIndex } = fakeModel([[{ a: 1, b: -1 }, undefined]]);
    await buildDeclaredIndex(model, 'a_1_b_-1');
    expect(createIndex).toHaveBeenCalledWith({ a: 1, b: -1 }, {});
  });

  it('refuses a name the model does not declare, and builds nothing', async () => {
    const { model, createIndex } = fakeModel([[{ status: 1 }, { name: 'ix_status' }]]);
    await expect(buildDeclaredIndex(model, 'ux_missing')).rejects.toThrow(
      'Thing declares no index named ux_missing',
    );
    expect(createIndex).not.toHaveBeenCalled();
  });
});

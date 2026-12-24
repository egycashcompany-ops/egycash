// Every picture on the recruitment screens, and a batch's PDF and ZIP, come through this one route.
// It streams. What these pin, over real HTTP, is that the reader gets every byte or a failed
// request: never half a file that looks whole.
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  stream: null as unknown,
  size: 0,
  opening: vi.fn(),
  logged: vi.fn(),
  /** What the file belongs to; a hand-added person's card is a batch's, and its reading is audited. */
  owner: 'applicant',
  audit: vi.fn(),
}));

vi.mock('../../../infrastructure/logging/logger', () => ({ logger: { error: h.logged, warn: vi.fn(), info: vi.fn() } }));
vi.mock('../../../platform/auth', () => ({
  authenticate: (_req: unknown, _res: unknown, next: () => void) => next(),
  authContext: () => ({ userId: 'u', permissions: { 'applicant.view': 'organization' } }),
}));
vi.mock('../../../platform/files', () => ({
  fileService: {
    getById: async () => ({
      entityRef: { moduleId: 'hr', entityType: h.owner, entityId: 'a' },
      tags: h.owner === 'applicant' ? [] : ['manual-card'],
    }),
    openStream: async () => {
      await h.opening();
      return {
        doc: { mime: 'image/jpeg', displayName: 'بطاقة', extension: '.jpg', size: h.size },
        stream: h.stream,
      };
    },
  },
}));
vi.mock('./applicants', () => ({ applicantService: { getById: async () => ({}) } }));
vi.mock('./evaluation-batches', () => ({
  evaluationBatchService: {
    getById: async () => ({ manualEntries: [] }),
    recordManualCardViewed: () => h.audit(),
  },
  MANUAL_CARD_TAG: 'manual-card',
}));
vi.mock('./evaluation-batches/evaluation-batch.access', () => ({ batchViewScope: vi.fn(), canViewManualIdCard: () => true }));

const { buildRecruitmentFilesRouter } = await import('./recruitment-files');

let server: Server;
let url = '';

beforeAll(async () => {
  server = express().use(buildRecruitmentFilesRouter()).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${'a'.repeat(24)}/content`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));
beforeEach(() => {
  h.logged.mockClear();
  h.owner = 'applicant';
});

describe('reading a recruitment file', () => {
  it('gives every byte, whatever size its record claims', async () => {
    const photo = randomBytes(3 * 1024 * 1024);
    for (const size of [photo.length, 10, photo.length * 2]) {
      h.size = size;
      h.stream = Readable.from([photo.subarray(0, 100_000), photo.subarray(100_000)]);
      const response = await fetch(url);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('image/jpeg');
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(Buffer.from(await response.arrayBuffer()).equals(photo)).toBe(true);
    }
    expect(h.logged).not.toHaveBeenCalled();
  });

  it('fails the request, and logs it, when the store stops halfway', async () => {
    h.stream = Readable.from(
      (async function* broken() {
        yield randomBytes(200_000);
        throw new Error('the disk is gone');
      })(),
    );
    await expect(fetch(url).then((response) => response.arrayBuffer())).rejects.toThrow();
    await vi.waitFor(() => expect(h.logged).toHaveBeenCalledOnce());
  });

  it('closes the file when the reader leaves, and calls nothing an error', async () => {
    const endless = new Readable({ read() { setImmediate(() => this.push(randomBytes(65_536))); } });
    h.stream = endless;
    const reader = new AbortController();
    const response = await fetch(url, { signal: reader.signal });
    await response.body?.getReader().read();
    reader.abort();
    await vi.waitFor(() => expect(endless.destroyed).toBe(true));
    expect(h.logged).not.toHaveBeenCalled();
  });

  it('closes the file, and logs nothing, when the reader left before it was ready', async () => {
    // Closing it raises an error too, as a file that could not be opened does.
    const photo = new Readable({
      read() {
        this.push(randomBytes(65_536));
      },
      destroy(_error, done) {
        done(new Error('the disk is gone'));
      },
    });
    h.stream = photo;
    const reader = new AbortController();
    const left = new Promise<void>((resolve) => {
      server.once('request', (_req, res) => res.once('close', () => resolve()));
    });
    h.opening.mockImplementationOnce(() => {
      reader.abort();
      return left;
    });
    await expect(fetch(url, { signal: reader.signal })).rejects.toThrow();
    await vi.waitFor(() => expect(photo.destroyed).toBe(true));
    expect(h.logged).not.toHaveBeenCalled();
  });

  it('closes a hand-added person’s card, and shows none of it, when its audit row fails', async () => {
    h.owner = 'evaluationBatch';
    h.audit.mockRejectedValueOnce(new Error('no audit'));
    const card = Readable.from([randomBytes(1000)]);
    h.stream = card;
    const response = await fetch(url);
    expect(response.status).toBe(500);
    expect(card.destroyed).toBe(true);

    h.audit.mockResolvedValueOnce(undefined);
    h.stream = Readable.from([randomBytes(1000)]);
    expect((await fetch(url)).status).toBe(200);
  });
});

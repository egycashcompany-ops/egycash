// The signed download, over real HTTP and from a real file on disk: the reader gets every byte or a
// failed request, and the file is closed however the reading ends. An open file nobody reads counts
// against the process's limit until it restarts.
import { randomBytes } from 'node:crypto';
import { createReadStream, type ReadStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  open: (): unknown => null,
  mime: '',
  size: 0,
  logged: vi.fn(),
}));

vi.mock('../../infrastructure/logging/logger', () => ({
  logger: { error: h.logged, warn: vi.fn(), info: vi.fn() },
}));
vi.mock('../auth', () => ({ authContext: vi.fn(), authContextOrNull: () => null }));
vi.mock('./file.service', () => ({
  fileService: {
    openSignedStream: async () => ({
      stream: await h.open(),
      doc: { mime: h.mime, size: h.size, displayName: 'مستند', extension: '.pdf' },
    }),
  },
}));

const { streamSignedFile } = await import('./file.controller');
const { asyncHandler } = await import('../../infrastructure/http/async-handler');
const { responseCompression } = await import('../../infrastructure/http/compression');

/** More than a socket and a stream hold between them, so a reader can leave in the middle. */
const BYTES = randomBytes(32 * 1024 * 1024);

let dir = '';
let path = '';
let server: Server;
let url = '';

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'signed-file-'));
  path = join(dir, 'file');
  await writeFile(path, BYTES);
  const app = express();
  app.use(responseCompression('/api/v1'));
  app.get('/:id', (req, _res, next) => {
    Object.assign(req, { validated: { params: { id: req.params.id }, query: { e: 0, s: '' } } });
    next();
  });
  app.get('/:id', asyncHandler(streamSignedFile));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${'a'.repeat(24)}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});
beforeEach(() => {
  h.logged.mockClear();
  h.mime = 'application/pdf';
  h.size = BYTES.length;
});

/** The next download opens the real file; what it opened is handed back. */
const opens = (before: () => Promise<void> = async () => undefined): (() => ReadStream) => {
  let stream: ReadStream | null = null;
  h.open = async () => {
    await before();
    stream = createReadStream(path);
    return stream;
  };
  return () => {
    if (stream === null) throw new Error('nothing was opened');
    return stream;
  };
};

describe('a signed download', () => {
  it.each(['application/pdf', 'text/csv'])(
    'gives every byte of a %s, then closes it',
    async (mime) => {
      h.mime = mime;
      const file = opens();
      const response = await fetch(url);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(Buffer.from(await response.arrayBuffer()).equals(BYTES)).toBe(true);
      await vi.waitFor(() => expect(file().closed).toBe(true));
      expect(h.logged).not.toHaveBeenCalled();
    },
  );

  it('closes the file when the reader leaves halfway, and calls nothing an error', async () => {
    const file = opens();
    const reader = new AbortController();
    const response = await fetch(url, { signal: reader.signal });
    await response.body?.getReader().read();
    expect(file().closed).toBe(false);
    reader.abort();
    await vi.waitFor(() => expect(file().closed).toBe(true));
    expect(h.logged).not.toHaveBeenCalled();
  });

  it('closes it when the reader had left before it was opened', async () => {
    const reader = new AbortController();
    const left = new Promise<void>((resolve) => {
      server.once('request', (_req, res) => res.once('close', () => resolve()));
    });
    const file = opens(() => {
      reader.abort();
      return left;
    });
    await expect(fetch(url, { signal: reader.signal })).rejects.toThrow();
    await vi.waitFor(() => expect(file().closed).toBe(true));
    expect(h.logged).not.toHaveBeenCalled();
  });

  it('fails the request, and logs it, when the disk stops halfway', async () => {
    const file = opens();
    const body = (await fetch(url)).arrayBuffer();
    file().destroy(new Error('the disk is gone'));
    await expect(body).rejects.toThrow();
    await vi.waitFor(() => expect(h.logged).toHaveBeenCalledOnce());
  });
});

// The path a rule is matched on is the one Express ROUTED the request by — read off a real server, as
// what a hand-made address becomes is Node's and Express's to say, not this file's.
import { type AddressInfo } from 'node:net';
import { createServer, request, type Server } from 'node:http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { routedPathOf } from './auth.middleware';

let server: Server;

beforeAll(async () => {
  const app = express();
  const board = express.Router();
  board.get('*', (req, res) => void res.json({ path: routedPathOf(req) }));
  app.use('/api/v1/atm/crew-board', board);
  server = createServer(app);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
});
afterAll(() => new Promise((done) => server.close(done)));

/** The path as routed, for an address sent exactly as written; null when no route took it. */
const routed = (path: string): Promise<string | null> =>
  new Promise((done, fail) => {
    const { port } = server.address() as AddressInfo;
    const sent = request({ host: '127.0.0.1', port }, (res) => {
      let body = '';
      res.on('data', (part) => (body += String(part)));
      res.on('end', () =>
        done(res.statusCode === 200 ? (JSON.parse(body) as { path: string }).path : null),
      );
    });
    // `request` refuses some of these before they leave; the raw address is what is under test.
    (sent as unknown as { path: string }).path = path;
    sent.on('error', fail);
    sent.end();
  });

describe('routedPathOf', () => {
  it.each([
    ['/api/v1/atm/crew-board/context', '/api/v1/atm/crew-board/context'],
    ['/api/v1/atm/crew-board?date=x', '/api/v1/atm/crew-board'],
    ['/api/v1/atm/crew-board/', '/api/v1/atm/crew-board'],
    ['/api/v1/atm/crew-board/context#x', '/api/v1/atm/crew-board/context'],
    ['http://host.test/api/v1/atm/crew-board/context', '/api/v1/atm/crew-board/context'],
    ['/api/v1/atm/crew-board\\#x', '/api/v1/atm/crew-board'],
    ['http://host.test/api/v1/atm/crew-board\\#x', '/api/v1/atm/crew-board'],
  ])('%s is %s', async (address, path) => {
    expect(await routed(address)).toBe(path);
  });
});

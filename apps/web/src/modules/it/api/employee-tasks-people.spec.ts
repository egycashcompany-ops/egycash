// «مهمات الموظفين» after go-live (docs/12-planning/it-employee-tasks-design.md §13.1, §13.2) — the two
// reads of people, proven against the request that leaves the browser and the answer that comes back:
//   · the picker's answer is one object in `data`, `{ configured, items, meta }`, read whole — a page
//     reader would take the object for the items and find no `meta` beside it;
//   · a person's photo is read with the reader's token; a person without one (the route's 204) is
//     null, and a 404 reaches the photo cache as a 404 — both kept as «no photo» for the session.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ItEmployeeTaskPeoplePageDto } from '@ecms/contracts';
import { ApiError, setAccessToken } from '../../../shared/lib/api-client';
import { fetchEmployeeTaskPersonPhoto, listEmployeeTaskPeople } from './employee-tasks-api';

const asked: { url: URL; auth: string | null }[] = [];

const answer = (status: number, body: BodyInit, type: string): Response =>
  new Response(body, { status, headers: { 'Content-Type': type } });

const stub = (respond: () => Response): void => {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    asked.push({
      url: new URL(String(input)),
      auth: new Headers(init?.headers).get('Authorization'),
    });
    return Promise.resolve(respond());
  });
};

beforeEach(() => {
  asked.length = 0;
  setAccessToken('token-1');
});

afterEach(() => {
  vi.unstubAllGlobals();
  setAccessToken(null);
});

describe('the picker’s answer (§13.1)', () => {
  const page = (configured: boolean, names: string[]): ItEmployeeTaskPeoplePageDto => ({
    configured,
    items: names.map((name, i) => ({
      userId: `u-${String(i)}`,
      name: { ar: name, en: name },
      code: null,
    })),
    meta: { page: 1, pageSize: 20, totalItems: names.length, totalPages: 1 },
  });

  it('reads `configured: false` — no IT department chosen — as it is sent', async () => {
    const sent = page(false, []);
    stub(() => answer(200, JSON.stringify({ success: true, data: sent }), 'application/json'));
    await expect(listEmployeeTaskPeople('سامي')).resolves.toEqual(sent);
    expect(asked[0]?.url.pathname).toMatch(/\/it\/employee-tasks\/people$/u);
    expect(asked[0]?.url.searchParams.get('search')).toBe('سامي');
  });

  it('reads the people of a configured list with their page', async () => {
    const sent = page(true, ['سامي فؤاد', 'هالة منير']);
    stub(() => answer(200, JSON.stringify({ success: true, data: sent }), 'application/json'));
    const got = await listEmployeeTaskPeople('ا');
    expect(got.configured).toBe(true);
    expect(got.items.map((person) => person.name.ar)).toEqual(['سامي فؤاد', 'هالة منير']);
    expect(got.meta.totalItems).toBe(2);
  });
});

describe('a person’s photo (§13.2)', () => {
  it('is read from the person’s own route, with the reader’s token', async () => {
    stub(() => answer(200, new Uint8Array([137, 80, 78, 71]), 'image/png'));
    const blob = await fetchEmployeeTaskPersonPhoto('65b000000000000000000042');
    expect(blob?.size).toBe(4);
    expect(asked[0]?.url.pathname).toMatch(
      /\/it\/employee-tasks\/people\/65b000000000000000000042\/photo$/u,
    );
    expect(asked[0]?.auth).toBe('Bearer token-1');
  });

  it('answers null for a person without one — the route’s 204 — so the cache keeps «no photo»', async () => {
    stub(() => new Response(null, { status: 204 }));
    await expect(fetchEmployeeTaskPersonPhoto('65b000000000000000000042')).resolves.toBeNull();
  });

  it('fails with the 404 itself for a person the reader may not see, so the cache keeps «no photo»', async () => {
    stub(() =>
      answer(
        404,
        JSON.stringify({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } }),
        'application/json',
      ),
    );
    const failure = await fetchEmployeeTaskPersonPhoto('65b000000000000000000042').catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).status).toBe(404);
  });
});

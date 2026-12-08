// «مهمات الموظفين» — the UI→API seam, checked against the API itself, in the way
// `it-api-contract.spec.ts` checks `it-api.ts` (docs/12-planning/it-employee-tasks-design.md §7.1).
//
// A typo in a path, a wrong verb or a grant the router does not ride all typecheck, lint and render
// perfectly, and fail only when a real person presses the button. So this reads the router from
// `apps/api` and the calls from `employee-tasks-api.ts`, and asserts they agree: every path the
// client calls exists, on the verb it uses, and every route rides the grant §7.1 names. Source level
// on purpose — no database, no server, no network.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_SRC = resolve(HERE, '../../../../../api/src/modules/it');
const ROUTES_FILE = resolve(API_SRC, 'employee-tasks/employee-task.routes.ts');
const ROUTES = existsSync(ROUTES_FILE) ? readFileSync(ROUTES_FILE, 'utf8') : '';
const MANIFEST = readFileSync(resolve(API_SRC, 'it.module.ts'), 'utf8');
const CLIENT = readFileSync(resolve(HERE, 'employee-tasks-api.ts'), 'utf8');

/** The verb+path pairs the router declares, e.g. `get /:id/thread`. */
const declared = (routes: string): Set<string> => {
  const found = new Set<string>();
  for (const match of routes.matchAll(/router\.(get|post|patch|delete)\(\s*'([^']+)'/g)) {
    found.add(`${match[1]} ${match[2]}`);
  }
  return found;
};

/** One route's whole declaration, from `router.verb('path'` to its closing `);`. */
const route = (verb: string, path: string): string =>
  new RegExp(`router\\.${verb}\\(\\s*'${path.replace(/[/:]/g, '\\$&')}'[\\s\\S]*?\\);`).exec(
    ROUTES,
  )?.[0] ?? '';

/** The grants one route rides — `authorize('x')` and every key of `authorizeAny('x', 'y')`. */
const gates = (verb: string, path: string): string[] =>
  [...route(verb, path).matchAll(/authorize(?:Any)?\(([^)]*)\)/g)]
    .flatMap((m) => [...(m[1] ?? '').matchAll(/'([^']+)'/g)].flatMap((k) => (k[1] ? [k[1]] : [])))
    .sort();

const VERB: Record<string, string> = {
  get: 'get',
  getPage: 'get',
  fetchBlob: 'get',
  post: 'post',
  uploadWithProgress: 'post',
  patch: 'patch',
  del: 'delete',
};

/**
 * The verb+path pairs the client calls: every request helper whose path is `BASE` or a template on
 * it, with the ids read as the router's params and the query string left off.
 */
const called = (client: string): Set<string> => {
  const found = new Set<string>();
  const calls = client.matchAll(
    /\b(get|getPage|post|patch|del|fetchBlob|uploadWithProgress)(?:<[^>()]*>)?\(\s*(`[^`]*`|BASE\b)/g,
  );
  for (const [, helper = '', raw = ''] of calls) {
    const path =
      raw === 'BASE'
        ? '/'
        : raw
            .slice(1, -1)
            .replace(/^\$\{BASE\}/u, '')
            .replace(/\$\{buildQuery\([^)]*\)\}/gu, '')
            .replace(/\$\{id\}/gu, ':id')
            .replace(/\$\{fileId\}/gu, ':fileId')
            .replace(/\$\{userId\}/gu, ':userId');
    found.add(`${VERB[helper] ?? helper} ${path === '' ? '/' : path}`);
  }
  return found;
};

const READ = ['itEmployeeTask.assign', 'itEmployeeTask.view'];
const ASSIGN = ['itEmployeeTask.assign'];
const VIEW = ['itEmployeeTask.view'];

/** §7.1 and §13.2, route by route: the verb, the path, the grant and what validates it. */
const TABLE: readonly { verb: string; path: string; gate: string[]; schemas: string[] }[] = [
  { verb: 'get', path: '/', gate: READ, schemas: ['ListItEmployeeTasksQuerySchema'] },
  { verb: 'get', path: '/people', gate: ASSIGN, schemas: ['ListItEmployeeTaskPeopleQuerySchema'] },
  // A person's photo (§13.2) rides either key; the service answers 404 unless the caller may see them.
  {
    verb: 'get',
    path: '/people/:userId/photo',
    gate: READ,
    schemas: ['ItEmployeeTaskPersonParamSchema'],
  },
  { verb: 'get', path: '/:id', gate: READ, schemas: ['ItEmployeeTaskIdParamSchema'] },
  {
    verb: 'get',
    path: '/:id/thread',
    gate: READ,
    schemas: ['ItEmployeeTaskIdParamSchema', 'ListItEmployeeTaskThreadQuerySchema'],
  },
  {
    verb: 'get',
    path: '/:id/images/:fileId',
    gate: READ,
    schemas: ['ItEmployeeTaskFileParamSchema'],
  },
  { verb: 'post', path: '/', gate: ASSIGN, schemas: ['CreateItEmployeeTaskSchema'] },
  {
    verb: 'patch',
    path: '/:id',
    gate: ASSIGN,
    schemas: ['ItEmployeeTaskIdParamSchema', 'UpdateItEmployeeTaskSchema'],
  },
  {
    verb: 'post',
    path: '/:id/step',
    gate: VIEW,
    schemas: ['ItEmployeeTaskIdParamSchema', 'ReportItEmployeeTaskStepSchema'],
  },
  {
    verb: 'post',
    path: '/:id/confirm',
    gate: ASSIGN,
    schemas: ['ItEmployeeTaskIdParamSchema', 'ConfirmItEmployeeTaskSchema'],
  },
  {
    verb: 'post',
    path: '/:id/return',
    gate: ASSIGN,
    schemas: ['ItEmployeeTaskIdParamSchema', 'ReturnItEmployeeTaskSchema'],
  },
  {
    verb: 'post',
    path: '/:id/cancel',
    gate: ASSIGN,
    schemas: ['ItEmployeeTaskIdParamSchema', 'CancelItEmployeeTaskSchema'],
  },
  {
    verb: 'post',
    path: '/:id/comments',
    gate: READ,
    schemas: ['ItEmployeeTaskIdParamSchema', 'CreateItEmployeeTaskCommentSchema'],
  },
  {
    verb: 'post',
    path: '/:id/images',
    gate: READ,
    schemas: ['ItEmployeeTaskIdParamSchema', 'ItEmployeeTaskImageFieldsSchema'],
  },
  {
    verb: 'delete',
    path: '/:id/images/:fileId',
    gate: READ,
    schemas: ['ItEmployeeTaskFileParamSchema'],
  },
];

describe('employee tasks: the client’s calls exist on the API, each on the grant §7.1 names', () => {
  it('mounts the router the client targets', () => {
    expect(ROUTES, 'employee-tasks/employee-task.routes.ts was not found').not.toBe('');
    expect(MANIFEST).toContain("prefix: '/it/employee-tasks'");
    expect(CLIENT).toContain("const BASE = '/it/employee-tasks';");
  });

  it('serves the fourteen routes of §7.1 and the photo of §13.2, and nothing else', () => {
    expect(declared(ROUTES)).toEqual(new Set(TABLE.map((row) => `${row.verb} ${row.path}`)));
  });

  it('is called by the client on exactly those routes — none missing, none invented', () => {
    expect(called(CLIENT)).toEqual(new Set(TABLE.map((row) => `${row.verb} ${row.path}`)));
  });

  it.each(TABLE.map((row) => ({ ...row, name: `${row.verb} ${row.path}` })))(
    '$name rides its grant and validates against the contract',
    ({ verb, path, gate, schemas }) => {
      expect(route(verb, path), `${verb} ${path} is not declared`).not.toBe('');
      expect(gates(verb, path)).toEqual([...gate].sort());
      for (const schema of schemas) expect(route(verb, path), schema).toContain(schema);
    },
  );

  it('declares the literal `/people` routes before the id matcher, so neither is read as a task id', () => {
    const at = (path: string): number =>
      ROUTES.search(
        new RegExp(`router\\.(?:get|post|patch|delete)\\(\\s*'${path.replace(/[/:]/g, '\\$&')}'`),
      );
    expect(at('/people')).toBeGreaterThan(-1);
    expect(at('/people')).toBeLessThan(at('/:id'));
    expect(at('/people/:userId/photo')).toBeGreaterThan(-1);
    expect(at('/people/:userId/photo')).toBeLessThan(at('/:id'));
  });

  it('takes an image through IT’s own intake: the grant first, then one file in `file`', () => {
    const upload = route('post', '/:id/images');
    expect(upload).toContain('signedCopyUpload()');
    // The grant first, so a caller without it is refused before any byte is buffered.
    expect(upload.search(/authorize(?:Any)?\(/u)).toBeLessThan(
      upload.indexOf('signedCopyUpload()'),
    );
    expect(CLIENT).toContain("form.append('clientFileId', image.clientFileId)");
    expect(CLIENT).toContain("form.append('commentId', image.commentId)");
    expect(CLIENT).toContain("form.append('file', image.blob, image.fileName)");
  });

  it('reads an image’s bytes through the token — an <img src> would send none', () => {
    expect(CLIENT).toContain('fetchBlob(`${BASE}/${id}/images/${fileId}`)');
  });

  it('reads a person’s photo through the token too (§13.2)', () => {
    expect(CLIENT).toContain('fetchBlob(`${BASE}/people/${userId}/photo`)');
  });

  it('reads the picker’s answer whole — `configured`, `items` and `meta` in `data` (§13.1)', () => {
    // `getPage` would take `data` for the items and look for `meta` beside it: the answer is one
    // object now, `{ configured, items, meta }`.
    const people = /export const listEmployeeTaskPeople[\s\S]*?;\n/u.exec(CLIENT)?.[0] ?? '';
    expect(people).toContain('Promise<ItEmployeeTaskPeoplePageDto>');
    expect(people).toContain('get<ItEmployeeTaskPeoplePageDto>(`${BASE}/people');
    expect(people).not.toContain('getPage');
  });

  it('declares the two grants the routes ride, on the page they belong to', () => {
    expect(MANIFEST).toContain("'itEmployeeTask'");
    expect(MANIFEST).toContain("'it.employee-tasks'");
  });
});

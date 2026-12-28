// Guard: every `search` of Administrative Affairs is the module's one, `administrationSearch`. A text of a
// schema's own reaches a pattern as it was typed, and MongoDB answers a NUL or a line separator in one with
// a 500. Read two ways: in the sources, a file to come among them, so none is written beside it; and in what
// the package gives, so that no schema carries another by a longer road.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import * as contracts from '../index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
const SOURCES = readdirSync(HERE)
  .filter((name) => /^administration.*\.ts$/u.test(name) && !name.endsWith('.spec.ts'))
  .map((name) => [name, stripComments(readFileSync(join(HERE, name), 'utf8'))] as const);

/** Each schema of the module that takes a search, by its name, with the search it takes. */
const SEARCHED = Object.entries(contracts).flatMap(([name, schema]) => {
  if (!name.includes('Administration') || !(schema instanceof z.ZodObject)) return [];
  const search = (schema.shape as Record<string, z.ZodType>).search;
  return search === undefined ? [] : [[name, search] as const];
});

describe('the searches of Administrative Affairs', () => {
  it('are each declared by the one schema, with their bound and nothing after it', () => {
    const declared = SOURCES.flatMap(([name, source]) =>
      [...source.matchAll(/\bsearch\??:\s*([^\n]*)/gu)].map((found) => `${name} ${found[1] ?? ''}`),
    );
    expect(declared.length).toBeGreaterThan(0);
    for (const one of declared) {
      expect(one).toMatch(/^administration[a-z-]*\.ts administrationSearch\((?:100|200)\),$/u);
    }
  });

  it('read as it does in every query the package gives', () => {
    // The seventeen there were when this was written, or more.
    expect(SEARCHED.length).toBeGreaterThanOrEqual(17);
    for (const [name, search] of SEARCHED) {
      expect(search.parse('\u0000قلم\u2028\u2029أزرق\u0085'), name).toBe('قلم أزرق');
      expect(search.parse('\u2028'), name).toBe('');
      expect(search.parse(undefined), name).toBeUndefined();
    }
  });

  it('keep the bounds they had: 100 for the people and the requests, 200 for the others', () => {
    const takes = (length: number): string[] =>
      SEARCHED.filter(([, search]) => search.safeParse('x'.repeat(length)).success).map(
        ([name]) => name,
      );
    const all = SEARCHED.map(([name]) => name);
    expect(takes(100)).toEqual(all);
    expect(all.filter((name) => !takes(101).includes(name)).sort()).toEqual([
      'AdministrationPurchaseRequestSummaryQuerySchema',
      'ListAdministrationPeopleQuerySchema',
      'ListAdministrationPurchaseRequestsQuerySchema',
    ]);
    expect(takes(200)).toEqual(takes(101));
    expect(takes(201)).toEqual([]);
  });
});

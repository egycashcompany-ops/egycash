// Typed text reaches Mongo as text, never as a pattern (DB review 2026-12, DB-8).
//
// Four list searches handed `search` straight to `$regex`: the ATM machine list, «المواقف الأمنية»
// and both gate logs. «(», «[» or «*» made mongod refuse the pattern and the list answered 500,
// «.*» listed every row, «Mall (East)» found «Mall East» and not itself, and a crafted pattern
// could hold the primary's CPU over every row the reader can see. Every other search already
// escaped its text (`catalog-search.ts` had been fixed for this very bug), but nothing held the
// next filter to it.
//
// Source-reading, like the other guards: a `$regex`, a `$regexMatch` `regex` or a `new RegExp(`
// whose value is a bare name or property (not a call to an escaper, a template or a literal) must
// be one this file names, each read by hand.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const sources = (dir: string, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sources(path, out);
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) out.push(path);
  }
  return out;
};

const NAME = String.raw`[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)*`;
const BARE = new RegExp(
  String.raw`(?:\$regex|\bregex):\s*(${NAME})\s*[,}]|new RegExp\(\s*(${NAME})\s*[,)]`,
  'g',
);
const PATTERN_SITE = /\$regex:|new RegExp\(/;

/** `<file> <name>` → why that bare value is not typed text. */
const KNOWN: Readonly<Record<string, string>> = {
  'modules/fleet/catalogs/catalog-english.ts ARABIC_LETTER_SOURCE': 'a constant character class',
  'modules/fleet/fleet.migration.ts ARABIC_LETTER_SOURCE': 'the same constant',
  'modules/it/fingerprint-fleet/fleet.service.ts escaped':
    'the search, escaped where it is declared',
  'modules/compliance/negative-lists/entry-rules.ts word':
    'one word of the search, letters and digits alone (`complianceSearchWords`)',
  'modules/compliance/negative-lists/entry-rules.ts masked':
    'built from eight digits of a number checked to be digits (`maskedIdPattern`)',
};

const scan = (): { sites: number; bare: { at: string; key: string }[] } => {
  let sites = 0;
  const bare: { at: string; key: string }[] = [];
  for (const file of sources(SRC)) {
    const where = relative(SRC, file).split('\\').join('/');
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        const code = line.replace(/\/\/.*$/, '');
        if (/^\s*\*/.test(code)) return;
        if (PATTERN_SITE.test(code)) sites += 1;
        for (const m of code.matchAll(BARE)) {
          bare.push({ at: `${where}:${String(index + 1)}`, key: `${where} ${m[1] ?? m[2] ?? ''}` });
        }
      });
  }
  return { sites, bare };
};

describe('typed text reaches $regex as text', () => {
  const { sites, bare } = scan();

  it('finds the patterns at all — a scan that matches nothing would pass silently', () => {
    expect(sites).toBeGreaterThan(100);
  });

  it('hands no bare value to a pattern unless this file names it', () => {
    expect(bare.filter((b) => KNOWN[b.key] === undefined).map((b) => b.at)).toEqual([]);
  });

  it('names nothing that is no longer there', () => {
    const seen = new Set(bare.map((b) => b.key));
    expect(Object.keys(KNOWN).filter((key) => !seen.has(key))).toEqual([]);
  });
});

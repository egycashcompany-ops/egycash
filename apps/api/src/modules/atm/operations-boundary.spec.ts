// The ATM → Operations boundary (docs/12-planning/atm-crew-board.md §8.3, §2.3), pinned by its
// SOURCE: «قبل الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه برضو» — the ATM crew board reads
// Operations' catalogs («المناطق», «القطاعات», «أنواع التشغيل») and the direction store rule, and
// nothing else of Operations: no crew row, no setting, no service that writes. Read as text, so this
// spec imports nothing of either module.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(join(__dirname, 'operations-boundary.ts'), 'utf8');
const specifiers = [...source.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1] ?? '');

/** The Operations files and folders the boundary may read. */
const ALLOWED = [
  /^\.\.\/operations\/areas\/[\w.-]+$/,
  /^\.\.\/operations\/sectors\/[\w.-]+$/,
  /^\.\.\/operations\/shift-types\/[\w.-]+$/,
  /^\.\.\/operations\/operations\.mappers$/,
  /^\.\.\/operations\/crew\/crew-direction$/,
];

describe('atm/operations-boundary.ts', () => {
  it('imports only the areas, sectors and shift-types folders, the mappers and the direction rule', () => {
    const operations = specifiers.filter((s) => s.startsWith('../operations/'));
    expect(operations.length).toBeGreaterThan(0);
    expect(operations.filter((s) => !ALLOWED.some((rule) => rule.test(s)))).toEqual([]);
  });

  it('reaches nothing else of another module or of ATM itself', () => {
    const others = specifiers.filter(
      (s) => !s.startsWith('../operations/') && s !== '@ecms/contracts',
    );
    expect(others).toEqual([]);
  });

  it('exports read functions only — no repository and no service', () => {
    expect(source).not.toMatch(/export\s*\{[^}]*Repository[^}]*\}/);
    expect(source).not.toMatch(/export\s*\{[^}]*Service[^}]*\}/);
    expect(source).not.toMatch(/export\s+\*/);
  });

  it('re-exports the CIT direction rule itself, never a copy', () => {
    expect(source).toMatch(
      /export\s*\{\s*directionResolver[^}]*\}\s*from\s*'\.\.\/operations\/crew\/crew-direction'/,
    );
  });
});

// §22's "as built" anchors stay inside the code they cite (docs/12-planning/atm-crew-board.md §22.17,
// and S14.2's "As built" note in §22.12) — the code review of §22, 2026-12-09. Since revision 6's
// review (2026-12-14), the anchors into the body of §22.17's row for it and of S14.4's note land on
// the code their sentences name.
//
// The governing rule: "Back claims with file:line". §22.17 reads §22 against the built code, and its
// table cited `standing-crew.routes.ts:139-158` and `standing-crew-snapshot.ts:180-204` (S14.2's note,
// `standing-crew-snapshot.ts:180-192`) — lines past the end of 38- and 58-line files, which backed
// nothing. These two passages anchor "the branch as it now stands", so every anchor in them must at
// least name lines its file has. (Elsewhere §22 anchors an older commit, `9cf720bb`, and is not read.)
//
// How an anchor is read — a backticked `file:lines`, `lines` being `N` or `N-M`, comma-separated:
//   · a file with a `/` is from the repository's root;
//   · a bare name is in the folder of the last path written out in the same table row or note, else
//     the one file of that name in `apps/`, `packages/` or `scripts/` (two or more: the doc must
//     write the path out — the spec says which);
//   · a bare `:lines` is in the file named last — or written out last with no lines, as a path from
//     the repository's root.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../../');
const DOC = readFileSync(join(ROOT, 'docs/12-planning/atm-crew-board.md'), 'utf8').split('\n');

const SKIP = new Set(['node_modules', 'dist', 'build', 'coverage', '.turbo']);
const byName = new Map<string, string[]>();
const walk = (dir: string): void => {
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) walk(rel);
    else byName.set(entry.name, [...(byName.get(entry.name) ?? []), rel]);
  }
};
for (const top of ['apps', 'packages', 'scripts']) walk(top);

const isFile = (rel: string): boolean => {
  try {
    return statSync(join(ROOT, rel)).isFile();
  } catch {
    return false;
  }
};
const lineCount = (rel: string): number => {
  const text = readFileSync(join(ROOT, rel), 'utf8');
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
};

/** The doc's lines from the heading `starts` matches up to (not including) the line `ends` matches. */
const passage = (starts: RegExp, ends: RegExp): { at: number; lines: string[] } => {
  const at = DOC.findIndex((line) => starts.test(line));
  expect(at, String(starts)).toBeGreaterThan(-1);
  const after = DOC.slice(at + 1).findIndex((line) => ends.test(line));
  return { at: at + 1, lines: DOC.slice(at, after === -1 ? undefined : at + 1 + after) };
};

interface Anchor {
  line: number;
  file: string;
  lines: string;
}

/** Every anchor of a passage, each resolved to a file (or to a reason it could not be). */
const anchorsOf = (from: { at: number; lines: string[] }): Anchor[] => {
  const found: Anchor[] = [];
  let written: string | null = null;
  let current: string | null = null;
  from.lines.forEach((text, index) => {
    const line = from.at + index;
    if (text.startsWith('|')) {
      written = null;
      current = null;
    }
    for (const [, span = ''] of text.matchAll(/`([^`]+)`/g)) {
      const named = /^([\w./-]+\.(?:ts|tsx|mjs|json)):(\d[\d, -]*)$/.exec(span);
      const bare = /^:(\d[\d, -]*)$/.exec(span);
      // A path written out with no lines: the file the bare anchors after it are in.
      const path = /^((?:apps|packages|scripts)\/[\w./-]+\.(?:ts|tsx|mjs|json))$/.exec(span);
      if (path !== null) {
        written = path[1] ?? null;
        current = written;
      } else if (named !== null) {
        const [, name = '', lines = ''] = named;
        let file: string;
        if (name.includes('/')) {
          file = name;
          written = name;
        } else {
          const near: string | null = written === null ? null : join(dirname(written), name);
          const all = byName.get(name) ?? [];
          file =
            near !== null && isFile(near)
              ? near
              : all.length === 1
                ? (all[0] ?? '')
                : `${name} (${all.length} files of that name — write its path out)`;
        }
        current = file;
        found.push({ line, file, lines });
      } else if (bare !== null && current !== null) {
        found.push({ line, file: current, lines: bare[1] ?? '' });
      }
    }
  });
  return found;
};

/** What is wrong with an anchor, or null. */
const wrong = (anchor: Anchor): string | null => {
  if (!isFile(anchor.file)) return `doc line ${anchor.line}: ${anchor.file} is not a file`;
  const count = lineCount(anchor.file);
  for (const range of anchor.lines.split(/,\s*/)) {
    const [first = NaN, last = first] = range.split('-').map(Number);
    if (!(first >= 1 && last >= first && last <= count)) {
      return `doc line ${anchor.line}: ${anchor.file}:${range} — the file has ${count} lines`;
    }
  }
  return null;
};

/** The text of an anchor's lines (its first range). */
const textOf = (anchor: Anchor): string => {
  const [range = ''] = anchor.lines.split(/,\s*/);
  const [first = NaN, last = first] = range.split('-').map(Number);
  return readFileSync(join(ROOT, anchor.file), 'utf8')
    .split('\n')
    .slice(first - 1, last)
    .join('\n');
};

/** Each anchor in order lands on lines that hold what the passage names there. */
const landsOn = (
  anchors: readonly Anchor[],
  named: readonly (readonly [string, string])[],
): void => {
  expect(anchors.map((anchor) => `${anchor.file.split('/').pop()}:${anchor.lines}`)).toHaveLength(
    named.length,
  );
  anchors.forEach((anchor, index) => {
    const [file = '', holds = ''] = named[index] ?? [];
    expect(anchor.file, `doc line ${anchor.line}`).toMatch(new RegExp(`/${file}$`, 'u'));
    expect(textOf(anchor), `doc line ${anchor.line}: ${file}:${anchor.lines}`).toContain(holds);
  });
};

const BODY = 'AtmCrewPlanBody.tsx';
const BOARD = 'AtmCrewBoardPage.tsx';

describe('§22 "as built" anchors (the code review of §22)', () => {
  it('§22.17: every anchor names lines its file has', () => {
    const anchors = anchorsOf(passage(/^### 22\.17 /, /^#{1,3} /));
    expect(anchors.length).toBeGreaterThan(25);
    expect(anchors.map(wrong).filter((problem) => problem !== null)).toEqual([]);
  });

  // Revision 6's review (2026-12-14): its fix moved the body's lines by 8 to 17 and two of S14.4's
  // eleven anchors were moved with them; the other nine pointed at unrelated code, which "names lines
  // its file has" cannot see. These two passages say they cite the code now on the branch, so each
  // anchor into the body (and the board page) must land on what its sentence names.
  it('S14.4’s "As built" note: every anchor lands on the code its sentence names', () => {
    const slice = passage(/^#### S14\.4 /, /^#### /);
    const note = slice.lines.findIndex((line) => line.startsWith('- **As built'));
    expect(note).toBeGreaterThan(-1);
    landsOn(anchorsOf({ at: slice.at + note, lines: slice.lines.slice(note) }), [
      [BODY, 'peopleSource: AtmCrewPeopleSource | null;'],
      [BODY, 'const rosterReady = identity !== null;'],
      [BODY, 'if (!canSave || saving || branch.id === null || identity === null) return;'],
      [BOARD, 'error: context.isError ? context.error : null,'],
      [BODY, ".sort((a, b) => a.localeCompare(b, 'ar'))"],
      [BODY, 'const [saving, setSaving] = useState(false);'],
      [BODY, 'const useBrowserLayoutEffect ='],
      [BODY, 'useBrowserLayoutEffect(() => {'],
      [BOARD, "throw new Error('No board to save')"],
      [BODY, "export const WORD_ACT = 'max-[819px]:h-11';"],
      [BODY, '{top && vanless !== null ? ('],
      [BODY, 'vanless !== null &&'],
      [BODY, 'data-atm-crew-notice="unidentified"'],
    ]);
  });

  it('§22.17’s row for the body: every anchor lands on the code it names', () => {
    const slice = passage(/^### 22\.17 /, /^#{1,3} /);
    const row = slice.lines.findIndex((line) => line.startsWith('| The body (SC-26) |'));
    expect(row).toBeGreaterThan(-1);
    landsOn(anchorsOf({ at: slice.at + row, lines: slice.lines.slice(row, row + 1) }), [
      [BODY, 'export interface AtmCrewPlanBodyProps {'],
      [BODY, 'The row as the bin reads it.'],
      [BODY, 'const canSave ='],
      [BODY, 'if (!canSave || saving || branch.id === null || identity === null) return;'],
      [BODY, "t('atm.crew.standing.keepHint')"],
      [BODY, 'data-van-workshop="true"'],
      [BODY, 'data-workshop-legend="true"'],
      [BODY, 'data-atm-crew-notice="unidentified"'],
    ]);
  });

  it('S14.2’s "As built" note: every anchor names lines its file has', () => {
    const slice = passage(/^#### S14\.2 /, /^#### /);
    const note = slice.lines.findIndex((line) => line.startsWith('- **As built'));
    expect(note).toBeGreaterThan(-1);
    const anchors = anchorsOf({ at: slice.at + note, lines: slice.lines.slice(note) });
    expect(anchors.length).toBeGreaterThan(5);
    expect(anchors.map(wrong).filter((problem) => problem !== null)).toEqual([]);
  });
});

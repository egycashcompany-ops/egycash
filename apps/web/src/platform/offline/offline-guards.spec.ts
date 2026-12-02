// The offline mode's source guards (offline-mode design §6, "Guards"): read as source, over every
// file of `apps/web/src` but the specs, with comments taken out. The comments are found by
// TypeScript's own parser, so a `/*` or `//` inside a string, a template, a regular expression,
// JSX text or another comment never hides the code after it.
//
// - `indexedDB` is named only in `shared/lib/idb.ts`, the app's one door to IndexedDB (§3.5);
// - the string `ecms-offline` appears only under `platform/offline/`: only the copy's own code
//   touches its database (and, from S3a.3, its broadcast channel and its locks);
// - nothing under `platform/offline/` imports a path containing `/modules/`: the platform knows no
//   module, and each module registers into it (§3.1);
// - `platform/offline/test-fakes.ts` is imported by specs only (§6, web test infrastructure).
//
// The punch isolation guard (`modules/hr/attendance/mobile/` never imports `send-queue`) joins
// these with the send queue (S4).
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../../', import.meta.url));

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name) ? [path] : [];
  });

/**
 * Where a file's text is a literal, not code: its strings, templates (each part between two
 * `${…}`), regular expressions and JSX text, as TypeScript parses them. A comment can only be
 * outside them.
 */
const literalSpans = (source: ts.SourceFile): Array<[number, number]> => {
  const spans: Array<[number, number]> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) {
      spans.push([node.pos, node.end]);
    } else if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isRegularExpressionLiteral(node)
    ) {
      spans.push([node.getStart(source), node.end]);
    } else {
      ts.forEachChild(node, visit);
    }
  };
  visit(source);
  return spans.sort(([a], [b]) => a - b);
};

/** Where the next comment starts in `text` between `from` and `to`, or -1. */
const nextComment = (text: string, from: number, to: number): number => {
  for (let at = text.indexOf('/', from); at !== -1 && at < to; at = text.indexOf('/', at + 1)) {
    const after = text[at + 1];
    if (after === '/' || after === '*') return at;
  }
  return -1;
};

/** `text`, a file named `fileName`, with its comments taken out and everything else as written. */
const stripComments = (text: string, fileName: string): string => {
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    false,
    fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const spans = literalSpans(source);
  const parts: string[] = [];
  let at = 0;
  let span = 0;
  while (at < text.length) {
    const literal = spans[span];
    if (literal !== undefined && literal[0] <= at) {
      parts.push(text.slice(at, literal[1]));
      at = Math.max(at, literal[1]);
      span += 1;
      continue;
    }
    const limit = literal?.[0] ?? text.length;
    const comment = nextComment(text, at, limit);
    if (comment === -1) {
      parts.push(text.slice(at, limit));
      at = limit;
    } else if (text[comment + 1] === '/') {
      parts.push(text.slice(at, comment));
      const end = text.indexOf('\n', comment);
      at = end === -1 ? text.length : end;
    } else {
      parts.push(text.slice(at, comment));
      const end = text.indexOf('*/', comment + 2);
      const stop = end === -1 ? text.length : end + 2;
      // Its line breaks stay, so the code after it keeps its lines.
      parts.push(text.slice(comment, stop).replace(/[^\n]/g, ''));
      at = stop;
    }
  }
  return parts.join('');
};

/** The code of the file at `path`, its comments taken out. */
const code = (path: string): string => stripComments(readFileSync(path, 'utf8'), path);

const FILES = sources(SRC).map((path) => ({
  path: relative(SRC, path).split('\\').join('/'),
  code: code(path),
}));

/** Every module specifier a file imports: static, side-effect and dynamic. */
const importsOf = (source: string): string[] =>
  [...source.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g)].flatMap(
    (match) => (match[1] === undefined ? [] : [match[1]]),
  );

describe('the offline guards', () => {
  it('reads the whole source tree', () => {
    expect(FILES.length).toBeGreaterThan(500);
    expect(FILES.map((file) => file.path)).toContain('shared/lib/idb.ts');
    expect(FILES.map((file) => file.path)).toContain('platform/offline/persist.ts');
  });

  it('names indexedDB only in shared/lib/idb.ts', () => {
    const naming = FILES.filter((file) => /\bindexedDB\b/.test(file.code)).map((file) => file.path);
    expect(naming).toEqual(['shared/lib/idb.ts']);
  });

  it('names the ecms-offline database only under platform/offline/', () => {
    const naming = FILES.filter((file) => file.code.includes('ecms-offline')).map(
      (file) => file.path,
    );
    expect(naming.length).toBeGreaterThan(0);
    expect(naming.filter((path) => !path.startsWith('platform/offline/'))).toEqual([]);
  });

  it('imports no module from platform/offline/', () => {
    const crossing = FILES.filter((file) => file.path.startsWith('platform/offline/')).flatMap(
      (file) =>
        importsOf(file.code)
          .filter((specifier) => specifier.includes('/modules/'))
          .map((specifier) => `${file.path} → ${specifier}`),
    );
    expect(crossing).toEqual([]);
  });

  it('lets only specs import test-fakes.ts', () => {
    const importing = FILES.filter((file) =>
      importsOf(file.code).some((specifier) => /(^|\/)test-fakes(\.ts)?$/.test(specifier)),
    ).map((file) => file.path);
    expect(importing).toEqual([]);
  });

  it('takes out the comments, and only them, wherever a /* or a // stands', () => {
    const sample = [
      '// A line comment that names `modules/*/offline.ts`.',
      "import { a } from './a';",
      "const path = '/notifications/*'; const url = 'https://example.com/x';",
      'const pattern = /\\/\\*/g; const text = `/* ${a} //`;',
      '/* A block',
      '   comment. */ const b = indexedDB;',
      'const c = 1; // A trailing comment.',
    ].join('\n');
    const stripped = stripComments(sample, 'sample.ts');
    for (const gone of ['A line comment', 'A block', 'comment.', 'A trailing comment']) {
      expect(stripped).not.toContain(gone);
    }
    for (const kept of [
      "import { a } from './a';",
      "'/notifications/*'",
      "'https://example.com/x'",
      '/\\/\\*/g',
      '`/* ${a} //`',
      'const b = indexedDB;',
      'const c = 1;',
    ]) {
      expect(stripped).toContain(kept);
    }
    expect(importsOf(stripped)).toEqual(['./a']);
    expect(stripped.split('\n')).toHaveLength(7);
  });

  it('takes out a JSX comment, and keeps JSX text and attributes as written', () => {
    const sample = [
      'export const A = () => (',
      '  <>',
      '    <Route path="/x/*" element={<p>it\'s /* not a comment</p>} />',
      '    {/* A JSX comment. */}',
      "    <p>{String(indexedDB) + 'ecms-offline'}</p>",
      '  </>',
      ');',
    ].join('\n');
    const stripped = stripComments(sample, 'sample.tsx');
    expect(stripped).not.toContain('A JSX comment');
    expect(stripped).toContain('<Route path="/x/*" element={<p>it\'s /* not a comment</p>} />');
    expect(stripped).toContain("<p>{String(indexedDB) + 'ecms-offline'}</p>");
  });

  it('finds an import of each kind it looks for', () => {
    expect(
      importsOf(
        "import { a } from './a';\nimport './b';\nconst c = () => import('../c');\nexport { d } from \"./d\";",
      ),
    ).toEqual(['./a', './b', '../c', './d']);
  });
});

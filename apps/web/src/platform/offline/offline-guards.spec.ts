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
// - From S3a.4 (§3.8): the copy's database is deleted in one place, `wipe.ts` (`wipeDeviceCopy`,
//   OM4's one wipe), and the wipe report's key is named there only; the inactivity guard and the
//   auth loss never wipe (they keep the copy, §8 Q1): neither names the wipe, the sign-out with
//   the copy (`endSessionAndCopy`) or the account switch (`confirmAccountSwitch`).
// - From S3a.4 (§3.3, §3.4): a passkey sign-in is posted only through `passkeys.ts`, from the
//   sign-in hook (`passkeyAssertion` takes `prf` out before anything is posted); a PRF result becomes a
//   key only in the copy's own code; a grant is issued only by the enrolment (`enrol.ts`); and the
//   offer and the Security section are mounted only on their two pages, each behind the server's
//   switch (`me.offlineEnabled`).
//
// - From S4 (§3.10), the punch isolation guard: nothing under `modules/hr/attendance/mobile/`
//   imports a path containing `send-queue`, so a check-in can never be queued for later (its time is
//   the server's). The punch card opens the regularization dialog, which is outside that folder.
// - From S3b (§3.4, §3.5): a PIN becomes a key only in the copy's own code (`kekFromPin` is named
//   only under `platform/offline/`), and PBKDF2 is named in `copy-crypto.ts` alone, whose raw bits
//   (`pbkdf2`, exported for RFC 7914's vector) no other file reads.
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

  it('deletes and empties the copy’s database in one place: the wipe', () => {
    for (const name of ['deleteCopyDatabase', 'clearCopy']) {
      const using = FILES.filter(
        (file) =>
          file.path !== 'platform/offline/copy-store.ts' &&
          new RegExp(`\\b${name}\\b`).test(file.code),
      ).map((file) => file.path);
      expect(using, name).toEqual(['platform/offline/wipe.ts']);
    }
  });

  it('names the wipe report’s key in wipe.ts only', () => {
    const naming = FILES.filter((file) => file.code.includes('ecms.offlineWipeReport')).map(
      (file) => file.path,
    );
    expect(naming).toEqual(['platform/offline/wipe.ts']);
  });

  it('never wipes from the inactivity guard or the auth loss: they keep the copy', () => {
    const wiping = FILES.filter((file) =>
      ['platform/auth/IdleSessionGuard.tsx', 'main.tsx'].includes(file.path),
    );
    expect(wiping).toHaveLength(2);
    for (const file of wiping) {
      // The wipe itself, and each way to it: the sign-out with the copy (`useSignOut.ts`, which
      // only the hook's own `signOut` calls) and the account switch.
      expect(file.code).not.toMatch(
        /\bwipeDeviceCopy\b|\bendSessionAndCopy\b|\bconfirmAccountSwitch\b|\/offline\/wipe'/,
      );
    }
  });

  it('posts a passkey sign-in only through passkeys.ts, whose answer has prf taken out', () => {
    // The sign-in's verify is sent from one function, and that function is called only by the
    // sign-in hook, with the answer `passkeyAssertion` stripped (`passkeys.spec.tsx` reads how).
    // Defined in api.ts, and named nowhere but passkeys.ts.
    const posting = FILES.filter((file) =>
      /\bpasskeyAuthenticationVerifyRequest\b/.test(file.code),
    ).map((file) => file.path);
    expect(posting.sort()).toEqual(['platform/auth/api.ts', 'platform/auth/passkeys.ts']);
    const verifying = FILES.filter((file) => /\bverifyPasskeyAssertion\s*\(/.test(file.code)).map(
      (file) => file.path,
    );
    // Called by the sign-in hook alone (defined in passkeys.ts as an arrow, so not a call there).
    expect(verifying).toEqual(['platform/auth/PasskeySignIn.tsx']);
  });

  it('turns a PRF result into a key only in the copy’s own code', () => {
    const deriving = FILES.filter((file) => /\bkekFromPrf\b/.test(file.code)).map(
      (file) => file.path,
    );
    expect(deriving.length).toBeGreaterThan(0);
    expect(deriving.filter((path) => !path.startsWith('platform/offline/'))).toEqual([]);
  });

  it('turns a PIN into a key only in the copy’s own code, and names PBKDF2 in copy-crypto.ts alone (S3b)', () => {
    const deriving = FILES.filter((file) => /\bkekFromPin\b/.test(file.code)).map(
      (file) => file.path,
    );
    expect(deriving).toContain('platform/offline/copy-crypto.ts');
    expect(deriving.filter((path) => !path.startsWith('platform/offline/'))).toEqual([]);
    // WebCrypto reads an algorithm's name in any case, so any case counts; the names of the probe,
    // of the header's count and of `pin.ts`'s cost constants are not the algorithm's.
    const naming = FILES.filter((file) =>
      /PBKDF2/i.test(file.code.replace(/pbkdf2Probe|pbkdf2Iterations|PIN_PBKDF2_\w+/g, '')),
    ).map((file) => file.path);
    expect(naming).toEqual(['platform/offline/copy-crypto.ts']);
    // The raw bits, exported for the published vector, are read by no other file.
    const bits = FILES.filter((file) => /\bpbkdf2\b/.test(file.code)).map((file) => file.path);
    expect(bits).toEqual(['platform/offline/copy-crypto.ts']);
  });

  it('issues a grant only from the enrolment', () => {
    const issuing = FILES.filter((file) => /\bissueOfflineGrant\b/.test(file.code)).map(
      (file) => file.path,
    );
    expect(issuing.sort()).toEqual(['platform/offline/enrol.ts', 'platform/offline/grant-api.ts']);
  });

  it('mounts the offer and the section on their two pages only, each behind the switch', () => {
    const mounts = {
      OfflineEnrolCard: ['platform/home/WelcomePage.tsx', 'platform/offline/OfflineEnrolCard.tsx'],
      OfflineSecuritySection: [
        'platform/account/SecurityPage.tsx',
        'platform/offline/OfflineSecuritySection.tsx',
      ],
    };
    for (const [name, where] of Object.entries(mounts)) {
      const naming = FILES.filter((file) => new RegExp(`\\b${name}\\b`).test(file.code)).map(
        (file) => file.path,
      );
      expect(naming.sort(), name).toEqual([...where].sort());
      const own = FILES.find((file) => file.path === where[1]);
      // The exported component draws nothing unless the server's switch is on for a live session.
      expect(own?.code, name).toMatch(
        new RegExp(
          `export const ${name} = \\(\\): JSX\\.Element \\| null => \\{[\\s\\S]*?state\\.auth\\.status === 'signedIn'[\\s\\S]*?if \\(me\\?\\.offlineEnabled !== true\\) return null;`,
        ),
      );
    }
  });

  it('never queues a check-in: the phone punch imports nothing of the send queue (S4)', () => {
    const punch = FILES.filter((file) => file.path.startsWith('modules/hr/attendance/mobile/'));
    expect(punch.map((file) => file.path)).toContain(
      'modules/hr/attendance/mobile/components/MobilePunchCard.tsx',
    );
    const queueing = punch.flatMap((file) =>
      importsOf(file.code)
        .filter((specifier) => specifier.includes('send-queue'))
        .map((specifier) => `${file.path} → ${specifier}`),
    );
    expect(queueing).toEqual([]);
    // And the queue is there to be refused: the dialog the card opens is the one that imports it.
    expect(
      importsOf(
        FILES.find(
          (file) => file.path === 'modules/hr/attendance/components/RegularizationDialog.tsx',
        )?.code ?? '',
      ).some((specifier) => specifier.includes('send-queue')),
    ).toBe(true);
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

// The secrets and personal-data guard — asserted here so a rule that stops seeing what it exists
// for fails `npm run test -w apps/web`, not only a pull request nobody planted a value in.
//
// The rules live in `scripts/check-secrets.mjs`, which CI runs over the tree and, on a pull
// request, over every commit and commit message. They are NOT duplicated here.
//
// THIS FILE HOLDS NO VALUE THAT LOOKS REAL. Every positive case is BUILT when the test runs — a
// card number from a counter and its Luhn digit, a mobile from its parts — so the guard's own spec
// never becomes the thing the guard finds, and nothing here resembles anybody's number. The
// literals that do appear are the reserved synthetic shapes, which the guard must leave alone.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import {
  ALLOWLIST_PATH,
  DENIED_BLOBS,
  RESERVED_PIN,
  blobId,
  findPersonalData,
  formatFinding,
  groupedNumbers,
  isReservedCard,
  isReservedMobile,
  isReservedNationalId,
  isReservedSim,
  luhnValid,
  maskDigits,
  normaliseDigits,
  parseAllowlist,
  pathFindings,
  scanRange,
  scanTree,
} from '../../../../../scripts/check-secrets.mjs';

// ── Built at run time ─────────────────────────────────────────────────────────────────────────────

/** `count` digits from a simple counter, never a sequence anybody owns. */
const digitsFrom = (seed: number, count: number): string =>
  Array.from({ length: count }, (_, i) => String((seed + i * 7) % 10)).join('');

/** The body plus the digit that makes it pass the Luhn check. */
const withLuhn = (body: string): string => {
  for (let check = 0; check <= 9; check += 1) {
    if (luhnValid(`${body}${String(check)}`)) return `${body}${String(check)}`;
  }
  throw new Error('unreachable: one check digit always completes a Luhn number');
};

/** The same digits in Arabic-Indic form, as a sheet typed on an Arabic keyboard writes them. */
const arabicIndic = (digits: string): string =>
  digits.replace(/\d/g, (d) => String.fromCodePoint(0x0660 + Number(d)));

/** A Luhn-valid 16-digit card number outside the reserved shape. */
const plantedCard = withLuhn(`5${digitsFrom(3, 14)}`);
/** A 4-digit PIN that is not the reserved one. */
const plantedPin = String(4000 + 2 * 137);
/** An Egyptian mobile outside the reserved range: 012 + eight digits from the counter. */
const plantedMobile = `012${digitsFrom(5, 8)}`;
/** A national ID the validator accepts: 2 · 1985-06-15 · Giza (21) · serial · check digit. */
const plantedNationalId = `2${'85'}${'06'}${'15'}21${digitsFrom(1, 5)}`;
/** A 19-digit ICCID outside the reserved shape. */
const plantedSim = `8920${digitsFrom(2, 15)}`;

const rulesIn = (text: string): string[] => findPersonalData(text).map((hit) => hit.rule);

describe('the planted values are what they claim to be', () => {
  it('builds each positive in its real shape and outside its reserved one', () => {
    expect(plantedCard).toHaveLength(16);
    expect(luhnValid(plantedCard)).toBe(true);
    expect(isReservedCard(plantedCard)).toBe(false);
    expect(plantedPin).toMatch(/^\d{4}$/);
    expect(plantedPin).not.toBe(RESERVED_PIN);
    expect(plantedMobile).toMatch(/^01[0125]\d{8}$/);
    expect(isReservedMobile(plantedMobile)).toBe(false);
    expect(plantedNationalId).toHaveLength(14);
    expect(isReservedNationalId(plantedNationalId)).toBe(false);
    expect(plantedSim).toHaveLength(19);
    expect(isReservedSim(plantedSim)).toBe(false);
  });
});

describe('content rules — after the digits are normalised', () => {
  it('reads Arabic-Indic and Persian digits, and drops the separators typed inside a number', () => {
    expect(normaliseDigits(arabicIndic('0123'))).toBe('0123');
    expect(normaliseDigits('۴۵')).toBe('45');
    expect(normaliseDigits('010 0000-0012')).toBe('01000000012');
    // A date keeps its dashes, so two dates side by side never read as one long number.
    expect(normaliseDigits('2026-10-04 2026-10-05')).not.toMatch(/\d{9,}/);
  });

  it('finds a planted card number, plain, grouped and in Arabic-Indic digits', () => {
    const grouped = plantedCard.replace(/(\d{4})(?=\d)/g, '$1 ');
    expect(rulesIn(`card: ${plantedCard}`)).toEqual(['card-number']);
    expect(rulesIn(`«${grouped}»`)).toEqual(['card-number']);
    expect(rulesIn(`الكارت ${arabicIndic(plantedCard)}`)).toEqual(['card-number']);
    // As a file name inside a path too.
    expect(rulesIn(`photos/${plantedCard}.jpg`)).toEqual(['card-number']);
    // A Luhn-valid card fails the tree; one that fails Luhn is judged only when a change adds it.
    expect(findPersonalData(plantedCard)[0]?.tree).toBe(true);
    const notLuhn = `${plantedCard.slice(0, 15)}${String((Number(plantedCard[15]) + 1) % 10)}`;
    expect(findPersonalData(notLuhn)[0]).toMatchObject({ rule: 'card-number', tree: false });
  });

  it('finds a PIN field, in code, in JSON, camel-cased and in Arabic prose', () => {
    expect(rulesIn(`password: '${plantedPin}'`)).toEqual(['pin-field']);
    expect(rulesIn(`{ "password": "${plantedPin}" }`)).toEqual(['pin-field']);
    expect(rulesIn(`const fuelCardPin = ${plantedPin};`)).toEqual(['pin-field']);
    expect(rulesIn(`PIN=${plantedPin}`)).toEqual(['pin-field']);
    expect(rulesIn(`الرقم السري: ${arabicIndic(plantedPin)}`)).toEqual(['pin-field']);
    expect(findPersonalData(`pin: '${plantedPin}'`)[0]?.tree).toBe(true);
  });

  it('finds a PIN in an assertion or a comparison, the shape a spec writes it in', () => {
    expect(rulesIn(`expect(card.password).toBe('${plantedPin}');`)).toEqual(['pin-field']);
    expect(rulesIn(`expect(row.pin).toEqual("${plantedPin}")`)).toEqual(['pin-field']);
    expect(rulesIn(`expect(dto.pinCode).toStrictEqual('${plantedPin}')`)).toEqual(['pin-field']);
    expect(rulesIn(`if (card.password === '${plantedPin}') return;`)).toEqual(['pin-field']);
    expect(rulesIn(`card.pin !== '${plantedPin}'`)).toEqual(['pin-field']);
    // The reserved PIN, in the same shapes, is fine.
    expect(rulesIn(`expect(card.password).toBe('${RESERVED_PIN}');`)).toEqual([]);
    expect(rulesIn(`card.pin === '${RESERVED_PIN}'`)).toEqual([]);
  });

  it('joins groups written with brackets, dots or underscores — 10 to 20 digits only', () => {
    const [p3, p4, p8] = [
      plantedMobile.slice(0, 3),
      plantedMobile.slice(3, 7),
      plantedMobile.slice(7),
    ];
    expect(rulesIn(`هاتف (${p3}) ${p4}-${p8}`)).toEqual(['mobile']);
    expect(rulesIn(`tel ${p3}.${p4}.${p8}`)).toEqual(['mobile']);
    expect(rulesIn(`+20 (${p3.slice(1)}) ${p4} ${p8}`)).toEqual(['mobile']);
    const dotted = plantedCard.replace(/(\d{4})(?=\d)/g, '$1.');
    expect(rulesIn(`card ${dotted}`)).toEqual(['card-number']);
    const underscored = plantedCard.replace(/(\d{4})(?=\d)/g, '$1_');
    expect(rulesIn(`photos/card_${underscored}.jpg`)).toEqual(['card-number']);
    expect(groupedNumbers(`(${p3}) ${p4}-${p8}`)).toEqual([plantedMobile]);
    // Never a decimal, a list of decimals, an IPv4 address or a version.
    for (const harmless of [
      'total 1051225.307',
      'readings 10.5 12.25 30.7',
      'host 10.12.120.200',
      'version 10.12.1202',
      'lat 30.0444196, lng 31.2357116',
      'see (1) and (2)',
    ]) {
      expect(rulesIn(harmless), harmless).toEqual([]);
    }
  });

  it('finds a planted mobile in every way it is written', () => {
    const subscriber = plantedMobile.slice(1);
    for (const written of [
      plantedMobile,
      `+20${subscriber}`,
      `0020${subscriber}`,
      subscriber,
      `${plantedMobile.slice(0, 3)} ${plantedMobile.slice(3, 7)} ${plantedMobile.slice(7)}`,
      arabicIndic(plantedMobile),
    ]) {
      expect(rulesIn(`هاتف ${written}`), written.length.toString()).toEqual(['mobile']);
    }
    // Synthetic numbers written before the reserved range existed are counted in the tree, not
    // failed there; a change that adds one is judged in diff mode (below).
    expect(findPersonalData(plantedMobile)[0]?.tree).toBe(false);
  });

  it('finds a planted national ID, and only one the validator would accept', () => {
    expect(rulesIn(`الرقم القومي ${plantedNationalId}`)).toEqual(['national-id']);
    // An impossible governorate code (99) or month (13) is not a national ID at all.
    expect(rulesIn(`${plantedNationalId.slice(0, 7)}99${plantedNationalId.slice(9)}`)).toEqual([]);
    expect(rulesIn(`2${'85'}13${plantedNationalId.slice(5)}`)).toEqual([]);
  });

  it('finds a planted SIM serial', () => {
    expect(rulesIn(`simSerial: '${plantedSim}'`)).toEqual(['sim-serial']);
    expect(findPersonalData(plantedSim)[0]?.tree).toBe(true);
  });

  it('leaves every reserved shape alone', () => {
    const reserved = [
      '123456789' + '000000' + '7', // card: issuer prefix + 000000 + index
      `password: '${RESERVED_PIN}'`,
      '01000000042',
      '+201000000042',
      '8920' + '0'.repeat(13) + '42', // SIM: 8920 + zeros + index, 19 digits
      '29001010100001', // national ID: 1990-01-01, Cairo, serial 0000
      '29001012100011', // the same, Giza, serial 0001
    ];
    for (const value of reserved) expect(rulesIn(value), value).toEqual([]);
    expect(isReservedCard('123456789' + '000000' + '7')).toBe(true);
    expect(isReservedSim('8920' + '0'.repeat(14) + '1')).toBe(true);
    expect(isReservedNationalId('29001010100001')).toBe(true);
  });

  it('does not read line ranges, dates, times or ordinary counts as personal data', () => {
    for (const harmless of [
      "the create's pin `:334-341` → `:335-342`",
      "password: '2026-10-04'",
      'pin: 12:30',
      'between 2026-10-04 and 2026-10-05',
      'a 13-digit timestamp 1767225600000',
      'an ObjectId 64b7f0c2e4b0a1c2d3e4f5a6',
      '0.1234567890123456',
    ]) {
      expect(rulesIn(harmless), harmless).toEqual([]);
    }
  });
});

describe('path rules', () => {
  it('forbids the go-live data, the notes folder and data files', () => {
    expect(pathFindings('apps/api/assets/fleet/cars.json')).toContain('go-live-data');
    expect(pathFindings('somewhere/fleet-go-live/cars.json')).toContain('go-live-data');
    expect(pathFindings('.wip-notes/security/plan.md')).toContain('notes-folder');
    for (const ext of ['xlsx', 'xls', 'csv', 'rar', 'zip', '7z', 'msg', 'bson', 'sql', 'rdb']) {
      expect(pathFindings(`docs/owner/sheet.${ext}`), ext).toContain('data-file');
    }
    // An owner's document, mail store, archive or database export — the owner-files skill's list.
    for (const ext of [
      'docx',
      'doc',
      'docm',
      'pptx',
      'ppt',
      'odt',
      'odp',
      'rtf',
      'pst',
      'eml',
      'tar',
      'gz',
      'tgz',
      'bz2',
      'xz',
      'sqlite',
      'sqlite3',
      'db',
      'archive',
      'dump',
      'parquet',
      'mdb',
      'accdb',
    ]) {
      expect(pathFindings(`data/owner-file.${ext}`), ext).toContain('data-file');
    }
    expect(pathFindings('data/backup.tar.gz')).toContain('data-file');
    // The go-live MODULES are code and stay: their folder is `go-live/`, not `*-go-live/`.
    expect(pathFindings('apps/api/src/modules/fleet/go-live/vehicles.ts')).toEqual([]);
  });

  it('forbids a file named with 11 or more digits, in any digits', () => {
    expect(pathFindings(`apps/web/src/x/${plantedMobile}.txt`)).toContain('digit-file-name');
    expect(pathFindings(`docs/${arabicIndic(plantedMobile)}.md`)).toContain('digit-file-name');
    expect(pathFindings('docs/report-2026.md')).toEqual([]);
  });

  it('allows an image, an SVG or a PDF only as an approved file', () => {
    expect(pathFindings('docs/scans/licence.png')).toContain('image-outside-approved');
    expect(pathFindings('apps/web/public/statement.pdf')).toContain('image-outside-approved');
    expect(pathFindings(`apps/web/public/icons/${plantedCard}.jpg`)).toContain('digit-file-name');
    for (const approved of [
      'apps/web/public/icons/icon-192.png',
      'apps/web/public/fleet-fuel-cards/wataniya.png',
      'apps/web/public/it-mobile-lines/orange.png',
      'apps/web/public/fleet-notices/misr-insurance-1.jpg',
      'apps/web/public/id-card/egycash-logo.png',
      'apps/web/public/id-card/card-front-unsigned-template.png',
      'apps/web/public/favicon.svg',
      'spikes/national-id-ocr/fixtures/synthetic/card-01.png',
    ]) {
      expect(pathFindings(approved), approved).toEqual([]);
    }
    // A new file in an approved folder, or another «template» name, is not approved by its folder.
    for (const unapproved of [
      'apps/web/public/fleet-fuel-cards/card-photo.jpg',
      'apps/web/public/it-mobile-lines/sim-scan.png',
      'apps/web/public/id-card/card-front-template-v2.png',
      'apps/web/public/id-card/card-front-unsigned-template-2.png',
      // An SVG can embed a photograph as a raster: approved file by file too.
      'docs/scans/licence.svg',
    ]) {
      expect(pathFindings(unapproved), unapproved).toEqual(['image-outside-approved']);
    }
    // The signed artwork's name stays forbidden, so it cannot quietly come back.
    expect(pathFindings('apps/web/public/id-card/card-front-template.png')).toEqual([
      'signed-id-card-template',
    ]);
  });

  it('forbids the signed artwork by its git object id under any name, the approved one included', () => {
    const [signed] = [...DENIED_BLOBS.keys()];
    expect(signed).toMatch(/^[0-9a-f]{40}$/);
    expect(
      pathFindings('apps/web/public/id-card/card-front-unsigned-template.png', signed),
    ).toEqual(['signed-id-card-template']);
    expect(pathFindings('apps/web/public/id-card/front-v3.png', signed)).toEqual([
      'image-outside-approved',
      'signed-id-card-template',
    ]);
    // The id is the one git itself computes for the bytes.
    const bytes = Buffer.from('a picture that is not the signed one\n');
    expect(blobId(bytes)).toBe(
      execFileSync('git', ['hash-object', '--stdin'], { input: bytes, encoding: 'utf8' }).trim(),
    );
    expect(
      pathFindings('apps/web/public/id-card/card-front-unsigned-template.png', blobId(bytes)),
    ).toEqual([]);
  });
});

describe('the allowlist', () => {
  it('needs a reason, and a fingerprint or a path with the rules it may break', () => {
    expect(() => parseAllowlist([{ fingerprint: 'a#b' }])).toThrow(/reason/);
    expect(() =>
      parseAllowlist([{ fingerprint: 'a#b', path: 'x/', reason: 'a synthetic value here' }]),
    ).toThrow(/OR a path/);
    expect(() =>
      parseAllowlist([{ path: 'x/', rules: ['no-such-rule'], reason: 'generated fixture' }]),
    ).toThrow(/rules/);
    const parsed = parseAllowlist([
      { fingerprint: 'a#b', reason: 'a synthetic value that only looks real' },
      { path: 'x/', rules: ['national-id'], reason: 'generated fixtures, not a person' },
    ]);
    expect(parsed.fingerprints.size).toBe(1);
    expect(parsed.paths).toHaveLength(1);
  });

  it('refuses a path that would cover more than a folder or one tracked file', () => {
    const reason = 'generated fixtures, not a person';
    for (const path of [
      '',
      '/',
      'commit',
      'apps',
      ' x/',
      '../x/',
      '/abs/',
      'docs/no-such-file.md',
    ]) {
      expect(() => parseAllowlist([{ path, rules: ['mobile'], reason }]), path).toThrow(
        /folder ending in "\/" or one exact tracked file/,
      );
    }
    // One exact file that exists is fine.
    expect(
      parseAllowlist([{ path: 'scripts/check-secrets.mjs', rules: ['mobile'], reason }]).paths,
    ).toHaveLength(1);
  });

  it('the committed allowlist parses — every entry carries its reason', () => {
    expect(() => parseAllowlist(JSON.parse(readFileSync(ALLOWLIST_PATH, 'utf8')))).not.toThrow();
  });
});

describe('the repository tree', () => {
  it('reads the tree at all, and no go-live data is tracked any more', () => {
    const result = scanTree({ allowlist: parseAllowlist([]) });
    expect(result.files).toBeGreaterThan(1000);
    expect(result.findings.filter((finding) => finding.rule === 'go-live-data')).toEqual([]);
    expect(result.findings.filter((finding) => finding.rule === 'digit-file-name')).toEqual([]);
  }, 60_000);
});

describe('diff mode — every commit and every message of a pull request', () => {
  const repo = mkdtempSync(join(tmpdir(), 'check-secrets-'));
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  const git = (...args: string[]): string =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Guard Spec',
        '-c',
        'user.email=guard-spec@ecms.local',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      { cwd: repo, encoding: 'utf8' },
    ).trim();
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };

  const oldMobile = `015${digitsFrom(8, 8)}`;
  git('init', '-q', '-b', 'main');
  write('specs/old.spec.ts', `const phone = '${oldMobile}';\n`);
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  const base = git('rev-parse', 'HEAD');

  // 1. A spec gains a planted mobile, beside the one it always had; a data folder is added.
  write('specs/old.spec.ts', `const phone = '${oldMobile}';\nconst more = '${plantedMobile}';\n`);
  write('data/fleet-go-live/cars.json', '[]\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'add a fixture');
  // 2. Both taken out again: the tip is clean, the history is not.
  write('specs/old.spec.ts', `const phone = '${oldMobile}';\n`);
  rmSync(join(repo, 'data'), { recursive: true });
  git('add', '-A');
  git('commit', '-q', '-m', 'tidy');
  // 3. A message that names a phone; a reserved one in the next is fine.
  write('notes.md', 'nothing personal\n');
  git('add', '-A');
  git('commit', '-q', '-m', `call the driver on ${plantedMobile}`);
  write('notes.md', 'still nothing\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'the reserved number 01000000042 is fine');
  const head = git('rev-parse', 'HEAD');

  const result = scanRange({ root: repo, base, head, allowlist: parseAllowlist([]) });

  it('catches a value added and removed again inside the range', () => {
    expect(
      result.findings.filter((f) => f.rule === 'mobile' && f.where.startsWith('specs/old.spec.ts')),
    ).toHaveLength(1);
    expect(
      result.findings.some(
        (f) => f.rule === 'go-live-data' && f.where === 'data/fleet-go-live/cars.json',
      ),
    ).toBe(true);
  });

  it('catches a phone in a commit message, and only there', () => {
    const inMessages = result.findings.filter((f) => f.where.endsWith('message'));
    expect(inMessages.map((f) => f.rule)).toEqual(['mobile']);
  });

  it('does not blame the change for what the base already held', () => {
    // The old mobile sits in every version of the spec; only the planted one is new.
    expect(result.findings.filter((f) => f.rule === 'mobile')).toHaveLength(2);
    expect(result.commits).toBe(4);
  });

  it('never prints a digit of what it found', () => {
    for (const finding of result.findings.filter((f) => f.kind === 'personal')) {
      expect(finding.shown).not.toMatch(/\d{3,}/);
      expect(finding.shown).toContain('never printed');
    }
  });

  it('never prints a number used as a file name, nor a hash of a value', () => {
    const named = {
      kind: 'path' as const,
      rule: 'digit-file-name',
      path: `photos/${plantedMobile}.jpg`,
      where: `photos/${plantedMobile}.jpg`,
      line: 0,
      shown: 'a path git must never track',
    };
    const printed = formatFinding(named);
    expect(printed).not.toContain(plantedMobile);
    expect(printed).not.toMatch(/\d{6,}/);
    expect(printed).toContain('<11 digits>');
    expect(maskDigits(`x/${arabicIndic(plantedCard)}.txt`)).toBe('x/<16 digits>.txt');
    // A commit id stays readable: its digits sit next to letters.
    expect(maskDigits('commit 1a2b3c4d message')).toBe('commit 1a2b3c4d message');
    // The fingerprint is printed with --report only.
    const data = result.findings.find((f) => f.kind === 'personal');
    expect(data).toBeDefined();
    if (data === undefined) return;
    expect(formatFinding(data)).not.toContain(data.fingerprint ?? '#');
    expect(formatFinding(data, { report: true })).toContain(data.fingerprint ?? '#');
  });

  it('builds the fingerprint from the line SHAPE: two values on the same line are one print', () => {
    const other = `012${digitsFrom(6, 8)}`;
    const twin = mkdtempSync(join(tmpdir(), 'check-secrets-print-'));
    try {
      const run = (...args: string[]): string =>
        execFileSync('git', args, { cwd: twin, encoding: 'utf8' }).trim();
      run('init', '-q', '-b', 'main');
      writeFileSync(join(twin, 'a.ts'), `const phone = '${plantedMobile}';\n`);
      writeFileSync(join(twin, 'b.ts'), `const phone = '${other}';\n`);
      const strict = scanTree({ root: twin, strict: true, allowlist: parseAllowlist([]) });
      const prints = strict.findings.map((f) => (f.fingerprint ?? '').split('#')[1]);
      expect(prints).toHaveLength(2);
      expect(prints[0]).toBe(prints[1]);
      for (const finding of strict.findings) {
        expect(finding.fingerprint).not.toContain(plantedMobile);
        expect(finding.fingerprint).not.toContain(other);
      }
    } finally {
      rmSync(twin, { recursive: true, force: true });
    }
  });

  it('a path entry never covers a commit message', () => {
    const covered = scanRange({
      root: repo,
      base,
      head,
      allowlist: parseAllowlist(
        [{ path: 'specs/', rules: ['mobile'], reason: 'test: the spec folder only' }],
        { root: repo },
      ),
    });
    expect(covered.findings.filter((f) => f.rule === 'mobile').map((f) => f.where)).toEqual([
      expect.stringMatching(/^commit [0-9a-f]{8} message$/),
    ]);
  });

  it('the tip, scanned as a tree, holds only the old synthetic number — counted, not failed', () => {
    const tree = scanTree({ root: repo, allowlist: parseAllowlist([]) });
    expect(tree.findings).toEqual([]);
    expect(tree.counted).toEqual({ mobile: 1 });
    const strict = scanTree({ root: repo, strict: true, allowlist: parseAllowlist([]) });
    expect(strict.findings.map((f) => f.rule)).toEqual(['mobile']);
  });
});

describe('diff mode — what a merge commit adds by its own resolution', () => {
  const repo = mkdtempSync(join(tmpdir(), 'check-secrets-merge-'));
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  const git = (...args: string[]): string =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Guard Spec',
        '-c',
        'user.email=guard-spec@ecms.local',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      { cwd: repo, encoding: 'utf8' },
    ).trim();

  git('init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'a.txt'), 'base\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  git('checkout', '-q', '-b', 'side');
  writeFileSync(join(repo, 'b.txt'), 'side\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'side work');
  git('checkout', '-q', 'main');
  writeFileSync(join(repo, 'c.txt'), 'main\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'main work');
  // The merge's own resolution adds a file neither parent has; the next commit removes it.
  git('merge', '-q', '--no-ff', '--no-commit', 'side');
  writeFileSync(join(repo, 'merge-note.txt'), `driver ${plantedMobile}\n`);
  git('add', '-A');
  git('commit', '-q', '-m', 'merge side');
  rmSync(join(repo, 'merge-note.txt'));
  git('add', '-A');
  git('commit', '-q', '-m', 'tidy after the merge');
  const head = git('rev-parse', 'HEAD');

  it('reads the blob only the merge added, even though a later commit removed it', () => {
    const result = scanRange({ root: repo, base, head, allowlist: parseAllowlist([]) });
    expect(result.findings.filter((f) => f.rule === 'mobile').map((f) => f.path)).toEqual([
      'merge-note.txt',
    ]);
    // What a parent brought (b.txt, c.txt) is read once, as its own commit's, and is clean.
    expect(result.findings.filter((f) => f.path === 'b.txt' || f.path === 'c.txt')).toEqual([]);
  });
});

// «الكشف الرسمي (PDF)» و«حزمة التصدير (ZIP)» — pressed on an issued batch, and nothing happened.
// No file, no new tab, and no error either: the owner, signed in as the Super Admin, pressed both
// buttons on SEC-2026-000008 and the screen gave no sign it had been pressed at all.
//
// The server was never the problem. `/hr/recruitment-files/:fileId/content` serves an
// `evaluationBatch` file to whoever may view the batch, and both files are uploaded under that
// entity type, so the bytes were reachable the whole time.
//
// WHAT FAILED, twice over, in one line of the screen's own code:
//
//   const ticket = await fileDownloadTicket(fileId);          // the whole archive, as a blob
//   window.open(ticket.url, '_blank', 'noopener');            // …refused, silently
//
//   ① A window opened AFTER the bytes arrive no longer follows the press that asked for it, so a
//     pop-up blocker refuses it. This codebase had already paid for that lesson twice — see
//     `compliance/components/file-bits.tsx` ("a tab opened after an `await` is a pop-up the browser
//     blocks") and `it/components/useAssetLabels.ts`.
//   ② `window.open` with `noopener` returns `null` whether or not it was refused, so the refusal
//     could not be detected even in principle.
//
// Neither throws. The screen's own «تعذّر فتح الملف.» sits in a `catch`, so it never showed, and a
// press that does nothing and says nothing is indistinguishable from a dead button.
//
// THE RULE THESE GUARDS HOLD. A file to keep is SAVED — a download anchor, which needs no window
// and no surviving gesture, so neither failure above is reachable. A file to look at keeps its tab,
// but the tab is opened inside the press and filled once the bytes arrive.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BATCH_PACKAGE_OMISSIONS, type BatchPackageDto } from '@ecms/contracts';
import { translate } from '../../../../platform/localization/i18n';
import { packageFiles } from './lib/package-files';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (file: string): string => readFileSync(resolve(HERE, file), 'utf8');
const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');

const PAGE = stripComments(read('./pages/EvaluationBatchDetailPage.tsx'));
const APPLICANT_API = stripComments(read('../applicants/api/applicant-api.ts'));

/** The body of a named arrow function in the page, from its declaration to the next one. */
const fn = (name: string): string => {
  const start = PAGE.indexOf(`const ${name} = `);
  expect(start, name).toBeGreaterThan(-1);
  const rest = PAGE.slice(start + 1);
  const end = rest.indexOf('\n  const ');
  return end === -1 ? rest : rest.slice(0, end);
};

const withPackage = (
  over: Partial<BatchPackageDto>,
): { code: string; package: BatchPackageDto } => ({
  code: 'SEC-2026-000007',
  package: {
    status: 'ready',
    listPdfFileId: null,
    cardsPdfFileId: null,
    archiveFileId: null,
    archiveFileIds: [],
    attachmentCount: 0,
    omittedFiles: [],
    archiveFailed: false,
    builtAt: null,
    error: null,
    ...over,
  },
});

describe('a package that did not come out whole says so', () => {
  it('keeps the list on offer when only the ZIP failed, and names every file left out', () => {
    expect(PAGE).toContain("batch.package.status === 'failed' && batch.package.archiveFailed");
    expect(PAGE).toContain('batch.package.omittedFiles.map(');
  });

  it('has the words in both languages', () => {
    const keys = [
      'batches.package.part',
      'batches.package.archiveFailed',
      'batches.package.omitted',
      ...BATCH_PACKAGE_OMISSIONS.map((reason) => `batches.package.omitted.${reason}`),
    ];
    for (const locale of ['ar', 'en'] as const) {
      for (const key of keys) expect(translate(locale, key), `${locale} ${key}`).not.toBe(key);
    }
  });
});

describe('the package buttons save the file', () => {
  const SAVE = fn('savePackageFile');

  it('goes through the download path, and opens no window at all', () => {
    expect(SAVE).toContain('downloadRecruitmentFile(fileId, filename)');
    expect(SAVE).not.toContain('window.open');
    expect(SAVE).not.toContain('fileDownloadTicket');
  });

  it('is what every button presses, each naming the file it saves', () => {
    expect(PAGE).toContain('packageFiles(batch).map((file) => (');
    expect(PAGE).toContain('savePackageFile(file.id, file.filename)');
  });

  it('offers one PDF and one ZIP, under the two names they always had', () => {
    expect(packageFiles(withPackage({ listPdfFileId: 'l1', archiveFileIds: ['z1'] }))).toEqual([
      {
        id: 'l1',
        label: 'batches.package.list',
        filename: 'SEC-2026-000007-list.pdf',
        part: 1,
        total: 1,
      },
      {
        id: 'z1',
        label: 'batches.package.archive',
        filename: 'SEC-2026-000007.zip',
        part: 1,
        total: 1,
      },
    ]);
  });

  // Owner, 2026-12-16: «separate the pdf … with names only (كشف) and the another pdf has the
  // applicant id card».
  it('offers the ID cards as their own PDF, between the list and the ZIP', () => {
    const files = packageFiles(
      withPackage({ listPdfFileId: 'l1', cardsPdfFileId: 'c1', archiveFileIds: ['z1'] }),
    );
    expect(files).toEqual([
      {
        id: 'l1',
        label: 'batches.package.list',
        filename: 'SEC-2026-000007-list.pdf',
        part: 1,
        total: 1,
      },
      {
        id: 'c1',
        label: 'batches.package.cards',
        filename: 'SEC-2026-000007-cards.pdf',
        part: 1,
        total: 1,
      },
      {
        id: 'z1',
        label: 'batches.package.archive',
        filename: 'SEC-2026-000007.zip',
        part: 1,
        total: 1,
      },
    ]);
    for (const locale of ['ar', 'en'] as const) {
      expect(translate(locale, 'batches.package.cards'), locale).not.toBe('batches.package.cards');
    }
  });

  it('gives every part of a ZIP too big for one file its own button; the list is still one PDF', () => {
    const files = packageFiles(withPackage({ listPdfFileId: 'l1', archiveFileIds: ['z1', 'z2'] }));
    expect(files.map((f) => f.filename)).toEqual([
      'SEC-2026-000007-list.pdf',
      'SEC-2026-000007-part-1.zip',
      'SEC-2026-000007-part-2.zip',
    ]);
    expect(files.map((f) => `${f.part}/${f.total}`)).toEqual(['1/1', '1/2', '2/2']);
  });

  it('offers nothing to press when nothing was built', () => {
    expect(packageFiles(withPackage({}))).toEqual([]);
  });

  it('says it is working — the archive carries every attachment in the batch', () => {
    expect(PAGE).toContain('loading={saving === file.id}');
    // And it lets go again, whether the file arrived or not.
    expect(SAVE).toContain('finally');
    expect(SAVE).toContain('setSaving(null)');
  });

  it('names the failure instead of going quiet, as a save that did not happen', () => {
    expect(SAVE).toContain("toast.error(t('batches.package.saveFailed'))");
    for (const locale of ['ar', 'en'] as const) {
      expect(translate(locale, 'batches.package.saveFailed')).not.toBe(
        'batches.package.saveFailed',
      );
    }
    // «تعذّر تحميل الملف» for a download; «تعذّر فتح الملف» stays with the path that opens a tab.
    expect(translate('ar', 'batches.package.saveFailed')).toContain('تحميل');
    expect(translate('ar', 'batches.package.downloadFailed')).toContain('فتح');
  });
});

describe('the viewing path keeps its tab, and opens it inside the press', () => {
  const OPEN = fn('openFile');

  it('opens the tab BEFORE the bytes are fetched, not after', () => {
    const opened = OPEN.indexOf('window.open(');
    const fetched = OPEN.indexOf('await fileDownloadTicket');
    expect(opened).toBeGreaterThan(-1);
    expect(fetched).toBeGreaterThan(-1);
    expect(opened).toBeLessThan(fetched);
    // Opened empty and navigated once the blob URL exists.
    expect(OPEN).toContain("window.open('', '_blank')");
    expect(OPEN).toContain('tab.location.href = ticket.url');
  });

  it('passes no `noopener`, which would make the result null whatever happened', () => {
    expect(OPEN).not.toContain('noopener');
    // The protection `noopener` would have given, done in a way that can still be checked.
    expect(OPEN).toContain('tab.opener = null');
  });

  it('treats a refused tab as the failure it is, and says so', () => {
    expect(OPEN).toContain('if (tab === null)');
    expect(OPEN).toContain("toast.error(t('batches.package.downloadFailed'))");
    // A tab already opened is not left blank when the bytes do not arrive.
    expect(OPEN).toContain('tab.close()');
  });
});

describe('the download helper the screen now uses', () => {
  it('reads the HR route, so no role needs the platform-wide file.download', () => {
    expect(APPLICANT_API).toContain(
      'downloadBlob(`/hr/recruitment-files/${fileId}/content`, filename)',
    );
  });

  it('is a save, not a window — the whole point of it', () => {
    const start = APPLICANT_API.indexOf('export const downloadRecruitmentFile');
    expect(start).toBeGreaterThan(-1);
    expect(APPLICANT_API.slice(start)).not.toContain('window.open');
  });
});

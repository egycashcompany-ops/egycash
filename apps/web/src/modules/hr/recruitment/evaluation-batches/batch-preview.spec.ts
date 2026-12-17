// «معاينة الكشف» (owner, 2026-12-17): before issuing, the PDF can be SEEN but not downloaded; once
// the batch is issued its PDFs download from the package card. Checked by source — what matters is
// what the preview refuses to offer.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { translate } from '../../../../platform/localization/i18n';

const HERE = dirname(fileURLToPath(import.meta.url));
const code = (file: string): string =>
  readFileSync(resolve(HERE, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '');

const DIALOG = code('./components/BatchPreviewDialog.tsx');
const PAGE = code('./pages/EvaluationBatchDetailPage.tsx');
const MANUAL = code('./components/ManualEntryDialog.tsx');

describe('the preview is view only', () => {
  it('draws the pages onto canvases — never the browser PDF viewer, which has a download button', () => {
    expect(DIALOG).toContain("import('pdfjs-dist')");
    expect(DIALOG).toContain("document.createElement('canvas')");
    expect(DIALOG).not.toMatch(/<iframe|<embed|<object|window\.open|saveBlob|downloadBlob|createObjectURL/);
  });

  it('offers no right-click «save image» and no drag-out', () => {
    expect(DIALOG).toContain('onContextMenu={(e) => e.preventDefault()}');
    expect(DIALOG).toContain('onDragStart={(e) => e.preventDefault()}');
  });

  it('is drawn again whenever the batch changes, so it always shows the data as it is now', () => {
    expect(DIALOG).toContain('const stamp = `${opened}:${version}`;');
    expect(PAGE).toContain('version={batch.version}');
  });

  it('is offered before issuing (and after), on any batch that is not cancelled', () => {
    expect(PAGE).toContain("{batch.status !== 'cancelled' && (");
    expect(PAGE).toContain("t('batches.preview.open')");
  });

  it('has its words in both languages', () => {
    for (const key of ['open', 'title', 'hint', 'cards', 'failed'].map((k) => `batches.preview.${k}`)) {
      for (const locale of ['ar', 'en'] as const) expect(translate(locale, key), `${locale} ${key}`).not.toBe(key);
    }
  });
});

describe('a person added by hand needs nothing filled in', () => {
  it('marks no field required', () => {
    expect(MANUAL).not.toContain(' required');
  });

  it('refuses only an entirely empty row, and a national ID that is typed but wrong', () => {
    expect(MANUAL).toContain("const nidOk = nid === '' || parseNationalId(nid) !== null;");
    expect(MANUAL).toContain("const empty = form.name.trim() === '' && nid === '' && card === null;");
    expect(MANUAL).toContain('const ready = nidOk && !empty;');
  });
});

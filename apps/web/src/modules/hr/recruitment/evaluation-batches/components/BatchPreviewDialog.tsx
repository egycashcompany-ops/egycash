// «معاينة الكشف» — the batch's PDF as it would print RIGHT NOW, for looking at only.
//
// The server renders it with the very builders the issued package uses, from the current data, and
// stores nothing. Here the pages are DRAWN onto canvases with pdf.js rather than handed to the
// browser's PDF viewer: that viewer has its own download and print buttons, and the owner asked for
// a preview that cannot be downloaded (2026-12-17: «the preview will be view only u cant download
// it»). The PDF itself is downloadable from the batch page once it is issued.
//
// It is fetched again every time the dialog opens and whenever the batch changes (its version), so
// a name or a card fixed a moment ago is what the preview shows.
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../../../../platform/localization/useT';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { Button } from '../../../../../shared/ui/Button';
import { fetchEvaluationBatchPreview } from '../api/evaluation-batch-api';

type Part = 'list' | 'cards';

/** Draws every page of a PDF, one canvas each, into `host` (emptied first). */
const drawPdf = async (data: ArrayBuffer, host: HTMLElement, cancelled: () => boolean): Promise<void> => {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false }).promise;
  try {
    host.replaceChildren();
    // Sharp on a high-density screen without drawing a phone's worth of pixels per page.
    const density = Math.min(window.devicePixelRatio || 1, 2);
    for (let n = 1; n <= doc.numPages; n += 1) {
      if (cancelled()) return;
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 1.5 * density });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      canvas.className = 'mx-auto block h-auto w-full max-w-[820px] bg-white shadow-md ring-1 ring-slate-200 dark:ring-slate-700';
      canvas.setAttribute('aria-label', `page ${n}`);
      // LTR, whatever the page around it. A canvas draws text in the direction it inherits, and in
      // the app's RTL layout that re-ordered pdf.js's glyph runs — the Arabic came out as isolated,
      // reversed letters. The PDF already holds its glyphs in their final visual order.
      canvas.dir = 'ltr';
      host.appendChild(canvas);
      const ctx = canvas.getContext('2d');
      if (ctx === null) continue;
      ctx.direction = 'ltr';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
    }
  } finally {
    void doc.destroy();
  }
};

const PreviewPart = ({
  batchId,
  part,
  stamp,
  onEmpty,
}: {
  batchId: string;
  part: Part;
  /** Changes whenever the preview must be drawn again (opened, or the batch changed). */
  stamp: string;
  onEmpty: (part: Part, empty: boolean) => void;
}): JSX.Element => {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'empty' | 'failed'>('loading');

  useEffect(() => {
    let off = false;
    setState('loading');
    void (async () => {
      try {
        const data = await fetchEvaluationBatchPreview(batchId, part);
        if (off) return;
        if (data === null) {
          setState('empty');
          onEmpty(part, true);
          return;
        }
        onEmpty(part, false);
        if (host.current !== null) await drawPdf(data, host.current, () => off);
        if (!off) setState('ready');
      } catch {
        if (!off) setState('failed');
      }
    })();
    return () => {
      off = true;
    };
    // Redrawing is driven by `stamp` (opened again, or the batch changed).
  }, [batchId, part, stamp]);

  if (state === 'empty') return <></>;
  return (
    <div>
      {state === 'loading' && (
        <div className="flex h-40 items-center justify-center text-sm text-slate-500">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" />
        </div>
      )}
      {state === 'failed' && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          {t('batches.preview.failed')}
        </p>
      )}
      <div ref={host} className={state === 'ready' ? 'space-y-4' : 'hidden'} />
    </div>
  );
};

export const BatchPreviewDialog = ({
  batchId,
  code,
  version,
  withCards,
  open,
  onClose,
}: {
  batchId: string;
  code: string;
  /** The batch's version: an edit while the dialog is open redraws it. */
  version: number;
  /** Security check: the National-ID cards sheet follows the list. */
  withCards: boolean;
  open: boolean;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const [opened, setOpened] = useState(0);
  const [cardsEmpty, setCardsEmpty] = useState(false);
  useEffect(() => {
    if (open) setOpened((n) => n + 1);
  }, [open]);
  const stamp = `${opened}:${version}`;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title={t('batches.preview.title', { code })}
      description={t('batches.preview.hint')}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      {/* No right-click menu on the pages: «Save image as…» would be a download by another door. */}
      <div
        className="max-h-[70vh] select-none space-y-6 overflow-y-auto rounded-lg bg-slate-100 p-3 dark:bg-slate-900"
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
      >
        {open && (
          <>
            <PreviewPart batchId={batchId} part="list" stamp={stamp} onEmpty={() => undefined} />
            {withCards && (
              <section className="space-y-2">
                {!cardsEmpty && (
                  <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {t('batches.preview.cards')}
                  </h3>
                )}
                <PreviewPart
                  batchId={batchId}
                  part="cards"
                  stamp={stamp}
                  onEmpty={(_part, empty) => setCardsEmpty(empty)}
                />
              </section>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
};

// «مهمات الموظفين» — the screenshots (docs/12-planning/it-employee-tasks-design.md §3.4, §3.5, §7.3):
// the stored ones as thumbnails that open full size, and the ones picked, dropped or pasted onto the
// create dialog or a comment before they go up.
//
// A STORED IMAGE IS A PRIVATE FILE. Each is read with the reader's token (`fetchEmployeeTaskImage`)
// and shown from an object URL. The URLs are kept per file id in this page's own map, OUTSIDE the
// polled queries: the task is read again every 30 seconds, and a file id never changes, so an image
// is fetched once and every URL is let go when the page closes (`useTaskImageUrls`). A read that
// fails is not final: it is asked again a little later (a fresh upload is still being scanned for a
// few seconds), and a click on its thumbnail asks again at once; only a 403 or a 404 is final.
//
// THE FULL-SIZE VIEW ZOOMS (§13.3), from 100% (the whole image fitted) up to 800%: «تكبير», «تصغير»
// and «ملاءمة الشاشة» with the percentage between them; the wheel around the pointer; a drag moves
// a zoomed image; a double click or tap toggles 200% at its point; two fingers pinch; and the keys
// `+`, `−`, `0` and the arrows. The image never leaves the view, and each image opens at 100%. The
// arithmetic is `lib/employee-tasks.ts`'s (`zoomAt`, `pinchZoom`, `clampZoomPan`, …); this file only
// measures and listens.
//
// AN IMAGE ON ITS WAY is drawn small first where the rule says so (`prepareTaskImage`), shown from a
// local preview, and sent ONE AT A TIME once its task or comment is saved, each with its own
// progress. One that fails is kept, and offered again with «إضافة صورة» for 30 minutes.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { type ItEmployeeTaskImageDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { ImageIcon, MinusIcon, PlusIcon, TrashIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { cn } from '../../../shared/lib/cn';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber, formatPercent } from '../../../shared/lib/format';
import { fetchEmployeeTaskImage, uploadEmployeeTaskImage } from '../api/employee-tasks-api';
import {
  TASK_IMAGE_ACCEPT,
  ZOOM_FIT,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_PAN_SHARE,
  ZOOM_STEP,
  clampZoomPan,
  createTaskImageReader,
  dragCarriesFiles,
  isDoubleTap,
  isTextField,
  panZoom,
  pastedImages,
  pinchZoom,
  prepareTaskImagesInTurn,
  takeImageFiles,
  toggleZoom,
  uploadTaskImagesInOrder,
  wheelZoomFactor,
  zoomAt,
  zoomKeyAction,
  zoomPercent,
  type TaskImageOutcome,
  type TaskImageReader,
  type ZoomBox,
  type ZoomKeyAction,
  type ZoomPinch,
  type ZoomPoint,
  type ZoomTap,
  type ZoomView,
} from '../lib/employee-tasks';
import { newClientId } from '../lib/vehicle-check-form';

// ── Stored images ─────────────────────────────────────────────────────────────────────────────

/**
 * One object URL per file id: a URL once fetched, `null` for one that could not be read (yet),
 * absent while on its way. An image read once is not read again, so a refetch of the task fetches
 * no image again; one that failed is asked again on its own (`createTaskImageReader`), and `retry`
 * asks at once. Every URL made is let go when the page closes or moves to another task.
 */
export const useTaskImageUrls = (
  taskId: string,
  fileIds: readonly string[],
): { urls: ReadonlyMap<string, string | null>; retry: (fileId: string) => void } => {
  const [urls, setUrls] = useState<ReadonlyMap<string, string | null>>(new Map());
  const reader = useRef<TaskImageReader | null>(null);
  const key = fileIds.join(',');

  useEffect(() => {
    setUrls(new Map());
    if (taskId === '') return undefined;
    const made = createTaskImageReader({
      read: (fileId) => fetchEmployeeTaskImage(taskId, fileId),
      changed: (fileId, url) =>
        setUrls((prev) => {
          const next = new Map(prev);
          if (url === undefined) next.delete(fileId);
          else next.set(fileId, url);
          return next;
        }),
    });
    reader.current = made;
    return () => {
      made.dispose();
      if (reader.current === made) reader.current = null;
    };
  }, [taskId]);

  useEffect(() => {
    reader.current?.want(key === '' ? [] : key.split(','));
  }, [taskId, key]);

  const retry = useCallback((fileId: string): void => reader.current?.retry(fileId), []);
  return { urls, retry };
};

/** The stored images of the post or of one comment: thumbnails, each opening full size. */
export const TaskImageThumbs = ({
  images,
  urls,
  onRetry,
  canRemove,
  onRemove,
  removing = null,
}: {
  images: readonly ItEmployeeTaskImageDto[];
  urls: ReadonlyMap<string, string | null>;
  /** A click on an image that could not be shown: read it again at once. */
  onRetry: (fileId: string) => void;
  canRemove: (image: ItEmployeeTaskImageDto) => boolean;
  onRemove: (image: ItEmployeeTaskImageDto) => void;
  /** The image whose removal is on its way. */
  removing?: string | null;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [zoomed, setZoomed] = useState<string | null>(null);
  if (images.length === 0) return null;
  const zoomedUrl = zoomed === null ? null : (urls.get(zoomed) ?? null);
  const zoomedIndex = images.findIndex((image) => image.fileId === zoomed);

  return (
    <>
      <ul className="flex flex-wrap gap-2" data-task-images="">
        {images.map((image, index) => {
          const label = t('it.employeeTasks.images.open', { n: formatNumber(index + 1, locale) });
          if (image.removed) {
            return (
              <li
                key={image.fileId}
                data-task-image-removed={image.fileId}
                className="flex h-20 w-28 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 p-1 text-center text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400"
              >
                <ImageIcon className="h-4 w-4" aria-hidden="true" />
                {t('it.employeeTasks.imageRemoved')}
              </li>
            );
          }
          const url = urls.get(image.fileId);
          // One that could not be shown is a button too: a click reads it again at once.
          const again = url === null ? `${label} — ${t('common.retry')}` : label;
          return (
            <li key={image.fileId} className="group relative" data-task-image={image.fileId}>
              <button
                type="button"
                aria-label={again}
                title={again}
                disabled={url === undefined}
                data-task-image-failed={url === null ? '' : undefined}
                onClick={() => (url === null ? onRetry(image.fileId) : setZoomed(image.fileId))}
                className="relative block h-20 w-28 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 enabled:cursor-zoom-in dark:border-slate-700 dark:bg-slate-800"
              >
                {url === undefined ? (
                  <Skeleton className="h-full w-full" />
                ) : url === null ? (
                  <span className="flex h-full flex-col items-center justify-center gap-1 p-1 text-center text-[11px] text-slate-500 dark:text-slate-400">
                    <ImageIcon className="h-4 w-4" aria-hidden="true" />
                    {t('it.employeeTasks.images.failedToShow')}
                  </span>
                ) : (
                  <img src={url} alt={label} className="h-full w-full object-cover" />
                )}
              </button>
              {canRemove(image) && (
                <button
                  type="button"
                  onClick={() => onRemove(image)}
                  disabled={removing === image.fileId}
                  aria-label={t('it.employeeTasks.images.remove')}
                  title={t('it.employeeTasks.images.remove')}
                  className="absolute end-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-white/90 text-red-600 shadow-sm hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-50 dark:bg-slate-900/90 dark:text-red-400 dark:hover:bg-red-950"
                >
                  <TrashIcon className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {/* Keyed by the image: another image opens at 100%, never at the last one's zoom. */}
      <FullSizeImage
        key={zoomed ?? ''}
        open={zoomed !== null}
        url={zoomedUrl}
        onClose={() => setZoomed(null)}
        title={
          zoomedIndex < 0
            ? t('it.employeeTasks.images.full')
            : t('it.employeeTasks.images.open', { n: formatNumber(zoomedIndex + 1, locale) })
        }
      />
    </>
  );
};

/** The gesture under way in the full-size view: one pointer dragging, or two pinching. */
type ZoomGesture =
  | { kind: 'drag'; start: ZoomView; from: ZoomPoint; moved: boolean }
  | { kind: 'pinch'; pinch: ZoomPinch };

/** A drag shorter than this (px) is a tap, not a move. */
const TAP_SLOP_PX = 6;

/**
 * The full-size view of one image, with its zoom (§13.3). The view is the image's own box at 100%:
 * the image is drawn fitted as before, and zoomed by a CSS transform inside a box that clips it.
 */
export const FullSizeImage = ({
  open,
  url,
  title,
  onClose,
}: {
  open: boolean;
  url: string | null;
  title: string;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [view, setView] = useState<ZoomView>(ZOOM_FIT);
  /** The view as last set — read by the listeners between React's renders. */
  const viewRef = useRef<ZoomView>(ZOOM_FIT);
  const frame = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const pointers = useRef(new Map<number, ZoomPoint>());
  const gesture = useRef<ZoomGesture | null>(null);
  const lastTap = useRef<ZoomTap | null>(null);
  const lastPointer = useRef('mouse');

  /** The view's size and the image's at 100%, measured now; null while either is not drawn. */
  const measure = useCallback((): ZoomBox | null => {
    const box = frame.current;
    const img = image.current;
    if (box === null || img === null) return null;
    const rect = box.getBoundingClientRect();
    return {
      view: { width: rect.width, height: rect.height },
      image: { width: img.offsetWidth, height: img.offsetHeight },
    };
  }, []);

  /** A point on the screen, from the view's centre. */
  const pointIn = useCallback((clientX: number, clientY: number): ZoomPoint => {
    const rect = frame.current?.getBoundingClientRect();
    return rect === undefined
      ? { x: 0, y: 0 }
      : { x: clientX - (rect.left + rect.width / 2), y: clientY - (rect.top + rect.height / 2) };
  }, []);

  const change = useCallback(
    (next: (now: ZoomView, box: ZoomBox) => ZoomView): void => {
      const box = measure();
      if (box === null) return;
      viewRef.current = next(viewRef.current, box);
      setView(viewRef.current);
    },
    [measure],
  );

  const act = useCallback(
    (action: ZoomKeyAction): void => {
      if (action.kind === 'fit') change(() => ZOOM_FIT);
      else if (action.kind === 'zoom') {
        change((now, box) => zoomAt(now, now.scale * action.factor, { x: 0, y: 0 }, box));
      } else {
        change((now, box) =>
          panZoom(
            now,
            action.x * ZOOM_PAN_SHARE * box.view.width,
            action.y * ZOOM_PAN_SHARE * box.view.height,
            box,
          ),
        );
      }
    },
    [change],
  );

  // The wheel zooms around the pointer. Its listener is not passive, so the page never scrolls
  // under it: React's own `onWheel` is passive and cannot prevent that.
  useEffect(() => {
    const box = frame.current;
    if (!open || url === null || box === null) return undefined;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const at = pointIn(event.clientX, event.clientY);
      change((now, size) =>
        zoomAt(now, now.scale * wheelZoomFactor(event.deltaY, event.deltaMode), at, size),
      );
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, [open, url, pointIn, change]);

  // The keys, while the view is open: `+` and `−` zoom, `0` fits, the arrows move it. A key typed
  // into a field, or with Ctrl, Alt or ⌘ (the browser's own zoom), is left alone.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTextField(event.target)) return;
      const action = zoomKeyAction(event.key);
      if (action === null) return;
      event.preventDefault();
      act(action);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, act]);

  // A resized window: the image is kept inside the view.
  useEffect(() => {
    if (!open) return undefined;
    const onResize = (): void => change((now, box) => clampZoomPan(now, box));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open, change]);

  /** The gesture of the pointers down now, from the view now: a drag, a pinch, or none. */
  const begin = (afterPinch: boolean): void => {
    const [a, b] = [...pointers.current.values()];
    const start = viewRef.current;
    if (a !== undefined && b !== undefined)
      gesture.current = { kind: 'pinch', pinch: { start, a, b } };
    else if (a !== undefined) gesture.current = { kind: 'drag', start, from: a, moved: afterPinch };
    else gesture.current = null;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    lastPointer.current = event.pointerType;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, pointIn(event.clientX, event.clientY));
    begin(false);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!pointers.current.has(event.pointerId)) return;
    const at = pointIn(event.clientX, event.clientY);
    pointers.current.set(event.pointerId, at);
    const now = gesture.current;
    if (now === null) return;
    if (now.kind === 'pinch') {
      const [a, b] = [...pointers.current.values()];
      if (a !== undefined && b !== undefined) change((_, box) => pinchZoom(now.pinch, a, b, box));
      return;
    }
    const dx = at.x - now.from.x;
    const dy = at.y - now.from.y;
    if (Math.hypot(dx, dy) > TAP_SLOP_PX) now.moved = true;
    if (now.moved) change((_, box) => panZoom(now.start, dx, dy, box));
  };

  const onPointerEnd = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const at = pointers.current.get(event.pointerId);
    if (at === undefined) return;
    pointers.current.delete(event.pointerId);
    const ended = gesture.current;
    // One finger lifted where it touched: a tap — two close together are a double tap.
    if (
      event.type === 'pointerup' &&
      event.pointerType === 'touch' &&
      ended?.kind === 'drag' &&
      !ended.moved &&
      pointers.current.size === 0
    ) {
      const tap: ZoomTap = { ...at, at: event.timeStamp };
      if (isDoubleTap(lastTap.current, tap)) {
        lastTap.current = null;
        change((now, box) => toggleZoom(now, at, box));
      } else {
        lastTap.current = tap;
      }
    }
    // The finger left on the glass after a pinch drags on from the view now, and is no tap.
    begin(ended?.kind === 'pinch');
  };

  const zoomed = view.scale > ZOOM_MIN;
  // The reader's digits and percent sign («100%», «١٠٠٪» for a reader who chose Arabic-Indic):
  // the catalogue text writes no sign of its own («الأرقام»).
  const percent = t('it.employeeTasks.zoom.percent', {
    percent: formatPercent(zoomPercent(view), locale),
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="full"
      title={title}
      footer={
        url === null ? undefined : (
          <div
            className="flex w-full flex-wrap items-center justify-center gap-2"
            data-zoom-tools=""
          >
            <Button
              size="sm"
              variant="secondary"
              aria-label={t('it.employeeTasks.zoom.out')}
              title={t('it.employeeTasks.zoom.out')}
              disabled={view.scale <= ZOOM_MIN}
              data-zoom-out=""
              leftIcon={<MinusIcon className="h-4 w-4" aria-hidden="true" />}
              onClick={() => act({ kind: 'zoom', factor: 1 / ZOOM_STEP })}
            >
              <span className="hidden sm:inline">{t('it.employeeTasks.zoom.out')}</span>
            </Button>
            <output
              aria-live="polite"
              title={t('it.employeeTasks.zoom.level')}
              data-zoom-percent=""
              className="min-w-[3.5rem] text-center text-sm font-medium tabular-nums text-slate-700 dark:text-slate-200"
            >
              {percent}
            </output>
            <Button
              size="sm"
              variant="secondary"
              aria-label={t('it.employeeTasks.zoom.in')}
              title={t('it.employeeTasks.zoom.in')}
              disabled={view.scale >= ZOOM_MAX}
              data-zoom-in=""
              leftIcon={<PlusIcon className="h-4 w-4" aria-hidden="true" />}
              onClick={() => act({ kind: 'zoom', factor: ZOOM_STEP })}
            >
              <span className="hidden sm:inline">{t('it.employeeTasks.zoom.in')}</span>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!zoomed && view.x === 0 && view.y === 0}
              data-zoom-fit=""
              onClick={() => act({ kind: 'fit' })}
            >
              {t('it.employeeTasks.zoom.fit')}
            </Button>
          </div>
        )
      }
    >
      {url !== null && (
        <div
          ref={frame}
          tabIndex={0}
          role="group"
          aria-label={t('it.employeeTasks.zoom.area')}
          data-zoom-area=""
          className={cn(
            'relative touch-none select-none overflow-hidden rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40',
            zoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in',
          )}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onDoubleClick={(event) => {
            // A touch's double tap is the pointers' own (above); a mouse's is this.
            if (lastPointer.current === 'touch') return;
            const at = pointIn(event.clientX, event.clientY);
            change((now, box) => toggleZoom(now, at, box));
          }}
        >
          <img
            ref={image}
            src={url}
            alt={t('it.employeeTasks.images.full')}
            draggable={false}
            className="mx-auto block max-h-[calc(70vh-2rem)] w-auto max-w-full object-contain"
            style={{
              transform: `translate(${String(view.x)}px, ${String(view.y)}px) scale(${String(view.scale)})`,
              transformOrigin: 'center',
            }}
          />
        </div>
      )}
    </Dialog>
  );
};

/** «أُزيلت الصورة»: asked first, since a removal is said in the thread for everyone to read. */
export const RemoveImageDialog = ({
  image,
  pending,
  onCancel,
  onConfirm,
}: {
  image: ItEmployeeTaskImageDto | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}): JSX.Element => {
  const t = useT();
  return (
    <Dialog
      open={image !== null}
      onClose={onCancel}
      size="sm"
      title={t('it.employeeTasks.images.remove')}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" loading={pending} onClick={onConfirm}>
            {t('it.employeeTasks.images.remove')}
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-700 dark:text-slate-200">
        {t('it.employeeTasks.images.removeConfirm')}
      </p>
    </Dialog>
  );
};

// ── Images on their way ───────────────────────────────────────────────────────────────────────

export type PendingImageState = 'ready' | 'uploading' | 'uploaded' | 'failed' | 'refused';

export interface PendingImage {
  clientFileId: string;
  blob: Blob;
  fileName: string;
  previewUrl: string;
  state: PendingImageState;
  percent: number;
  code: string | null;
}

/** The files a drop or a paste carries. */
export const filesOf = (data: Pick<DataTransfer, 'files'> | null): File[] =>
  data === null ? [] : Array.from(data.files);

export interface PendingImages {
  items: PendingImage[];
  /**
   * Picked, dropped or pasted files: the images among them, made ready, up to the room left —
   * `room`, when the caller knows less is left (images already stored). Hands back the ones it
   * added, for a caller that sends them at once.
   */
  add: (files: readonly File[], room?: number) => Promise<PendingImage[]>;
  remove: (clientFileId: string) => void;
  clear: () => void;
  /**
   * Send the ready and failed ones — or exactly `only` — one at a time, to the post (`commentId`
   * null) or a comment.
   */
  send: (
    taskId: string,
    commentId: string | null,
    only?: readonly PendingImage[],
  ) => Promise<TaskImageOutcome<PendingImage>[]>;
  /** Some are being drawn small (a pick is still settling). */
  preparing: boolean;
}

export const usePendingImages = (max: number): PendingImages => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [items, setItems] = useState<PendingImage[]>([]);
  const [preparing, setPreparing] = useState(0);
  /**
   * The images in the box. The ref is their one source: every change goes through `commit`, which
   * writes it at once and hands React the same list. So the cap counts a settled pick in the moment
   * before React draws it (its reservation is gone by then), no render puts back a list it has not
   * caught up with, and the send takes the images as they are.
   */
  const itemsRef = useRef<PendingImage[]>([]);
  const commit = useCallback((next: (now: PendingImage[]) => PendingImage[]): void => {
    itemsRef.current = next(itemsRef.current);
    setItems(itemsRef.current);
  }, []);
  /** Places taken by picks still being drawn, so two picks never overfill the room. */
  const reserved = useRef(0);
  /** Whether the box is on screen: a pick still being drawn when it goes makes no preview. */
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const item of itemsRef.current) URL.revokeObjectURL(item.previewUrl);
    };
  }, []);

  const patchItem = useCallback(
    (clientFileId: string, patch: Partial<PendingImage>): void => {
      commit((now) =>
        now.map((item) => (item.clientFileId === clientFileId ? { ...item, ...patch } : item)),
      );
    },
    [commit],
  );

  const add = async (files: readonly File[], limit?: number): Promise<PendingImage[]> => {
    const room = Math.min(
      max - itemsRef.current.length - reserved.current,
      limit === undefined ? max : limit - reserved.current,
    );
    const { taken, overflow } = takeImageFiles(files, room);
    if (overflow > 0) {
      toast.warning(t('it.employeeTasks.images.tooMany', { max: formatNumber(max, locale) }));
    }
    const added: PendingImage[] = [];
    if (taken.length === 0) return added;
    reserved.current += taken.length;
    setPreparing((n) => n + 1);
    try {
      await prepareTaskImagesInTurn(taken, {
        live: () => mounted.current,
        settled: () => {
          reserved.current -= 1;
        },
        refused: (reason) =>
          toast.error(
            reason === 'unreadable'
              ? t('it.employeeTasks.unreadableImage')
              : t('it.employeeTasks.images.tooLarge'),
          ),
        ready: (prepared) => {
          const item: PendingImage = {
            clientFileId: newClientId(),
            blob: prepared.blob,
            fileName: prepared.fileName,
            previewUrl: URL.createObjectURL(prepared.blob),
            state: 'ready',
            percent: 0,
            code: null,
          };
          added.push(item);
          commit((now) => [...now, item]);
        },
      });
    } finally {
      setPreparing((n) => n - 1);
    }
    return added;
  };

  const remove = (clientFileId: string): void => {
    const gone = itemsRef.current.find((item) => item.clientFileId === clientFileId);
    if (gone !== undefined) URL.revokeObjectURL(gone.previewUrl);
    commit((now) => now.filter((item) => item.clientFileId !== clientFileId));
  };

  const clear = (): void => {
    for (const item of itemsRef.current) URL.revokeObjectURL(item.previewUrl);
    commit(() => []);
  };

  const send = async (
    taskId: string,
    commentId: string | null,
    only?: readonly PendingImage[],
  ): Promise<TaskImageOutcome<PendingImage>[]> => {
    // Only what is still in the box: one taken off while the rest of its pick was drawn is not sent.
    const toSend =
      only?.filter((image) =>
        itemsRef.current.some((item) => item.clientFileId === image.clientFileId),
      ) ?? itemsRef.current.filter((item) => item.state === 'ready' || item.state === 'failed');
    const outcomes = await uploadTaskImagesInOrder(
      toSend,
      (image, onProgress) =>
        uploadEmployeeTaskImage(
          taskId,
          {
            clientFileId: image.clientFileId,
            blob: image.blob,
            fileName: image.fileName,
            commentId,
          },
          onProgress,
        ),
      (clientFileId, percent) => patchItem(clientFileId, { state: 'uploading', percent }),
    );
    for (const outcome of outcomes) {
      patchItem(
        outcome.image.clientFileId,
        outcome.status === 'refused'
          ? { state: 'refused', code: outcome.code }
          : { state: outcome.status, percent: outcome.status === 'uploaded' ? 100 : 0 },
      );
    }
    return outcomes;
  };

  return { items, add, remove, clear, send, preparing: preparing > 0 };
};

/**
 * The images on their way: each preview, its name and where it stands, with its own progress. While
 * they are being sent (`locked`) none is offered for removal: the send took them all already, so a
 * removal there would take an image off the list and upload it all the same.
 */
export const PendingImageList = ({
  images,
  onRemove,
  locked = false,
}: {
  images: readonly PendingImage[];
  onRemove: (clientFileId: string) => void;
  locked?: boolean;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (images.length === 0) return null;
  const stateText = (image: PendingImage): string => {
    switch (image.state) {
      case 'ready':
        return t('it.employeeTasks.images.waiting');
      case 'uploading':
        // «جارٍ الرفع — 40%»: the percentage in the reader's digits and percent sign.
        return t('it.employeeTasks.images.uploading', {
          percent: formatPercent(image.percent, locale),
        });
      case 'uploaded':
        return t('it.employeeTasks.images.uploaded');
      case 'failed':
        return t('it.employeeTasks.images.failed');
      case 'refused':
        return t('it.employeeTasks.images.refused', {
          reason: errorMessage(new ApiError(image.code ?? 'UNKNOWN', '', 422), locale),
        });
    }
  };
  return (
    <ul className="grid gap-2 sm:grid-cols-2" data-pending-images="">
      {images.map((image) => (
        <li
          key={image.clientFileId}
          data-pending-image={image.state}
          className={cn(
            'flex items-center gap-2 rounded-lg border p-1.5',
            image.state === 'failed' || image.state === 'refused'
              ? 'border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-950/30'
              : 'border-slate-200 dark:border-slate-700',
          )}
        >
          <img
            src={image.previewUrl}
            alt={image.fileName}
            className="h-12 w-16 shrink-0 rounded-md object-cover"
          />
          <div className="min-w-0 flex-1">
            <p
              className="truncate text-xs font-medium text-slate-700 dark:text-slate-200"
              dir="auto"
            >
              {image.fileName}
            </p>
            <p
              className={cn(
                'text-[11px]',
                image.state === 'failed' || image.state === 'refused'
                  ? 'text-red-700 dark:text-red-300'
                  : image.state === 'uploaded'
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-slate-500 dark:text-slate-400',
              )}
            >
              {stateText(image)}
            </p>
            {image.state === 'uploading' && (
              <div
                className="mt-1 h-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={image.percent}
                aria-label={image.fileName}
              >
                <div
                  className="h-full bg-brand-500"
                  style={{ width: `${String(image.percent)}%` }}
                />
              </div>
            )}
          </div>
          {image.state === 'ready' && !locked && (
            <button
              type="button"
              onClick={() => onRemove(image.clientFileId)}
              aria-label={`${t('common.remove')} — ${image.fileName}`}
              title={t('common.remove')}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <TrashIcon className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
};

/** «إضافة صورة»: the device's picker, several at once. */
export const ImagePickButton = ({
  onFiles,
  disabled = false,
  label,
}: {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  label?: string;
}): JSX.Element => {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={TASK_IMAGE_ACCEPT}
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={disabled}
        leftIcon={<ImageIcon className="h-4 w-4" aria-hidden="true" />}
        onClick={() => input.current?.click()}
      >
        {label ?? t('it.employeeTasks.addImage')}
      </Button>
    </>
  );
};

/**
 * What a box needs to take images by drop and by paste (Ctrl+V): its handlers, and whether a drag
 * is over it. A paste with no image in it is the box's own text paste, left alone — and so is one
 * that carries text beside its image into a text field (`pastedImages`).
 */
export const useImageDropAndPaste = (
  onFiles: (files: File[]) => void,
  enabled: boolean,
): {
  over: boolean;
  handlers: {
    onDragOver: (event: DragEvent<HTMLElement>) => void;
    onDragLeave: (event: DragEvent<HTMLElement>) => void;
    onDrop: (event: DragEvent<HTMLElement>) => void;
    onPaste: (event: ClipboardEvent<HTMLElement>) => void;
  };
} => {
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragOver: (event) => {
        if (!enabled || !dragCarriesFiles(event.dataTransfer)) return;
        event.preventDefault();
        if (!over) setOver(true);
      },
      onDragLeave: (event) => {
        const to = event.relatedTarget;
        if (to instanceof Node && event.currentTarget.contains(to)) return;
        setOver(false);
      },
      onDrop: (event) => {
        setOver(false);
        if (!enabled) return;
        const files = filesOf(event.dataTransfer);
        if (files.length === 0) return;
        event.preventDefault();
        onFiles(files);
      },
      onPaste: (event) => {
        if (!enabled) return;
        // Text with a picture beside it, into a text field, is the field's own text paste.
        const files = pastedImages(event.clipboardData, event.target);
        if (files.length === 0) return;
        event.preventDefault();
        onFiles(files);
      },
    },
  };
};

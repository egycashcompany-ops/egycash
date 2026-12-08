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
} from 'react';
import { type ItEmployeeTaskImageDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { ImageIcon, TrashIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { cn } from '../../../shared/lib/cn';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { fetchEmployeeTaskImage, uploadEmployeeTaskImage } from '../api/employee-tasks-api';
import {
  TASK_IMAGE_ACCEPT,
  createTaskImageReader,
  dragCarriesFiles,
  pastedImages,
  prepareTaskImagesInTurn,
  takeImageFiles,
  uploadTaskImagesInOrder,
  type TaskImageOutcome,
  type TaskImageReader,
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
      <Dialog
        open={zoomed !== null}
        onClose={() => setZoomed(null)}
        size="full"
        title={
          zoomedIndex < 0
            ? t('it.employeeTasks.images.full')
            : t('it.employeeTasks.images.open', { n: formatNumber(zoomedIndex + 1, locale) })
        }
      >
        {zoomedUrl !== null && (
          <img
            src={zoomedUrl}
            alt={t('it.employeeTasks.images.full')}
            className="mx-auto max-h-[calc(70vh-2rem)] w-auto max-w-full object-contain"
          />
        )}
      </Dialog>
    </>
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
        return t('it.employeeTasks.images.uploading', {
          percent: formatNumber(image.percent, locale),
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

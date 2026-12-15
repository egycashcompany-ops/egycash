// «مناطق الحضور» — where a phone punch is accepted.
//
// HR draws the areas here, on a map: an outline traced point by point around a building or a
// site, or a centre and a radius for one building. Any employee may punch in from inside any
// ACTIVE area («اى موظف من اى منطقة»); outside every one, the punch is refused and the refusal is
// kept for review. An area can be paused rather than deleted, and a deleted area's past punches
// keep their record.
//
// LAYOUT. From `lg`, the list (and the editor, when an area is open) on the reading-start side and
// a large map beside it, held in view while the list scrolls. On a small screen the map comes
// first and the list under it.
//
// ONE EDITOR. Selecting an area in the list (or on the map) opens it for editing straight away:
// its name, its note and its shape, with «حفظ» sending only what changed. «منطقة جديدة» asks for a
// shape and starts drawing. Changes not yet saved are never thrown away silently: leaving them —
// another area, a new one, closing — asks first.
//
// WHO MAY DRAW. Writing is `attendanceArea.manage`, the key the server's write routes check;
// `attendanceArea.view` alone opens the same list and map to read: no «منطقة جديدة», and selecting
// an area only shows it on the map.
//
// THE MAP IS LAZY. `AreasMap` is the only file here that imports Leaflet; it arrives in its own
// chunk when this page renders, behind a placeholder of the same size. No geocoder: the CSP lets the
// page reach no other origin, so «موقعي الحالي» reads the browser's own location once, and the
// search box takes coordinates as a maps app copies them.
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  ATTENDANCE_AREA_MAX_RADIUS_M,
  type AttendanceAreaDto,
  type AttendanceAreaShape,
  type GeoPoint,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useCan } from '../../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import { useAppSelector } from '../../../../../store';
import { cn } from '../../../../../shared/lib/cn';
import { pluralForm } from '../../../../../shared/lib/plural';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Dialog,
  EmptyState,
  ErrorState,
  LoadingState,
  toast,
} from '../../../../../shared/ui';
import { Input } from '../../../../../shared/ui/form';
import { AlertIcon, PinIcon, PlusIcon, SearchIcon } from '../../../../../shared/ui/icons';
import {
  useAttendanceAreas,
  useCreateAttendanceArea,
  useDeleteAttendanceArea,
  useUpdateAttendanceArea,
} from '../mobile-attendance-api';
import { AreaEditorPanel, AreaServerError } from '../components/AreaEditorPanel';
import type { AreasMapEditing, AreasMapFocus, AreasMapMarker } from '../components/AreasMap';
import {
  AREA_HISTORY_MAX,
  addPoint,
  areaDateTimeText,
  areaNumberText,
  createAreaBody,
  draftIsDirty,
  draftIssues,
  draftOfArea,
  geometryIssues,
  insertPoint,
  isolate,
  movePoint,
  newAreaDraft,
  parseCoordinates,
  removePoint,
  roundPoint,
  sortAreas,
  updateAreaBody,
  type AreaDraft,
  type AreaEditRefusal,
  type AreaEditResult,
} from '../lib/area-geometry';

const AreasMap = lazy(async () => import('../components/AreasMap'));

/** The example the coordinates box shows — the same in both languages: it is what gets typed. */
const COORDINATES_EXAMPLE = '30.0444, 31.2357';

/** The days an area's punch count covers — the server's `punchesLast30Days`. «آخر 30 يومًا». */
const PUNCH_WINDOW_DAYS = 30;

/** «موقعي الحالي» and a typed coordinate are shown this close. */
const POINT_ZOOM = 17;
/** `GeolocationPositionError.PERMISSION_DENIED` — the number, since not every engine has the name. */
const PERMISSION_DENIED = 1;
/** A radius typed far out of range is still drawn (red), but not across half the country. */
const DRAWN_RADIUS_MAX = ATTENDANCE_AREA_MAX_RADIUS_M * 5;
/** The map's height, and its placeholder's while Leaflet loads. */
const MAP_HEIGHT = 'h-[60vh] min-h-[22rem] lg:h-[calc(100vh-13rem)] lg:min-h-[30rem]';
/** Drawing, editing, pausing and deleting an area — the server's write routes check the same key. */
export const MANAGE_AREAS_PERMISSION = 'attendanceArea.manage';

/** What the editor holds: the stored area it started from, the draft, and «تراجع»'s outlines. */
interface Editor {
  /** The stored area being edited, as last loaded or saved; null for a new one. */
  base: AttendanceAreaDto | null;
  draft: AreaDraft;
  /** Earlier outlines, most recent last (polygon only). */
  past: GeoPoint[][];
}

/** Something that would leave unsaved changes behind — asked about first. */
type Leave = { kind: 'select'; areaId: string } | { kind: 'new' } | { kind: 'close' };

type LocateProblem = 'denied' | 'unavailable';

/** A small drawing of each shape, for the shape chooser. */
const ShapeGlyph = ({ shape }: { shape: AttendanceAreaShape }): JSX.Element => (
  <svg
    viewBox="0 0 40 40"
    aria-hidden="true"
    className="h-10 w-10 shrink-0 text-emerald-600 dark:text-emerald-400"
    fill="currentColor"
    fillOpacity={0.15}
    stroke="currentColor"
    strokeWidth={2}
    strokeLinejoin="round"
  >
    {shape === 'polygon' ? (
      <path d="M8 12 L24 6 L34 18 L28 34 L10 30 Z" />
    ) : (
      <>
        <circle cx="20" cy="20" r="14" />
        <circle cx="20" cy="20" r="2" fillOpacity={1} />
      </>
    )}
  </svg>
);

export const AttendanceAreasPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const mayManage = useCan()(MANAGE_AREAS_PERMISSION);

  const areasQuery = useAttendanceAreas();
  const create = useCreateAttendanceArea();
  const update = useUpdateAttendanceArea();
  // Its own mutation, so «إيقاف» has its own spinner and its own error, apart from «حفظ»'s.
  const toggle = useUpdateAttendanceArea();
  const remove = useDeleteAttendanceArea();

  const areas = useMemo(() => sortAreas(areasQuery.data ?? []), [areasQuery.data]);

  const [editor, setEditor] = useState<Editor | null>(null);
  const [attemptedSave, setAttemptedSave] = useState(false);
  const [attemptedFinish, setAttemptedFinish] = useState(false);
  const [refusal, setRefusal] = useState<AreaEditRefusal | null>(null);
  const [leaving, setLeaving] = useState<Leave | null>(null);
  const [choosingShape, setChoosingShape] = useState(false);
  const [deleting, setDeleting] = useState<AttendanceAreaDto | null>(null);
  /** The area a reader (no `manage`) picked: shown on the map, never opened for editing. */
  const [viewedId, setViewedId] = useState<string | null>(null);

  const [focus, setFocus] = useState<AreasMapFocus | null>(null);
  const focusSeq = useRef(0);
  const [marker, setMarker] = useState<AreasMapMarker | null>(null);
  const [locating, setLocating] = useState<'view' | 'center' | null>(null);
  const [locateProblem, setLocateProblem] = useState<LocateProblem | null>(null);
  const [coordinates, setCoordinates] = useState('');
  const [coordinatesInvalid, setCoordinatesInvalid] = useState(false);
  const mapColumn = useRef<HTMLDivElement | null>(null);

  const selectedId = editor?.base?.id ?? viewedId;
  const draft = editor?.draft ?? null;
  const issues = draft === null ? [] : draftIssues(draft);
  const dirty = editor !== null && draftIsDirty(editor.base, editor.draft);
  const saving = create.isPending || update.isPending;
  const saveError = editor?.base === null ? create.error : update.error;

  // ── Moving the map ──────────────────────────────────────────────────────────
  const nextSeq = (): number => {
    focusSeq.current += 1;
    return focusSeq.current;
  };
  const focusArea = (areaId: string): void => setFocus({ seq: nextSeq(), kind: 'area', areaId });
  const focusPoint = (point: GeoPoint): void =>
    setFocus({ seq: nextSeq(), kind: 'point', lat: point.lat, lng: point.lng, zoom: POINT_ZOOM });

  /** On a small screen the map is above the list: bring it into view for what was picked. */
  const showMap = (): void => {
    if (typeof window === 'undefined' || window.matchMedia('(min-width: 1024px)').matches) return;
    mapColumn.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ── Opening and leaving the editor ──────────────────────────────────────────
  const resetFeedback = (): void => {
    setAttemptedSave(false);
    setAttemptedFinish(false);
    setRefusal(null);
    create.reset();
    update.reset();
    toggle.reset();
  };

  const openArea = (area: AttendanceAreaDto): void => {
    setEditor({ base: area, draft: draftOfArea(area), past: [] });
    resetFeedback();
    focusArea(area.id);
  };

  const openNew = (shape: AttendanceAreaShape): void => {
    setChoosingShape(false);
    setEditor({ base: null, draft: newAreaDraft(shape), past: [] });
    resetFeedback();
    showMap();
  };

  const closeEditor = (): void => {
    setEditor(null);
    resetFeedback();
  };

  const run = (action: Leave): void => {
    if (action.kind === 'new') {
      setChoosingShape(true);
      return;
    }
    if (action.kind === 'close') {
      closeEditor();
      return;
    }
    const area = areas.find((a) => a.id === action.areaId);
    if (area === undefined) return;
    openArea(area);
    showMap();
  };

  /** Do it now, or — with changes not saved — once the person agrees to drop them. */
  const leaveTo = (action: Leave): void => {
    if (dirty && !saving) setLeaving(action);
    else if (!saving) run(action);
  };

  const selectArea = (areaId: string): void => {
    if (!mayManage) {
      setViewedId(areaId);
      focusArea(areaId);
      showMap();
      return;
    }
    if (areaId === selectedId) {
      focusArea(areaId);
      showMap();
      return;
    }
    leaveTo({ kind: 'select', areaId });
  };

  // The list came back (a save, a toggle, another person's edit): follow the stored area. A draft
  // with no changes takes the new version; one with changes keeps them, measured against it.
  useEffect(() => {
    const data = areasQuery.data;
    const base = editor?.base ?? null;
    if (data === undefined || base === null) return;
    const fresh = data.find((a) => a.id === base.id);
    if (fresh === undefined) {
      // Deleted elsewhere. Unsaved changes stay on screen; «حفظ» will say the area is gone.
      if (editor !== null && !draftIsDirty(editor.base, editor.draft)) closeEditor();
      return;
    }
    if (fresh.updatedAt === base.updatedAt && fresh.isActive === base.isActive) return;
    setEditor((e) => {
      if (e === null || e.base === null || e.base.id !== fresh.id) return e;
      return draftIsDirty(e.base, e.draft)
        ? { ...e, base: fresh }
        : { base: fresh, draft: draftOfArea(fresh), past: [] };
    });
    // Runs when the list changes; the editor it reads is the one on screen then.
  }, [areasQuery.data]);

  // ── Changing the draft ──────────────────────────────────────────────────────
  const changeDraft = (change: Partial<AreaDraft>): void =>
    setEditor((e) => (e === null ? e : { ...e, draft: { ...e.draft, ...change } }));

  /** One step on the outline, kept for «تراجع» — or the reason it was not taken. */
  const reshape = (step: (points: readonly GeoPoint[]) => AreaEditResult): void => {
    if (editor === null || saving) return;
    const result = step(editor.draft.points);
    if (!result.ok) {
      setRefusal(result.reason);
      return;
    }
    setRefusal(null);
    setEditor((e) =>
      e === null
        ? e
        : {
            ...e,
            draft: { ...e.draft, points: result.points },
            past: [...e.past, e.draft.points].slice(-AREA_HISTORY_MAX),
          },
    );
  };

  const onAddPoint = (point: GeoPoint): void => {
    if (editor === null || saving) return;
    const result = addPoint(editor.draft.points, point);
    // The second click of a double click lands on the point the first one added: not a refusal.
    if (!result.ok && result.reason === 'DUPLICATE_POINT') return;
    reshape(() => result);
  };

  const onRemovePoint = (index: number): void =>
    reshape((points) =>
      // An outline still being drawn has no minimum yet.
      editor?.draft.drawing === true
        ? { ok: true, points: points.filter((_, i) => i !== index) }
        : removePoint(points, index),
    );

  const undo = (): void => {
    setRefusal(null);
    setEditor((e) => {
      const previous = e?.past[e.past.length - 1];
      if (e === null || previous === undefined) return e;
      return { ...e, draft: { ...e.draft, points: previous }, past: e.past.slice(0, -1) };
    });
  };

  const finishDrawing = (): void => {
    if (editor === null || editor.draft.points.length < 3) return;
    if (geometryIssues(editor.draft).length > 0) {
      setAttemptedFinish(true);
      return;
    }
    setAttemptedFinish(false);
    setRefusal(null);
    changeDraft({ drawing: false });
  };

  const redraw = (): void => {
    setRefusal(null);
    setAttemptedFinish(false);
    setEditor((e) =>
      e === null
        ? e
        : {
            ...e,
            draft: { ...e.draft, points: [], drawing: true },
            past: [...e.past, e.draft.points].slice(-AREA_HISTORY_MAX),
          },
    );
  };

  const placeCenter = (point: GeoPoint): void => {
    if (saving) return;
    const first = editor?.draft.center === null;
    changeDraft({ center: roundPoint(point) });
    // A centre placed on a city-wide view would leave a circle a few pixels wide: go to it.
    if (first) focusPoint(point);
  };

  // ── «موقعي الحالي» — the browser's location, read once ──────────────────────
  const locate = (purpose: 'view' | 'center'): void => {
    if (locating !== null) return;
    setLocateProblem(null);
    if (typeof navigator === 'undefined' || typeof navigator.geolocation === 'undefined') {
      setLocateProblem('unavailable');
      return;
    }
    setLocating(purpose);
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setLocating(null);
          const { latitude, longitude, accuracy } = position.coords;
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
            setLocateProblem('unavailable');
            return;
          }
          const point = roundPoint({ lat: latitude, lng: longitude });
          setMarker({ ...point, accuracyMeters: Number.isFinite(accuracy) ? accuracy : null });
          focusPoint(point);
          if (purpose === 'center') {
            setEditor((e) =>
              e === null || e.draft.shape !== 'circle'
                ? e
                : { ...e, draft: { ...e.draft, center: point } },
            );
          }
        },
        (error) => {
          setLocating(null);
          setLocateProblem(error.code === PERMISSION_DENIED ? 'denied' : 'unavailable');
        },
        { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
      );
    } catch {
      setLocating(null);
      setLocateProblem('unavailable');
    }
  };

  const goToCoordinates = (): void => {
    const point = parseCoordinates(coordinates);
    if (point === null) {
      setCoordinatesInvalid(true);
      return;
    }
    setCoordinatesInvalid(false);
    setMarker({ ...point, accuracyMeters: null });
    focusPoint(point);
  };

  // ── Saving, pausing, deleting ───────────────────────────────────────────────
  const afterSave = (saved: AttendanceAreaDto): void => {
    setEditor({ base: saved, draft: draftOfArea(saved), past: [] });
    setAttemptedSave(false);
    setAttemptedFinish(false);
    setRefusal(null);
  };

  const save = (): void => {
    if (editor === null || saving) return;
    setAttemptedSave(true);
    if (draftIssues(editor.draft).length > 0) return;
    const { base, draft: current } = editor;
    if (base === null) {
      const body = createAreaBody(current);
      if (body === null) return;
      create.mutate(body, {
        onSuccess: (saved) => {
          afterSave(saved);
          toast.success(t('attendance.areas.toast.created', { name: isolate(saved.name) }));
        },
      });
      return;
    }
    const body = updateAreaBody(base, current);
    if (Object.keys(body).length === 0) return;
    update.mutate(
      { id: base.id, body },
      {
        onSuccess: (saved) => {
          afterSave(saved);
          toast.success(t('attendance.areas.toast.updated', { name: isolate(saved.name) }));
        },
      },
    );
  };

  const discard = (): void => {
    const base = editor?.base ?? null;
    if (base === null) return;
    setEditor({ base, draft: draftOfArea(base), past: [] });
    resetFeedback();
  };

  const toggleActive = (): void => {
    const area = editor?.base ?? null;
    if (area === null || toggle.isPending) return;
    toggle.mutate(
      { id: area.id, body: { isActive: !area.isActive } },
      {
        onSuccess: (saved) => {
          setEditor((e) => (e !== null && e.base?.id === saved.id ? { ...e, base: saved } : e));
          toast.success(
            t(
              saved.isActive ? 'attendance.areas.toast.activated' : 'attendance.areas.toast.paused',
              {
                name: isolate(saved.name),
              },
            ),
          );
        },
      },
    );
  };

  const closeDelete = (): void => {
    if (remove.isPending) return;
    setDeleting(null);
    remove.reset();
  };

  const confirmDelete = (): void => {
    const target = deleting;
    if (target === null) return;
    remove.mutate(target.id, {
      onSuccess: () => {
        setDeleting(null);
        remove.reset();
        setEditor((e) => (e?.base?.id === target.id ? null : e));
        toast.success(t('attendance.areas.toast.deleted', { name: isolate(target.name) }));
      },
    });
  };

  // ── What the map is told ────────────────────────────────────────────────────
  const shapeIssues = draft === null ? [] : geometryIssues(draft);
  const drawingOutline = draft?.shape === 'polygon' && draft.drawing;
  const showShapeIssues =
    attemptedSave || attemptedFinish || (draft?.shape === 'polygon' && !draft.drawing);
  const editing: AreasMapEditing | null =
    editor === null || draft === null
      ? null
      : {
          areaId: editor.base?.id ?? null,
          shape: draft.shape,
          points: draft.points,
          drawing: draft.drawing,
          center: draft.center,
          radiusMeters:
            Number.isFinite(draft.radiusMeters) && draft.radiusMeters > 0
              ? Math.min(draft.radiusMeters, DRAWN_RADIUS_MAX)
              : null,
          isActive: editor.base?.isActive ?? true,
          // Red once it is judged: a closed outline, or «إنهاء الرسم» / «حفظ» pressed on an open one.
          invalid:
            (!drawingOutline || attemptedFinish || attemptedSave) &&
            shapeIssues.some((issue) => issue !== 'NO_CENTER' && issue !== 'TOO_FEW_POINTS'),
          onAddPoint,
          onMovePoint: (index, point) =>
            reshape((points) => ({ ok: true, points: movePoint(points, index, point) })),
          onInsertPoint: (edgeIndex, point) =>
            reshape((points) => insertPoint(points, edgeIndex, point)),
          onRemovePoint,
          onFinishDrawing: finishDrawing,
          onPlaceCenter: placeCenter,
        };

  // ── Words ───────────────────────────────────────────────────────────────────
  const loaded = areasQuery.data !== undefined;
  const noneActive = loaded && areas.length > 0 && !areas.some((area) => area.isActive);
  const countText = (n: number): string =>
    t(`attendance.areas.count.${pluralForm(locale, n)}`, { count: areaNumberText(n, locale) });
  // The window is the server's own (`punchesLast30Days`): a figure in the reader's digits, as
  // the count beside it is, never one written into the text.
  const punchesText = (n: number): string =>
    n === 0
      ? t('attendance.areas.punches.none', { days: PUNCH_WINDOW_DAYS })
      : t(`attendance.areas.punches.${pluralForm(locale, n)}`, {
          count: areaNumberText(n, locale),
          days: PUNCH_WINDOW_DAYS,
        });
  const updatedText = (area: AttendanceAreaDto): string => {
    const when = areaDateTimeText(area.updatedAt, locale);
    return area.updatedByName === null || area.updatedByName.trim() === ''
      ? t('attendance.areas.updatedNoName', { when })
      : t('attendance.areas.updated', { who: isolate(area.updatedByName), when });
  };

  const newButton = mayManage ? (
    <Button leftIcon={<PlusIcon className="h-4 w-4" />} onClick={() => leaveTo({ kind: 'new' })}>
      {t('attendance.areas.new')}
    </Button>
  ) : undefined;

  let list: JSX.Element;
  if (areasQuery.isLoading) {
    list = <LoadingState />;
  } else if (areasQuery.isError && !loaded) {
    list = <ErrorState error={areasQuery.error} onRetry={() => void areasQuery.refetch()} />;
  } else if (areas.length === 0) {
    list = (
      <EmptyState
        title={t('attendance.areas.empty.title')}
        description={t('attendance.areas.empty.description')}
        icon={<PinIcon className="h-10 w-10" />}
        action={editor === null ? newButton : undefined}
      />
    );
  } else {
    list = (
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {areas.map((area) => {
          const selected = area.id === selectedId;
          return (
            <li key={area.id}>
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => selectArea(area.id)}
                className={cn(
                  'block w-full border-s-4 px-4 py-3 text-start transition-colors',
                  selected
                    ? 'border-emerald-500 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/30'
                    : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60',
                )}
              >
                <span className="flex items-start justify-between gap-2">
                  <span
                    dir="auto"
                    className="min-w-0 truncate text-sm font-semibold text-slate-900 dark:text-slate-50"
                  >
                    {area.name}
                  </span>
                  <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                    <Badge size="sm" tone="neutral">
                      {t(`attendance.areas.shape.${area.shape}`)}
                    </Badge>
                    <Badge size="sm" tone={area.isActive ? 'success' : 'warning'}>
                      {t(
                        area.isActive
                          ? 'attendance.areas.status.active'
                          : 'attendance.areas.status.paused',
                      )}
                    </Badge>
                  </span>
                </span>
                <span className="mt-1 block text-xs text-slate-600 dark:text-slate-300">
                  {punchesText(area.punchesLast30Days)}
                </span>
                <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                  {updatedText(area)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <PageContainer>
      <PageHeader
        title={t('attendance.areas.title')}
        figures={
          loaded && areas.length > 0 ? (
            <Badge tone="neutral">{countText(areas.length)}</Badge>
          ) : undefined
        }
        actions={newButton}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(20rem,24rem)_minmax(0,1fr)] lg:items-start">
        {/* The list (and the editor): after the map on a small screen, beside it from `lg`. */}
        <div className="order-2 min-w-0 space-y-4 lg:order-none">
          {mayManage && editor !== null && draft !== null && (
            <AreaEditorPanel
              draft={draft}
              area={editor.base}
              issues={issues}
              showFieldIssues={attemptedSave}
              showShapeIssues={showShapeIssues}
              refusal={refusal}
              dirty={dirty}
              canUndo={draft.shape === 'polygon' && editor.past.length > 0}
              saving={saving}
              saveError={saveError}
              toggling={toggle.isPending}
              toggleError={toggle.error}
              locating={locating === 'center'}
              onNameChange={(name) => changeDraft({ name })}
              onNoteChange={(note) => changeDraft({ note })}
              onRadiusChange={(radiusMeters) => changeDraft({ radiusMeters })}
              onUndo={undo}
              onFinishDrawing={finishDrawing}
              onRedraw={redraw}
              onCenterAtMyLocation={() => locate('center')}
              onSave={save}
              onDiscard={discard}
              onClose={() => leaveTo({ kind: 'close' })}
              onToggleActive={toggleActive}
              onDelete={() => {
                if (editor.base !== null) setDeleting(editor.base);
              }}
            />
          )}

          <Card className="overflow-hidden">
            <CardHeader
              title={t('attendance.areas.list.title')}
              description={t('attendance.areas.list.hint')}
            />
            {noneActive && (
              <p
                role="status"
                className="mx-4 mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
              >
                <AlertIcon className="mt-px h-4 w-4 shrink-0" />
                <span>{t('attendance.areas.noActive')}</span>
              </p>
            )}
            {list}
          </Card>
        </div>

        {/* The map, first on a small screen; held in view beside the list from `lg`. */}
        <div
          ref={mapColumn}
          className="order-1 min-w-0 scroll-mt-4 space-y-2 lg:sticky lg:top-4 lg:order-none"
        >
          <div className="flex flex-wrap items-start gap-2">
            <form
              role="search"
              className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:max-w-md sm:flex-1"
              onSubmit={(event) => {
                event.preventDefault();
                goToCoordinates();
              }}
            >
              <label htmlFor="attendance-area-coordinates" className="sr-only">
                {t('attendance.areas.map.coordinates')}
              </label>
              <Input
                id="attendance-area-coordinates"
                dir="ltr"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                placeholder={COORDINATES_EXAMPLE}
                value={coordinates}
                error={coordinatesInvalid}
                aria-describedby={
                  coordinatesInvalid ? 'attendance-area-coordinates-error' : undefined
                }
                onChange={(event) => {
                  setCoordinates(event.target.value);
                  if (coordinatesInvalid) setCoordinatesInvalid(false);
                }}
                className="min-w-0 flex-1 font-mono"
              />
              <Button
                type="submit"
                variant="secondary"
                leftIcon={<SearchIcon className="h-4 w-4" />}
                disabled={coordinates.trim() === ''}
              >
                {t('attendance.areas.map.go')}
              </Button>
            </form>
            <Button
              variant="secondary"
              className="w-full sm:w-auto"
              leftIcon={<PinIcon className="h-4 w-4" />}
              loading={locating === 'view'}
              disabled={locating === 'center'}
              onClick={() => locate('view')}
            >
              {locating === 'view'
                ? t('attendance.areas.map.locating')
                : t('attendance.areas.map.myLocation')}
            </Button>
          </div>
          {coordinatesInvalid && (
            <p
              id="attendance-area-coordinates-error"
              className="text-xs text-red-600 dark:text-red-400"
            >
              {t('attendance.areas.map.coordinatesInvalid', { example: COORDINATES_EXAMPLE })}
            </p>
          )}
          {locateProblem !== null && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {t(
                locateProblem === 'denied'
                  ? 'attendance.areas.map.locationDenied'
                  : 'attendance.areas.map.locationUnavailable',
              )}
            </p>
          )}
          {marker !== null &&
            marker.accuracyMeters !== null &&
            marker.accuracyMeters !== undefined &&
            locateProblem === null && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('attendance.areas.map.accuracy', {
                  meters: areaNumberText(marker.accuracyMeters, locale),
                })}
              </p>
            )}
          <Suspense
            fallback={
              <div
                className={cn(
                  MAP_HEIGHT,
                  'animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800',
                )}
              />
            }
          >
            <AreasMap
              className={MAP_HEIGHT}
              areas={areas}
              selectedId={selectedId}
              onSelect={selectArea}
              editing={editing}
              marker={marker}
              focus={focus}
            />
          </Suspense>
        </div>
      </div>

      {/* «منطقة جديدة» — which shape. */}
      <Dialog
        open={choosingShape}
        onClose={() => setChoosingShape(false)}
        title={t('attendance.areas.choose.title')}
        size="sm"
      >
        <div className="grid gap-3">
          {(['polygon', 'circle'] as const).map((shape) => (
            <button
              key={shape}
              type="button"
              onClick={() => openNew(shape)}
              className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 text-start transition-colors hover:border-emerald-400 hover:bg-emerald-50/60 dark:border-slate-700 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/30"
            >
              <ShapeGlyph shape={shape} />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {t(`attendance.areas.shape.${shape}`)}
                </span>
                <span className="mt-0.5 block text-xs leading-5 text-slate-500 dark:text-slate-400">
                  {t(`attendance.areas.choose.${shape}Hint`)}
                </span>
              </span>
            </button>
          ))}
        </div>
      </Dialog>

      {/* Leaving changes that are not saved. */}
      <Dialog
        open={leaving !== null}
        onClose={() => setLeaving(null)}
        title={t('attendance.areas.discard.title')}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setLeaving(null)}>
              {t('attendance.areas.discard.keep')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const action = leaving;
                setLeaving(null);
                if (action !== null) run(action);
              }}
            >
              {t('attendance.areas.editor.discard')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {editor?.base === null || editor?.base === undefined
            ? t('attendance.areas.discard.bodyNew')
            : t('attendance.areas.discard.body', { name: isolate(editor.base.name) })}
        </p>
      </Dialog>

      {/* «حذف» — past punches keep their record. */}
      <Dialog
        open={deleting !== null}
        onClose={closeDelete}
        title={t('attendance.areas.delete.title')}
        size="sm"
        dismissOnOutsideClick={!remove.isPending}
        footer={
          <>
            <Button variant="secondary" disabled={remove.isPending} onClick={closeDelete}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
              {t('attendance.areas.delete.confirm')}
            </Button>
          </>
        }
      >
        {deleting !== null && (
          <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
            <p>{t('attendance.areas.delete.body', { name: isolate(deleting.name) })}</p>
            {deleting.isActive && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('attendance.areas.delete.pauseInstead')}
              </p>
            )}
            <AreaServerError title={t('attendance.areas.delete.failed')} error={remove.error} />
          </div>
        )}
      </Dialog>
    </PageContainer>
  );
};

export default AttendanceAreasPage;

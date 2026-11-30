// The side panel of «مناطق الحضور» while an area is drawn or edited: its name and note, the
// shape's own controls (an outline's «تراجع» and «إنهاء الرسم»; a circle's centre and radius),
// «إيقاف»/«تفعيل», «حذف», and «حفظ».
//
// Presentational: the page holds the draft and the mutations and hands down what to show; every
// control reports back through a callback. What is wrong with the draft is decided by
// `area-geometry.ts` — the panel only words it, next to the control that can fix it. A server
// refusal is said here too, in place, under the fields it is about.
import { type ReactNode } from 'react';
import {
  ATTENDANCE_AREA_MAX_POINTS,
  ATTENDANCE_AREA_MAX_RADIUS_M,
  ATTENDANCE_AREA_MIN_RADIUS_M,
  ATTENDANCE_AREA_NAME_MAX,
  type AttendanceAreaDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { cn } from '../../../../../shared/lib/cn';
import { errorMessage, hasError, validationDetails } from '../../../../../shared/lib/errors';
import { pluralForm } from '../../../../../shared/lib/plural';
import { Badge, Button, Card, StatusBadge } from '../../../../../shared/ui';
import { Field, Input, Textarea } from '../../../../../shared/ui/form';
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  PauseIcon,
  PinIcon,
  PlayIcon,
  ResetIcon,
  TrashIcon,
  UndoIcon,
} from '../../../../../shared/ui/icons';
import {
  ATTENDANCE_AREA_NOTE_MAX,
  FIELD_ISSUES,
  areaNumberText,
  coordinatesText,
  type AreaDraft,
  type AreaDraftIssue,
  type AreaEditRefusal,
} from '../lib/area-geometry';

/** The numbers an issue's or a refusal's sentence names. */
const issueParams = (locale: Locale): Record<string, string> => ({
  min: areaNumberText(ATTENDANCE_AREA_MIN_RADIUS_M, locale),
  max: areaNumberText(ATTENDANCE_AREA_MAX_RADIUS_M, locale),
  nameMax: areaNumberText(ATTENDANCE_AREA_NAME_MAX, locale),
  noteMax: areaNumberText(ATTENDANCE_AREA_NOTE_MAX, locale),
  pointsMax: areaNumberText(ATTENDANCE_AREA_MAX_POINTS, locale),
});

/** A server refusal, in place: the friendly message, then what the server said about each field. */
export const AreaServerError = ({
  title,
  error,
}: {
  title: string;
  error: unknown;
}): JSX.Element | null => {
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (!hasError(error)) return null;
  const details = validationDetails(error);
  return (
    <div
      role="alert"
      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
    >
      <p className="font-medium">{title}</p>
      <p className="mt-0.5">{errorMessage(error, locale)}</p>
      {details.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 ps-5 text-xs">
          {details.map((detail, index) => (
            // The server's own words, in whichever language it wrote them.
            <li key={`${detail.field ?? ''}-${String(index)}`} dir="auto">
              {detail.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const Notice = ({
  tone,
  children,
}: {
  tone: 'warning' | 'danger';
  children: ReactNode;
}): JSX.Element => (
  <p
    role={tone === 'danger' ? 'alert' : 'status'}
    className={cn(
      'flex items-start gap-2 rounded-lg px-3 py-2 text-xs',
      tone === 'danger'
        ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
        : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
    )}
  >
    <AlertIcon className="mt-px h-4 w-4 shrink-0" />
    <span>{children}</span>
  </p>
);

export interface AreaEditorPanelProps {
  draft: AreaDraft;
  /** The stored area this draft edits; null while a new one is drawn. */
  area: AttendanceAreaDto | null;
  /** Everything that keeps the draft from being saved (`draftIssues`). */
  issues: readonly AreaDraftIssue[];
  /** «حفظ» was pressed: the name's issues are said too, not only the shape's. */
  showFieldIssues: boolean;
  /** Say the shape's issues — once the outline is closed, or «إنهاء الرسم» / «حفظ» was pressed. */
  showShapeIssues: boolean;
  /** Why the last point was not added or removed, until the next change. */
  refusal: AreaEditRefusal | null;
  dirty: boolean;
  canUndo: boolean;
  saving: boolean;
  saveError: unknown;
  toggling: boolean;
  toggleError: unknown;
  /** The person's location is being read (a circle's «المركز عند موقعي الحالي»). */
  locating: boolean;
  onNameChange: (name: string) => void;
  onNoteChange: (note: string) => void;
  /** What was typed or slid, possibly out of range or NaN — the issues say so. */
  onRadiusChange: (radiusMeters: number) => void;
  onUndo: () => void;
  onFinishDrawing: () => void;
  onRedraw: () => void;
  onCenterAtMyLocation: () => void;
  onSave: () => void;
  /** Put the draft back as stored (an existing area with changes). */
  onDiscard: () => void;
  /** Leave the editor: cancel a new area, or deselect a stored one. */
  onClose: () => void;
  onToggleActive: () => void;
  onDelete: () => void;
}

export const AreaEditorPanel = (props: AreaEditorPanelProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { draft, area, issues } = props;
  const params = issueParams(locale);
  const say = (issue: AreaDraftIssue): string => t(`attendance.areas.issue.${issue}`, params);

  const fieldIssue = (field: 'name' | 'note'): string | undefined => {
    if (!props.showFieldIssues) return undefined;
    const wanted: AreaDraftIssue[] =
      field === 'name' ? ['NAME_REQUIRED', 'NAME_TOO_LONG'] : ['NOTE_TOO_LONG'];
    const found = issues.find((issue) => wanted.includes(issue));
    return found === undefined ? undefined : say(found);
  };

  const shapeIssues = issues.filter(
    (issue) => !FIELD_ISSUES.includes(issue) && issue !== 'RADIUS_OUT_OF_RANGE',
  );
  const radiusIssue = issues.includes('RADIUS_OUT_OF_RANGE')
    ? say('RADIUS_OUT_OF_RANGE')
    : undefined;
  const busy = props.saving || props.toggling;
  const isNew = area === null;
  const pointCount = draft.points.length;
  const radiusValue = Number.isFinite(draft.radiusMeters) ? String(draft.radiusMeters) : '';
  const sliderValue = Number.isFinite(draft.radiusMeters)
    ? Math.min(
        ATTENDANCE_AREA_MAX_RADIUS_M,
        Math.max(ATTENDANCE_AREA_MIN_RADIUS_M, draft.radiusMeters),
      )
    : ATTENDANCE_AREA_MIN_RADIUS_M;

  return (
    <Card className="overflow-hidden">
      {/* ── Header: what is being edited, and the actions on the stored area ── */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
        <div className="min-w-0 space-y-1.5">
          <h2
            dir={isNew ? undefined : 'auto'}
            className="truncate text-sm font-semibold text-slate-900 dark:text-slate-50"
          >
            {isNew ? t('attendance.areas.new') : area.name}
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge size="sm" tone="neutral">
              {t(`attendance.areas.shape.${draft.shape}`)}
            </Badge>
            {!isNew && (
              <StatusBadge
                tone={area.isActive ? 'success' : 'warning'}
                label={t(
                  area.isActive
                    ? 'attendance.areas.status.active'
                    : 'attendance.areas.status.paused',
                )}
              />
            )}
            {props.dirty && !isNew && (
              <Badge size="sm" tone="warning">
                {t('attendance.areas.editor.unsaved')}
              </Badge>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={props.onClose}
          aria-label={t('common.close')}
          className="-me-1 shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4 px-4 py-4">
        {!isNew && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={area.isActive ? 'ghost-warning' : 'ghost-brand'}
              leftIcon={
                area.isActive ? <PauseIcon className="h-4 w-4" /> : <PlayIcon className="h-4 w-4" />
              }
              loading={props.toggling}
              disabled={props.saving}
              onClick={props.onToggleActive}
            >
              {t(
                area.isActive
                  ? 'attendance.areas.editor.pause'
                  : 'attendance.areas.editor.activate',
              )}
            </Button>
            <Button
              size="sm"
              variant="ghost-danger"
              leftIcon={<TrashIcon className="h-4 w-4" />}
              disabled={busy}
              onClick={props.onDelete}
            >
              {t('common.delete')}
            </Button>
          </div>
        )}
        {!isNew && !area.isActive && (
          <Notice tone="warning">{t('attendance.areas.editor.pausedNote')}</Notice>
        )}
        <AreaServerError
          title={t('attendance.areas.editor.toggleFailed')}
          error={props.toggleError}
        />

        {/* ── The shape ── */}
        <section
          aria-label={t(`attendance.areas.shape.${draft.shape}`)}
          className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-800/40"
        >
          {draft.shape === 'polygon' ? (
            <>
              <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
                {t(
                  draft.drawing
                    ? 'attendance.areas.editor.polygon.drawing'
                    : 'attendance.areas.editor.polygon.editing',
                )}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  {pointCount === 0
                    ? t('attendance.areas.editor.points.none')
                    : t(`attendance.areas.editor.points.${pluralForm(locale, pointCount)}`, {
                        count: areaNumberText(pointCount, locale),
                      })}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<UndoIcon className="h-4 w-4" />}
                    disabled={!props.canUndo || props.saving}
                    onClick={props.onUndo}
                  >
                    {t('attendance.areas.editor.undo')}
                  </Button>
                  {draft.drawing ? (
                    <Button
                      size="sm"
                      leftIcon={<CheckIcon className="h-4 w-4" />}
                      disabled={pointCount < 3 || props.saving}
                      onClick={props.onFinishDrawing}
                    >
                      {t('attendance.areas.editor.finish')}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<ResetIcon className="h-4 w-4" />}
                      disabled={props.saving}
                      onClick={props.onRedraw}
                    >
                      {t('attendance.areas.editor.redraw')}
                    </Button>
                  )}
                </div>
              </div>
            </>
          ) : (
            <>
              <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
                {t(
                  draft.center === null
                    ? 'attendance.areas.editor.circle.place'
                    : 'attendance.areas.editor.circle.editing',
                )}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {t('attendance.areas.editor.circle.center')}
                  </span>{' '}
                  {draft.center === null ? (
                    <span>—</span>
                  ) : (
                    <span dir="ltr" className="font-mono">
                      {coordinatesText(draft.center)}
                    </span>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<PinIcon className="h-4 w-4" />}
                  loading={props.locating}
                  disabled={props.saving}
                  onClick={props.onCenterAtMyLocation}
                >
                  {t('attendance.areas.editor.circle.useMyLocation')}
                </Button>
              </div>
              <Field
                label={t('attendance.areas.editor.radius')}
                htmlFor="attendance-area-radius"
                required
                error={radiusIssue}
                hint={t('attendance.areas.editor.radiusHint', params)}
              >
                <div className="flex items-center gap-3">
                  {/* The box's width is its wrapper's: the control itself is always `w-full`. */}
                  <div className="w-24 shrink-0">
                    <Input
                      id="attendance-area-radius"
                      rule="integer"
                      inputMode="numeric"
                      dir="ltr"
                      className="text-center"
                      value={radiusValue}
                      error={radiusIssue !== undefined}
                      disabled={props.saving}
                      onChange={(event) => {
                        const text = event.target.value.trim();
                        props.onRadiusChange(text === '' ? Number.NaN : Number(text));
                      }}
                    />
                  </div>
                  <input
                    type="range"
                    min={ATTENDANCE_AREA_MIN_RADIUS_M}
                    max={ATTENDANCE_AREA_MAX_RADIUS_M}
                    step={5}
                    value={sliderValue}
                    disabled={props.saving}
                    aria-label={t('attendance.areas.editor.radiusSlider')}
                    onChange={(event) => props.onRadiusChange(Number(event.target.value))}
                    className="h-2 min-w-0 flex-1 cursor-pointer accent-emerald-600"
                  />
                </div>
              </Field>
            </>
          )}

          {props.refusal !== null && (
            <Notice tone="warning">{t(`attendance.areas.refusal.${props.refusal}`, params)}</Notice>
          )}
          {props.showShapeIssues &&
            shapeIssues.map((issue) => (
              <Notice key={issue} tone="danger">
                {say(issue)}
              </Notice>
            ))}
        </section>

        {/* ── Name and note ── */}
        <Field
          label={t('attendance.areas.editor.name')}
          htmlFor="attendance-area-name"
          required
          error={fieldIssue('name')}
        >
          <Input
            id="attendance-area-name"
            dir="auto"
            value={draft.name}
            maxLength={ATTENDANCE_AREA_NAME_MAX}
            placeholder={t('attendance.areas.editor.namePlaceholder')}
            error={fieldIssue('name') !== undefined}
            disabled={props.saving}
            onChange={(event) => props.onNameChange(event.target.value)}
          />
        </Field>
        <Field
          label={t('attendance.areas.editor.note')}
          htmlFor="attendance-area-note"
          error={fieldIssue('note')}
        >
          <Textarea
            id="attendance-area-note"
            dir="auto"
            rows={2}
            value={draft.note}
            maxLength={ATTENDANCE_AREA_NOTE_MAX}
            error={fieldIssue('note') !== undefined}
            disabled={props.saving}
            onChange={(event) => props.onNoteChange(event.target.value)}
          />
        </Field>

        <AreaServerError title={t('attendance.areas.editor.saveFailed')} error={props.saveError} />
      </div>

      {/* ── Footer ── */}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-4 py-3 dark:border-slate-800">
        {isNew ? (
          <Button variant="secondary" disabled={props.saving} onClick={props.onClose}>
            {t('common.cancel')}
          </Button>
        ) : (
          props.dirty && (
            <Button variant="secondary" disabled={props.saving} onClick={props.onDiscard}>
              {t('attendance.areas.editor.discard')}
            </Button>
          )
        )}
        <Button
          loading={props.saving}
          disabled={props.toggling || (!isNew && !props.dirty)}
          onClick={props.onSave}
        >
          {t('common.save')}
        </Button>
      </div>
    </Card>
  );
};

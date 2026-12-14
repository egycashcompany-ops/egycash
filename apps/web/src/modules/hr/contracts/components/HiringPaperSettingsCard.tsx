// A29 — «بيانات الشركة في أوراق التعيين»: what the hiring papers print about the company, kept
// here and never written into the templates' text. Who represents it in the contract, the
// establishment's insurance number and address and the insured basic wage on «نموذج رقم (1)», the
// payroll bank on the bank letter. The server keeps one row: every save carries the version this
// card read, a stale one is refused (409) and the card reads the latest copy again in place.
//
// Read with `contractTemplate.manage`; changed with it company-wide — the server says which in
// `canEdit`, and the inputs are read-only otherwise. Every figure is Latin: Arabic-Indic typing is
// folded as it is typed, and the server folds again before it stores. The figures' boxes take the
// shared numbers-only rule (`rule="integer"`): a letter is refused with the reason, a pasted
// number's invisible marks are dropped, and an over-long number is shown with its message rather
// than cut short.
import { useEffect, useState, type ChangeEvent } from 'react';
import {
  HIRING_PAPER_SETTING_FIELDS,
  HIRING_PAPER_SETTING_KEYS,
  asciiDigits,
  foldHiringPaperSetting,
  hiringPaperSettingFits,
  isRequiredHiringPaperSetting,
  type HiringPaperSettingDef,
  type HiringPaperSettingGroup,
  type HiringPaperSettingsDto,
  type HiringPaperSettingsValues,
  type Locale,
} from '@ecms/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorState,
  Field,
  Input,
  LoadingState,
  toast,
} from '../../../../shared/ui';
import { ApiError } from '../../../../shared/lib/api-client';
import { errorMessage } from '../../../../shared/lib/errors';
import {
  hiringPaperSettingsKey,
  useHiringPaperSettings,
  useSaveHiringPaperSettings,
} from '../api/contract-queries';
import { toReaderDigits } from '../../../../shared/lib/format';

const GROUPS: readonly HiringPaperSettingGroup[] = ['contract', 'formOne', 'bankLetter'];

/** The eight facts of the DTO, as the card edits them. Pure. */
export const valuesOf = (dto: HiringPaperSettingsDto): HiringPaperSettingsValues =>
  Object.fromEntries(
    HIRING_PAPER_SETTING_KEYS.map((field) => [field, dto[field]]),
  ) as HiringPaperSettingsValues;

/** Is a typed value acceptable to the server? Folded first, as the server folds it. Pure. */
export const settingProblem = (def: HiringPaperSettingDef, typed: string): boolean =>
  !hiringPaperSettingFits(def, foldHiringPaperSetting(typed));

/**
 * Has anything changed that the server would store? Compared as it stores them (folded and
 * trimmed): a space typed at the end is no change, and saves nothing. Pure.
 */
export const draftChanged = (
  draft: HiringPaperSettingsValues,
  saved: HiringPaperSettingsValues,
): boolean =>
  HIRING_PAPER_SETTING_KEYS.some((field) => foldHiringPaperSetting(draft[field]) !== saved[field]);

/** Is the contract's first party incomplete — so no contract is issued? Pure. */
export const firstPartyIncomplete = (values: HiringPaperSettingsValues): boolean =>
  HIRING_PAPER_SETTING_FIELDS.some(
    (def) => isRequiredHiringPaperSetting(def) && foldHiringPaperSetting(values[def.field]) === '',
  );

/** The papers' names in a list, in the reader's language and with its comma. Pure. */
export const paperList = (names: readonly string[], locale: Locale): string =>
  names.join(locale === 'ar' ? '، ' : ', ');

/**
 * A text box: Arabic-Indic digits become Latin as they are typed, and the caret stays where the
 * user is typing (the folding maps one character to one, so it is the same place).
 */
const foldedText = (event: ChangeEvent<HTMLInputElement>): string => {
  const element = event.currentTarget;
  const typed = element.value;
  const folded = asciiDigits(typed);
  if (folded !== typed) {
    const caret = element.selectionStart ?? typed.length;
    element.value = folded;
    try {
      element.setSelectionRange(caret, caret);
    } catch {
      // A box with no caret to place.
    }
  }
  return folded;
};

/** «آخر حفظ»: day/month/year and the time, in Cairo, in Latin figures. Pure. */
export const lastSavedText = (iso: string): string => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '';
  // «6/12/2026 14:05»: day and month without a leading zero, as the company's papers write a date.
  return `${Number(part('day'))}/${Number(part('month'))}/${part('year')} ${part('hour')}:${part('minute')}`;
};

const NOTICE = 'rounded-lg border p-3 text-sm';
const WARN = `${NOTICE} border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200`;
const INFO = `${NOTICE} border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200`;

export const HiringPaperSettingsCard = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const client = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useHiringPaperSettings();
  const save = useSaveHiringPaperSettings();

  // Filled from the first read, at once when it is already cached.
  const [draft, setDraft] = useState<HiringPaperSettingsValues | null>(() =>
    data === undefined ? null : valuesOf(data),
  );
  /** The version the draft was read at — what the next save sends. */
  const [readAt, setReadAt] = useState<number | null>(() => data?.version ?? null);
  const [stale, setStale] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const dirty = draft !== null && data !== undefined && draftChanged(draft, data);

  // The first read fills the card; a later one (somebody else's save, signalled in real time) only
  // while nothing is being typed here — typed work is never overwritten unseen.
  useEffect(() => {
    if (data === undefined) return;
    if (draft === null || (!dirty && data.version !== readAt)) {
      setDraft(valuesOf(data));
      setReadAt(data.version);
    }
  }, [data]);

  if (isLoading || data === undefined || draft === null) {
    // A first read that failed says so, with a retry — never a spinner that turns forever.
    const failed = isError && data === undefined;
    return (
      <Card>
        <CardHeader
          title={t('contracts.paperSettings.title')}
          description={t('contracts.paperSettings.subtitle')}
        />
        <CardBody>
          {failed ? (
            <div data-paper-settings-notice="loadFailed">
              <ErrorState error={error} onRetry={() => void refetch()} />
            </div>
          ) : (
            <LoadingState />
          )}
        </CardBody>
      </Card>
    );
  }

  const invalid = HIRING_PAPER_SETTING_FIELDS.some((def) => settingProblem(def, draft[def.field]));

  /** Saved elsewhere meanwhile: overwrite nothing — read the latest copy and show it. */
  const reread = async (): Promise<void> => {
    setStale(true);
    await client.refetchQueries({ queryKey: hiringPaperSettingsKey, exact: true });
    const fresh = client.getQueryData<HiringPaperSettingsDto>(hiringPaperSettingsKey);
    if (fresh !== undefined) {
      setDraft(valuesOf(fresh));
      setReadAt(fresh.version);
    }
  };

  const onSave = async (): Promise<void> => {
    setFailure(null);
    setStale(false);
    try {
      const saved = await save.mutateAsync({
        ...draft,
        ...(readAt === null ? {} : { version: readAt }),
      });
      setDraft(valuesOf(saved));
      setReadAt(saved.version);
      // A toast's title is one line, cut short past its width: the title is short, and what the
      // save changes is its description, which wraps.
      toast.success(t('contracts.paperSettings.savedTitle'), t('contracts.paperSettings.saved'));
    } catch (error) {
      if (error instanceof ApiError && error.code === 'STALE_DOCUMENT') await reread();
      else setFailure(errorMessage(error, locale));
    }
  };

  // What is typed while a save is out would be overwritten by the saved copy: the boxes wait.
  const locked = !data.canEdit || save.isPending;

  const field = (def: HiringPaperSettingDef): JSX.Element => {
    const digits = def.kind === 'digits';
    const wrong = settingProblem(def, draft[def.field]);
    const id = `paper-setting-${def.field}`;
    return (
      <Field
        key={def.field}
        htmlFor={id}
        label={t(`contracts.paperSettings.field.${def.field}`)}
        required={isRequiredHiringPaperSetting(def)}
        hint={t(`contracts.paperSettings.hint.${def.field}`)}
        error={
          wrong
            ? t(
                digits
                  ? `contracts.paperSettings.invalid.${def.field}`
                  : 'contracts.paperSettings.invalid.text',
              )
            : undefined
        }
        {...(digits ? {} : { className: 'sm:col-span-2' })}
      >
        {digits ? (
          // Numbers only, left to right, the numeric keyboard — the shared rule, which also folds
          // Arabic-Indic figures and drops a pasted number's marks. No `maxLength`: a number too
          // long is kept and its message shown, never cut short in silence.
          <Input
            id={id}
            rule="integer"
            value={draft[def.field]}
            disabled={locked}
            error={wrong}
            onChange={(e) => setDraft({ ...draft, [def.field]: e.target.value })}
            data-paper-setting={def.field}
          />
        ) : (
          <Input
            id={id}
            dir="rtl"
            value={draft[def.field]}
            disabled={locked}
            error={wrong}
            maxLength={def.max}
            onChange={(e) => setDraft({ ...draft, [def.field]: foldedText(e) })}
            data-paper-setting={def.field}
          />
        )}
      </Field>
    );
  };

  const held = data.usedBy.filter((paper) => paper.held);
  const edited = data.usedBy.filter((paper) => !paper.held && !paper.usesSettings);

  return (
    <Card>
      <CardHeader
        title={t('contracts.paperSettings.title')}
        description={t('contracts.paperSettings.subtitle')}
      />
      <CardBody>
        <div className="space-y-4" data-hiring-paper-settings="true">
          {data.version === null ? (
            <p className={WARN} data-paper-settings-notice="neverSaved">
              {t('contracts.paperSettings.neverSaved')}
            </p>
          ) : (
            firstPartyIncomplete(data) && (
              <p className={WARN} data-paper-settings-notice="firstPartyIncomplete">
                {t('contracts.paperSettings.firstPartyIncomplete')}
              </p>
            )
          )}
          {!data.canEdit && (
            <p className={INFO} data-paper-settings-notice="readOnly">
              {t('contracts.paperSettings.readOnly')}
            </p>
          )}
          {stale && (
            <p role="alert" className={WARN} data-paper-settings-notice="stale">
              {t('contracts.paperSettings.stale')}
            </p>
          )}
          {failure !== null && (
            <p
              role="alert"
              className={`${NOTICE} border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-200`}
            >
              {failure}
            </p>
          )}
          {GROUPS.map((group) => (
            <section key={group} className="space-y-3" data-paper-settings-group={group}>
              <h4 className="border-b border-slate-200 pb-1 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200">
                {t(`contracts.paperSettings.group.${group}`)}
              </h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {HIRING_PAPER_SETTING_FIELDS.filter((def) => def.group === group).map(field)}
              </div>
            </section>
          ))}
          {held.map((paper) => (
            <p key={paper.key} className={WARN} data-paper-settings-held={paper.key}>
              {t('contracts.paperSettings.usedByHeld', { name: paper.name[locale] })}
            </p>
          ))}
          {edited.map((paper) => (
            <p key={paper.key} className={WARN} data-paper-settings-edited={paper.key}>
              {t('contracts.paperSettings.usedByEdited', { name: paper.name[locale] })}
            </p>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <div className="space-y-1">
              <p data-paper-settings-used-by="true">
                {data.usedBy.length === 0
                  ? t('contracts.paperSettings.usedByNone')
                  : t('contracts.paperSettings.usedBy', {
                      papers: paperList(
                        data.usedBy.map((paper) => paper.name[locale]),
                        locale,
                      ),
                    })}
              </p>
              {data.updatedAt !== null && (
                <p dir="auto">
                  {t('contracts.paperSettings.lastSaved', {
                    at: toReaderDigits(lastSavedText(data.updatedAt), locale),
                  })}
                </p>
              )}
            </div>
            {data.canEdit && (
              <Button
                loading={save.isPending}
                disabled={invalid || !dirty}
                onClick={() => void onSave()}
              >
                {t('common.save')}
              </Button>
            )}
          </div>
        </div>
      </CardBody>
    </Card>
  );
};

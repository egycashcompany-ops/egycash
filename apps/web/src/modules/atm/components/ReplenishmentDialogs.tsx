// Replenishment dialogs. The edit dialog carries the legacy edit form's three facts
// (atm_replenishment.ejs:1219-1283): schedule time, open time, leader — and states the cascade
// rule the legacy applied silently: changing the LEADER on a single row renames the leader on
// every open replenishment of the same area in the same shift (contad_app.js:854-868), and only
// when the open time is not being moved in the same submit. On a checked set, the legacy changed
// the checked rows only (:870-889). The open time never moves onto a work day that has passed
// («تظهر النهارده», 2026-12-09): the row would leave the board as it saved
// (`lib/open-time-input.ts`).
//
// «الوردية» (2026-10-27): «يكون في Check Box بجانب عنوان المجال اسمة مثلاً شيفت. الطبيعي بتاعه
// انه يبقي متعلم ودا اللى هينفذ الحالي … بس لو شيلت من عليه الـ Check يغير القائد للى معمول عليهم
// Select فقط». Ticked — the default — the leader goes over the shift: the single row's cascade
// as above, and on a checked set over each checked row's area and shift too (the owner's answer).
// Unticked, it is written on the row or rows in the dialog and nowhere else.
//
// The leader is PICKED, not typed (2026-11-01): «تظهر أسماء الموظفين اللى فى ATM في Drop Down
// القائد في الصيانة والتغذية». The names are the ATM department's working employees
// (`/atm/leaders/options`, or the departments ticked on /atm/settings); a name already on the row
// — typed in the legacy, or by someone since gone — stays pickable, so opening and saving a row
// never rewrites its leader.
import { useEffect, useId, useState, type FormEvent } from 'react';
import { type AtmLeaderOptionDto, type AtmReplenishmentDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { cellValue } from '../../../shared/lib/column-filter';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { Combobox } from '../../../shared/ui/Combobox';
import { Checkbox, Field, Input } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  useAtmLeaderOptions,
  useBulkUpdateAtmReplenishments,
  useUpdateAtmReplenishment,
} from '../api/atm-queries';
import {
  changedOpenTime,
  editOpenTimeMin,
  isPastOpenTimeMove,
  toLocalInputValue,
} from '../lib/open-time-input';
import { leaderAliases, leaderNicknames, withNickname } from '../lib/leader-nicknames';

/** Pure: the leader picker's names — each once, in the server's (Arabic) order. */
export const leaderNames = (options: readonly AtmLeaderOptionDto[]): string[] => [
  ...new Set(options.map((option) => option.name)),
];

/**
 * The leader field with its «الوردية» box beside the label — ticked by default, which is the
 * shift cascade; unticked, the rows in the dialog only. The hint under it says which, in words.
 * Shared by the two kinds' edit dialogs. The box picks from the ATM employees' names, each shown and
 * found with «اسم الشهرة» (atm-crew-board.md §27) — the name alone is what is recorded; while the list
 * is empty it says where the list is set, rather than offering nothing silently.
 */
export const LeaderField = ({
  value,
  onChange,
  shiftWide,
  onShiftWideChange,
  many,
}: {
  value: string;
  onChange: (next: string) => void;
  shiftWide: boolean;
  onShiftWideChange: (next: boolean) => void;
  /** The dialog edits a checked set rather than one row — the hint says «the selected». */
  many: boolean;
}): JSX.Element => {
  const t = useT();
  const id = useId();
  // Mounted only while its dialog is open (`Dialog` renders nothing closed), so this reads then.
  const options = useAtmLeaderOptions();
  const names = leaderNames(options.data ?? []);
  const nicknames = leaderNicknames(options.data ?? []);
  const hint = shiftWide
    ? t(many ? 'atm.common.leaderShiftManyHint' : 'atm.common.leaderShiftHint')
    : t(many ? 'atm.common.leaderSelectedOnlyHint' : 'atm.common.leaderRowOnlyHint');
  const noNames = options.isSuccess && names.length === 0;
  return (
    <div className="space-y-1.5">
      {/* The box right beside the label — «Check Box بجانب عنوان المجال». */}
      <div className="flex items-center gap-4">
        <label
          htmlFor={id}
          className="block text-sm font-medium text-slate-700 dark:text-slate-200"
        >
          {t('atm.common.leader')}
        </label>
        <Checkbox
          label={t('atm.common.shift')}
          checked={shiftWide}
          onChange={(e) => onShiftWideChange(e.target.checked)}
          data-leader-shift="true"
        />
      </div>
      <Field
        hint={hint}
        warning={noNames ? t('atm.common.noLeadersHint') : undefined}
        error={options.isError ? t('atm.common.leadersLoadFailed') : undefined}
      >
        <Combobox
          id={id}
          value={value}
          options={names}
          optionLabel={(name) => withNickname(name, nicknames.get(cellValue(name)) ?? null)}
          optionAliases={(name) => leaderAliases(options.data ?? [], name)}
          onChange={onChange}
          placeholder={t('atm.common.pickLeader')}
          emptyText={t(options.isLoading ? 'common.loading' : 'common.noResults')}
          clearLabel={t('common.clear')}
        />
      </Field>
    </div>
  );
};

export const ConfirmActionDialog = ({
  open,
  title,
  body,
  confirmLabel,
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <p className="text-sm text-slate-600 dark:text-slate-300">{body}</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t('atm.common.cancel')}
        </Button>
        <Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
};

export const EditReplenishmentDialog = ({
  open,
  rows,
  now,
  onClose,
}: {
  open: boolean;
  rows: AtmReplenishmentDto[];
  /** The board's clock: an open time on a work day that has passed is refused against it. */
  now: Date;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const updateOne = useUpdateAtmReplenishment();
  const updateMany = useBulkUpdateAtmReplenishments();
  const single = rows.length === 1 ? (rows[0] as AtmReplenishmentDto) : null;

  const [scheduleTime, setScheduleTime] = useState('');
  const [openedAt, setOpenedAt] = useState('');
  const [leaderName, setLeaderName] = useState('');
  const [shiftWide, setShiftWide] = useState(true);

  useEffect(() => {
    if (!open) return;
    setScheduleTime(single?.scheduleTime ?? '');
    setOpenedAt(single === null ? '' : toLocalInputValue(single.openedAt));
    setLeaderName(single?.leaderName ?? '');
    setShiftWide(true);
  }, [open, single]);

  // «تظهر النهارده» (2026-12-09): an open time moved onto a work day that has passed would hide the
  // row the moment it saved — refused here, in the server's words, before anything is sent. The
  // row's own time, left as the box shows it, is no move (`isPastOpenTimeMove`).
  const ownOpenedAt = single === null ? '' : toLocalInputValue(single.openedAt);
  const pastOpenTime = isPastOpenTimeMove(openedAt, ownOpenedAt, now);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (isPastOpenTimeMove(openedAt, ownOpenedAt, new Date())) return;
    try {
      if (single !== null) {
        await updateOne.mutateAsync({
          id: single.id,
          body: {
            scheduleTime: scheduleTime === '' ? null : scheduleTime,
            // Only a time the reader changed: the untouched box (no seconds) is no move.
            ...changedOpenTime(openedAt, ownOpenedAt),
            leaderName: leaderName === '' ? null : leaderName,
            cascadeLeader: shiftWide,
            version: single.version,
          },
        });
      } else {
        // The move gives every checked row ONE open time — two rows of one machine included:
        // several open replenishments of a machine are allowed (port doc OD-1b).
        await updateMany.mutateAsync({
          ids: rows.map((row) => row.id),
          ...(scheduleTime === '' ? {} : { scheduleTime }),
          ...(openedAt === '' ? {} : { openedAt: new Date(openedAt) }),
          ...(leaderName === '' ? {} : { leaderName, cascadeLeader: shiftWide }),
        });
      }
      toast.success(t('atm.common.saved'));
      onClose();
    } catch {
      toast.error(t('atm.common.actionFailed'));
    }
  };

  const busy = updateOne.isPending || updateMany.isPending;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={
        single !== null
          ? t('atm.replenishments.editTitle', { code: single.machineCode })
          : t('atm.replenishments.editManyTitle', { count: rows.length })
      }
      // The leader's list opens inside the body; a short body would cut it (`Dialog`, `tall`).
      tall
    >
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <Field label={t('atm.replenishments.scheduleTime')}>
          <Input value={scheduleTime} onChange={(e) => setScheduleTime(e.target.value)} />
        </Field>
        <Field
          label={t('atm.common.openTime')}
          error={pastOpenTime ? t('atm.workDay.pastMove') : undefined}
        >
          <Input
            type="datetime-local"
            value={openedAt}
            min={editOpenTimeMin(ownOpenedAt, now)}
            error={pastOpenTime}
            onChange={(e) => setOpenedAt(e.target.value)}
          />
        </Field>
        <LeaderField
          value={leaderName}
          onChange={setLeaderName}
          shiftWide={shiftWide}
          onShiftWideChange={setShiftWide}
          many={single === null}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('atm.common.cancel')}
          </Button>
          <Button type="submit" loading={busy}>
            {t('atm.common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

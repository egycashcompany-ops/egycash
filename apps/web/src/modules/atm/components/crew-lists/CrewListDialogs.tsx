// The forms of «القطاعات والخطوط» (docs/12-planning/atm-crew-lists.md §6.1): a sector with its branch,
// a line's name, and a pasted column of lines. The reference data's forms (`CatalogDialogs`): a taken
// name (409) is said on the name's own box; stopping is not here — the row's own button does it. A
// click outside closes none of them: a pasted column would go with it.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ATM_CREW_LINES_PER_ADD,
  ErrorCodes,
  OPERATIONS_DIRECTION_MAX_LENGTH,
  type AtmCrewListsDto,
  type AtmCrewListsLineDto,
  type AtmCrewListsSectorDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { ApiError } from '../../../../shared/lib/api-client';
import { errorMessage } from '../../../../shared/lib/errors';
import { formatNumber, localized } from '../../../../shared/lib/format';
import { Button } from '../../../../shared/ui/Button';
import { Dialog } from '../../../../shared/ui/Dialog';
import { Field, Input, Select, Textarea } from '../../../../shared/ui/form';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { useAppSelector } from '../../../../store';
import {
  useAddAtmCrewLines,
  useCreateAtmCrewSector,
  useUpdateAtmCrewLine,
  useUpdateAtmCrewSector,
} from '../../api/crew-queries';
import { pastedLines } from '../../lib/crew-lists';

const SECTOR_NAME_MAX = 60;

const isTaken = (failure: unknown): boolean =>
  failure instanceof ApiError && failure.code === 'DUPLICATE';

/**
 * Close the form an answer is for — not another one opened while it was on its way, whose text would go
 * with it. Taken when the save is sent; every opening and closing makes the ones before it old.
 */
const useOwnClose = (form: string | null, onClose: () => void): (() => () => void) => {
  const opening = useRef(0);
  useEffect(() => {
    opening.current += 1;
  }, [form]);
  return () => {
    const mine = opening.current;
    return () => {
      if (opening.current === mine) onClose();
    };
  };
};

/** The form in its frame: the fields, then «إلغاء» and «حفظ». */
const ListDialog = ({
  open,
  title,
  busy,
  blocked = false,
  mark,
  onSubmit,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  busy: boolean;
  /** The form cannot be sent as it stands — its field says why. */
  blocked?: boolean;
  mark: string;
  onSubmit: () => Promise<void>;
  onClose: () => void;
  children: ReactNode;
}): JSX.Element => {
  const t = useT();
  return (
    <Dialog open={open} onClose={onClose} title={title} dismissOnOutsideClick={false}>
      <form
        className="space-y-4"
        data-crew-list-form={mark}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void onSubmit();
        }}
      >
        {children}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy || blocked}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

/** The box a workbook's column is pasted into: one line a row, counted as it is typed. */
const LinesField = ({
  value,
  required = false,
  onChange,
}: {
  value: string;
  required?: boolean;
  onChange: (next: string) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const { names, problem } = pastedLines(value);
  const figure = (n: number): string => formatNumber(n, locale);
  return (
    <Field
      label={t('atm.crewLists.lines.names')}
      required={required}
      hint={
        names.length === 0
          ? t('atm.crewLists.lines.namesHint')
          : t('atm.crewLists.lines.count', { count: figure(names.length) })
      }
      error={
        problem === null
          ? undefined
          : t(`atm.crewLists.lines.${problem}`, {
              max: figure(
                problem === 'tooMany' ? ATM_CREW_LINES_PER_ADD : OPERATIONS_DIRECTION_MAX_LENGTH,
              ),
            })
      }
    >
      <Textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={8}
        required={required}
        error={problem !== null}
        data-crew-lines-box="true"
      />
    </Field>
  );
};

/** The names said of those skipped; the rest are counted. */
const SKIPPED_NAMED = 5;

/** What an add did, said once: how many were added, and the names the sector held already. */
const sayAdded = (
  t: ReturnType<typeof useT>,
  locale: Locale,
  result: { added: readonly string[]; skipped: readonly string[] },
): void => {
  const names = result.skipped.slice(0, SKIPPED_NAMED).join('، ');
  const more = result.skipped.length - SKIPPED_NAMED;
  const skipped =
    result.skipped.length === 0
      ? undefined
      : more <= 0
        ? t('atm.crewLists.lines.skipped', { names })
        : t('atm.crewLists.lines.skippedMore', { names, count: formatNumber(more, locale) });
  if (result.added.length === 0) toast.warning(t('atm.crewLists.lines.noneAdded'), skipped);
  else {
    const count = formatNumber(result.added.length, locale);
    toast.success(t('atm.crewLists.lines.added', { count }), skipped);
  }
};

/**
 * A sector: its branch and its name, and — a new one — its lines, so a sheet is entered in one go. One
 * copied from the shared list has no branch: every branch is offered it until one is chosen here.
 */
export const SectorDialog = ({
  open,
  sector,
  branches,
  defaultBranchId,
  onClose,
}: {
  open: boolean;
  sector: AtmCrewListsSectorDto | null;
  /** The branches he may give a sector to. */
  branches: AtmCrewListsDto['branches'];
  /** A new sector's branch, when the page shows one. */
  defaultBranchId: string | null;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const create = useCreateAtmCrewSector();
  const update = useUpdateAtmCrewSector();

  const [branchId, setBranchId] = useState('');
  const [name, setName] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [lines, setLines] = useState('');
  const [taken, setTaken] = useState(false);

  const ownClose = useOwnClose(open ? (sector?.id ?? 'new') : null, onClose);

  const loose = sector !== null && sector.branchId === null;
  useEffect(() => {
    if (!open) return;
    setBranchId(sector === null ? (defaultBranchId ?? '') : (sector.branchId ?? ''));
    setName(sector?.name ?? '');
    setNameEn(sector?.nameEn ?? '');
    setLines('');
    setTaken(false);
  }, [open, sector, defaultBranchId]);

  const submit = async (): Promise<void> => {
    const names = {
      name: name.trim(),
      nameEn: nameEn.trim() === '' ? null : nameEn.trim(),
    };
    const pasted = pastedLines(lines).names;
    const close = ownClose();
    try {
      if (sector === null) {
        const made = await create.mutateAsync({
          ...names,
          branchId,
          ...(pasted.length === 0 ? {} : { lines: pasted }),
        });
        toast.success(
          t('atm.crewLists.sector.added', { name: made.name }),
          made.lines.length === 0
            ? undefined
            : t('atm.crewLists.lines.added', { count: formatNumber(made.lines.length, locale) }),
        );
      } else {
        await update.mutateAsync({
          id: sector.id,
          body: { ...names, ...(branchId === '' ? {} : { branchId }), version: sector.version },
        });
        toast.success(t('atm.crewLists.saved'));
      }
      close();
    } catch (failure) {
      if (isTaken(failure)) {
        setTaken(true);
        toast.error(t('atm.crewLists.sector.nameTaken'));
        return;
      }
      toast.error(errorMessage(failure, locale));
    }
  };

  return (
    <ListDialog
      open={open}
      title={t(sector === null ? 'atm.crewLists.sector.add' : 'atm.crewLists.sector.edit')}
      busy={create.isPending || update.isPending}
      blocked={pastedLines(lines).problem !== null}
      mark="sector"
      onSubmit={submit}
      onClose={onClose}
    >
      <Field
        label={t('atm.crew.branch')}
        required={!loose}
        hint={sector === null ? undefined : t('atm.crewLists.sector.branchHint')}
      >
        <Select
          value={branchId}
          onChange={(event) => {
            setBranchId(event.target.value);
            setTaken(false);
          }}
          required={!loose}
          data-crew-sector-branch="true"
        >
          {(loose || branchId === '') && (
            <option value="">
              {t(loose ? 'atm.crewLists.noBranch' : 'atm.crew.branchSelect')}
            </option>
          )}
          {branches.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {localized(branch.name, locale)}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label={t('atm.crewLists.sector.name')}
        required
        error={taken ? t('atm.crewLists.sector.nameTaken') : undefined}
      >
        <Input
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setTaken(false);
          }}
          required
          maxLength={SECTOR_NAME_MAX}
          error={taken}
        />
      </Field>
      <Field label={t('atm.crewLists.sector.nameEn')}>
        <Input
          value={nameEn}
          onChange={(event) => setNameEn(event.target.value)}
          maxLength={SECTOR_NAME_MAX}
        />
      </Field>
      {sector === null && <LinesField value={lines} onChange={setLines} />}
    </ListDialog>
  );
};

/** «إضافة خطوط» — a column of the owner's sheet, pasted into one sector. */
export const AddLinesDialog = ({
  sector,
  onClose,
}: {
  /** The sector they go into; none: closed. */
  sector: AtmCrewListsSectorDto | null;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const add = useAddAtmCrewLines();
  const [text, setText] = useState('');
  const id = sector?.id ?? null;
  useEffect(() => setText(''), [id]);
  const ownClose = useOwnClose(id, onClose);
  const { names, problem } = pastedLines(text);

  const submit = async (): Promise<void> => {
    if (id === null || names.length === 0) return;
    const close = ownClose();
    try {
      const result = await add.mutateAsync({ sectorId: id, body: { names } });
      sayAdded(t, locale, result);
      close();
    } catch (failure) {
      toast.error(
        failure instanceof ApiError && failure.code === ErrorCodes.ATM_CREW_SECTOR_NEEDS_BRANCH
          ? t('atm.crew.error.ATM_CREW_SECTOR_NEEDS_BRANCH')
          : errorMessage(failure, locale),
      );
    }
  };

  return (
    <ListDialog
      open={sector !== null}
      title={t('atm.crewLists.lines.addTo', { sector: sector?.name ?? '' })}
      busy={add.isPending}
      blocked={names.length === 0 || problem !== null}
      mark="lines"
      onSubmit={submit}
      onClose={onClose}
    >
      <LinesField value={text} required onChange={setText} />
    </ListDialog>
  );
};

/** One line's name. The rows that carry it, from today on, carry the new one. */
export const LineDialog = ({
  line,
  onClose,
}: {
  line: AtmCrewListsLineDto | null;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const update = useUpdateAtmCrewLine();
  const [name, setName] = useState('');
  const [taken, setTaken] = useState(false);
  useEffect(() => {
    setName(line?.name ?? '');
    setTaken(false);
  }, [line]);
  const ownClose = useOwnClose(line?.id ?? null, onClose);

  const submit = async (): Promise<void> => {
    if (line === null) return;
    const close = ownClose();
    try {
      await update.mutateAsync({ id: line.id, body: { name: name.trim(), version: line.version } });
      toast.success(t('atm.crewLists.saved'));
      close();
    } catch (failure) {
      if (isTaken(failure)) {
        setTaken(true);
        toast.error(t('atm.crewLists.line.nameTaken'));
        return;
      }
      toast.error(errorMessage(failure, locale));
    }
  };

  return (
    <ListDialog
      open={line !== null}
      title={t('atm.crewLists.line.edit')}
      busy={update.isPending}
      mark="line"
      onSubmit={submit}
      onClose={onClose}
    >
      <Field
        label={t('atm.crewLists.line.name')}
        required
        hint={t('atm.crewLists.line.renameHint')}
        error={taken ? t('atm.crewLists.line.nameTaken') : undefined}
      >
        <Input
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setTaken(false);
          }}
          required
          maxLength={OPERATIONS_DIRECTION_MAX_LENGTH}
          error={taken}
        />
      </Field>
    </ListDialog>
  );
};

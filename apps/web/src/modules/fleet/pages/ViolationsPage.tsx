// Violations + grievances (FW-9, legacy car_villes) — ONE screen, TWO LEDGERS side by side.
//
// «مخالفات تتحملها الشركــة» on the right, «مخالفات يتحملها السائقين» on the left. They were a
// filter over one list before, which read as one book with a column for who pays. They are not:
// they are filed differently (a yearly statement whose amount the server derives, versus a
// per-event fine with a person and a day on it), settled by different people, and reported as two
// separate figures a branch is judged on. Two ledgers, so two halves.
//
// This file is the SHELL: the URL state both halves read, and the dialogs either can open. Every
// figure and every rule lives below — in the panels, in the pure libs they call, and behind them
// in the server, which refuses a type filed on the wrong side however the client asks.
//
// TWO MODES (owner, 2026-12-21, R2 and R3). FULL, the two halves, is for an organization-wide
// reader of the ledger only. Anyone else who opens it is NARROW: his `fleetViolation.view` reaches
// a branch (a department grant counts as its branch), or he holds only `fleetViolation.nameDriver`.
// He gets the drivers' half alone, read-only, at full width: the «مجهول» fines on his branch's cars
// and the ones he named. The server sends him only those rows, whatever the board asks (R4).
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  splitVehicleCodeList,
  type FleetViolationDto,
  type FleetViolationRollupDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useCanOrgWide } from '../lib/use-reader-branches';
import { readList, writeList } from '../../../shared/lib/list-param';
import { validViolationYears } from '../lib/violation-years';
import { clickSort, readSorts, writeSorts } from '../lib/table-sort';
import { useAppSelector } from '../../../store';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { type Locale } from '@ecms/contracts';
import { useDeleteViolation } from '../api/fleet-queries';
import { CompanyViolationsPanel } from '../components/CompanyViolationsPanel';
import { WithExitedDrivers } from '../components/EmployeeName';
import {
  DriverViolationsPanel,
  type DriverViolationGrants,
} from '../components/DriverViolationsPanel';
import { CompanyViolationsDetailLayer } from '../components/CompanyViolationsDetailLayer';
import {
  DriverViolationDialog,
  GrievanceDialog,
  VehicleViolationDialog,
} from '../components/ViolationDialogs';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { cn } from '../../../shared/lib/cn';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { DARK_FILTER_BAR } from '../components/dark-filter-bar';
import { FILTER_ICON, FilterWithIcon } from '../components/FilterWithIcon';
import { CatalogMultiSelect } from '../components/CatalogMultiSelect';
import { VehicleSetChip } from '../components/VehicleSetChip';
import { BranchFilterSelect } from '../../hr/recruitment/shared/BranchFilterSelect';
import { useFleetBranchFilter } from '../lib/use-reader-branches';
import { UNKNOWN_DRIVER } from '../lib/driver-filter-selection';
import {
  CLEAR_VEHICLE_SET,
  hasVehicleSet,
  useVehicleTypeOptions,
  vehicleSetReaders,
  vehicleSetQuery,
} from '../lib/vehicle-set-params';

/**
 * Remembered across visits. `page` is derived, never kept.
 *
 * Each half keeps its OWN car filter — `codes` for the company board, `dcodes` for the drivers'.
 * One shared filter would mean narrowing the left half every time somebody looked up a car on the
 * right, and the two halves are read side by side precisely so they can disagree.
 */
const REMEMBERED_FILTERS = [
  'year',
  'codes',
  'cset',
  'dcodes',
  'driver',
  'dtype',
  'damt',
  'dset',
  'dsort',
  'dunknown',
  'dyear',
  'dfrom',
  'dto',
  'type',
  'operation',
  'branch',
] as const;

/** A calendar day as a link writes it ('YYYY-MM-DD', a real date), or `null`. */
const calendarDay = (raw: string | null): string | null => {
  if (raw === null || !/^\d{4}-\d{2}-\d{2}$/u.test(raw)) return null;
  const day = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== raw ? null : raw;
};

/**
 * The order the DRIVERS ledger opens in. Named because it is used twice and the two must
 * agree: the board is drawn in it, and a first click replaces it — see `clickSort`.
 */
const DRIVER_DEFAULT_SORT = 'date:desc';

export const ViolationsPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  // SEVERAL years, in the same `year` key — a comma-separated list, which is what the rollup
  // endpoint parses and what a saved one-year link still means.
  const years = readList(sp, 'year');
  /**
   * The DRIVERS ledger's order, in the address bar like every other filter on this screen.
   *
   * `dsort`, not `sort`: the two halves of this page are two boards, and one key would make the
   * company half's arrows reorder the drivers' and the other way round. It opens on `date:desc`,
   * the order the ledger has always arrived in.
   */
  const driverSortParam = sp.get('dsort');
  const driverSorts = useMemo(
    () => readSorts(driverSortParam, DRIVER_DEFAULT_SORT),
    [driverSortParam],
  );
  const codes = splitVehicleCodeList(sp.get('codes') ?? '');
  const driverCodes = splitVehicleCodeList(sp.get('dcodes') ?? '');
  const driverEmployeeIds = splitVehicleCodeList(sp.get('driver') ?? '');
  // «مجهول» from a dashboard link — `dunknown=true`, the drivers' fines with nobody named. It IS the
  // drivers picker's own «مجهول» value, so it shows as that picker's chip and comes off the same
  // way; the first edit of the picker writes it into `driver` like any other pick.
  const unknownDriver = sp.get('dunknown') === 'true';
  const pickedDrivers =
    unknownDriver && !driverEmployeeIds.includes(UNKNOWN_DRIVER)
      ? [...driverEmployeeIds, UNKNOWN_DRIVER]
      : driverEmployeeIds;
  const driverAmount = sp.get('damt') ?? '';
  // The drivers' half's «السنة» — SEVERAL years, comma-separated in `dyear`, like the company's
  // `year`. A dashboard figure's year («على السائقين» / «مجهول» of the Cairo year) arrives as one.
  // The company half's `year` stays its own: each half keeps its own narrowing.
  const driverYears = validViolationYears(readList(sp, 'dyear'));
  // The drivers' fines of a PERIOD, by the fine's day — a dashboard figure's period («مخالفات
  // السائقين في الفترة»): its first and last day, whole days, on this half only (the company's
  // statements carry a year, not a day). A day that is not a calendar day is no narrowing at all.
  const driverFrom = calendarDay(sp.get('dfrom'));
  const driverTo = calendarDay(sp.get('dto'));
  // «الحالة» on each half: '' = both, 'true' = settled, 'false' = still outstanding.
  const companySettled = sp.get('cset') ?? '';
  const driverSettled = sp.get('dset') ?? '';
  // A LIST, like `driver` above: «speeding AND seatbelt» is one question, not two.
  const typeIds = splitVehicleCodeList(sp.get('dtype') ?? '');
  // The cars a dashboard figure was counted over — «النوع» · «التشغيل» · «الفرع» — for BOTH
  // ledgers: unlike the car codes, the set is the figure's question, not one half's narrowing.
  // «الفرع» offers the reader's own branches only and is not drawn for one; a pick outside them
  // (a remembered filter, an old link) is dropped, so the board reads the reach (fleet A7).
  const branchFilter = useFleetBranchFilter(readList(sp, 'branch'), 'fleetViolation.view');
  const vehicleSet = {
    typeIds: readList(sp, 'type'),
    operationIds: readList(sp, 'operation'),
    branchIds: branchFilter.branchIds,
  };
  const narrowedToSet = hasVehicleSet(vehicleSet);
  const can = useCan();
  const orgWide = useCanOrgWide();
  // R2: FULL only for an organization-wide reader of the ledger. A branch or department grant of
  // the view, or `nameDriver` alone, is NARROW — Part A's own test of «organization-wide».
  const narrow = !orgWide('fleetViolation.view');
  // What the drivers' half may do. Every write on the ledger is company-wide on the server (R4), so
  // each asks its key organization-wide, and none is offered in narrow mode: «ميقدرش يعمل اى اكشن
  // غير انه يغير اسمه السواق». «حدد السائق» asks `nameDriver` at any scope; each row then says
  // whether this reader may name it (`canNameDriver`, the server's own reach test), so a full
  // reader whose key reaches one branch gets the button on that branch's fines only.
  const may: DriverViolationGrants = {
    record: !narrow && orgWide('fleetViolation.record'),
    collect: !narrow && orgWide('fleetViolation.collect'),
    edit: !narrow && orgWide('fleetViolation.edit'),
    delete: !narrow && orgWide('fleetViolation.delete'),
    nameDriver: can('fleetViolation.nameDriver'),
  };
  // The types list and the operations catalog are their own endpoints' (TYPE_READERS /
  // OPERATION_READERS), not this screen's guard: never asked for without them.
  const sets = vehicleSetReaders(can);
  const typeOptions = useVehicleTypeOptions(narrowedToSet && sets.types);
  const setKey = [vehicleSet.typeIds, vehicleSet.operationIds, vehicleSet.branchIds].join('|');
  const setQuery = useMemo(() => vehicleSetQuery(vehicleSet), [setKey]);
  /**
   * NO PAGE NUMBER AT ALL on this screen any more.
   *
   * It was read from the URL while the pager existed, then pinned to 1 when the pager went, and is
   * now gone entirely: the drivers' board loads its pages cumulatively (`useViolationsPages`) and
   * owns its own page numbers, and the company board is a rollup that is never paged. That closes
   * the `?page=3` trap for good rather than defending against it — `useRememberedFilters`
   * deliberately lets a URL that already carries a query string win, so a pinned `page` was still
   * a value somebody could contradict. There is nothing left to contradict.
   */

  /** Null or '' deletes the key. There is no page key left to reset — see `page` above. */
  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    setSp(next, { replace: true });
  };

  /**
   * THE CAR BOTH ENTRY BARS ARE FILING AGAINST — «لما احدد كود عربيه يتحدد فى التانيه تلقائى».
   *
   * Held here rather than in either panel, because it belongs to neither: a clerk works a car at
   * a time, and that car's statement and its drivers' fines are the same sitting. Picking it twice
   * — once on each side — was two chances to pick two different cars and file half the sitting
   * against the wrong one.
   *
   * NOT in the address bar, where every FILTER on this screen lives. A filter is what somebody
   * shares in a link or comes back to; a half-filled entry bar is neither, and putting the car
   * there would make the back button undo a pick and a shared link arrive with a form part-filled.
   * The two boards keep their own car filters, on purpose — they are read side by side precisely
   * so they can disagree.
   */
  const [entryVehicleId, setEntryVehicleId] = useState('');
  /**
   * BUMPED WHEN FINES ARE CARRIED ONTO A GROUP. The drivers' half owns the ticks that named them
   * and the company's half owns the drop, so the one signal between them is «that happened» — the
   * drivers' board clears its selection on it, rather than being left pointing at rows the reader
   * has finished with. `useTableSelection` never prunes its own set, so this has to be explicit.
   */
  const [movedAt, setMovedAt] = useState(0);
  const [inspecting, setInspecting] = useState<FleetViolationRollupDto | null>(null);
  const [editing, setEditing] = useState<FleetViolationDto | null>(null);
  const [deleting, setDeleting] = useState<FleetViolationDto | null>(null);
  const [grieving, setGrieving] = useState<FleetViolationRollupDto | null>(null);
  const remove = useDeleteViolation();

  const confirmDelete = async (): Promise<void> => {
    if (deleting === null) return;
    try {
      await remove.mutateAsync(deleting.id);
      setDeleting(null);
      toast.success(t('fleet.violations.deleted'));
    } catch (error) {
      toast.error(errorMessage(error, locale));
    }
  };

  return (
    // Current AND departed drivers, in every picker and name on this screen — and this screen only.
    <WithExitedDrivers>
      <PageContainer fullHeight>
        {/* NO PAGE HEADER, and no pager under the board — both by the owner's instruction:
          «انا عاوز اشيلهم خالص ميبقوش فى البيدج دى بس». This is the only screen in the app
          without one, so it is a deliberate exception rather than a pattern: the two panels name
          themselves, and the ~85px the h1, its rule and its margin took now go to the ledgers,
          which is what the rest of this screen's rules have all been asking for.

          What goes with it, and is worth knowing: the breadcrumb «الحركة › مخالفات السيارات»,
          which was the only in-page link back to /fleet. The sidebar and ⌘K still carry it —
          they read the server's nav, not this page. */}
        {/* The vehicle set a dashboard link narrowed both ledgers to — shown only while it does,
          so a remembered one is never a filter with nothing on the screen saying so. The same
          controls the registry (type) and the maintenance screen (operation, branch) use. */}
        {narrowedToSet && (
          <div
            data-violations-vehicle-set="true"
            className={cn(DARK_FILTER_BAR, 'shrink-0 [&_[role=listbox]]:animate-menu-in')}
          >
            <FilterBar hasActiveFilters onClear={() => patch({ ...CLEAR_VEHICLE_SET })}>
              {sets.types ? (
                <FilterWithIcon icon={FILTER_ICON.make} tone="text-slate-600 dark:text-slate-300">
                  <MultiSelect
                    clearable
                    className="w-full"
                    fullWidth
                    density="tight"
                    showSelectedValues
                    chips
                    label={t('fleet.vehicles.filters.short.make')}
                    options={typeOptions}
                    value={vehicleSet.typeIds}
                    onChange={(ids) => patch({ type: writeList(ids) })}
                  />
                </FilterWithIcon>
              ) : (
                vehicleSet.typeIds.length > 0 && (
                  <VehicleSetChip kind="type" onClear={() => patch({ type: null })} />
                )
              )}
              {sets.operations ? (
                <FilterWithIcon
                  icon={FILTER_ICON.operation}
                  tone="text-slate-600 dark:text-slate-300"
                >
                  <CatalogMultiSelect
                    kind="operation"
                    className="w-full"
                    fullWidth
                    density="tight"
                    value={vehicleSet.operationIds}
                    onChange={(ids) => patch({ operation: writeList(ids) })}
                    label={t('fleet.vehicles.filters.short.operation')}
                  />
                </FilterWithIcon>
              ) : (
                vehicleSet.operationIds.length > 0 && (
                  <VehicleSetChip kind="operation" onClear={() => patch({ operation: null })} />
                )
              )}
              {/* `BranchFilterSelect` takes no width of its own, so its trigger is sized here. */}
              {branchFilter.visible && (
                <FilterWithIcon
                  icon={FILTER_ICON.branch}
                  tone="text-violet-600 dark:text-violet-300"
                  className="[&>div>div:not([role=listbox])]:flex [&>div>div:not([role=listbox])]:w-full [&_button[aria-haspopup]]:w-full [&_button[aria-haspopup]]:justify-between"
                >
                  <BranchFilterSelect
                    clearable
                    offered={branchFilter.offered}
                    value={vehicleSet.branchIds}
                    onChange={(ids) => patch({ branch: writeList(ids) })}
                  />
                </FilterWithIcon>
              )}
            </FilterBar>
          </div>
        )}
        {/*
        Company FIRST in the DOM. The app is RTL, so the first child of a row sits on the RIGHT —
        which is where the business reads its own ledger. On a narrow screen the grid collapses to
        one column and the same order becomes top-to-bottom, so the reading order survives.
      */}
        {/* The two ledgers fill whatever the shell left, and the PAGE never scrolls: each panel
          scrolls its own board instead. Comparing the company's total to the drivers' is the whole
          reason these sit side by side, and a page-level scrollbar takes one of them off screen at
          exactly the moment a reader is looking from one to the other.

          NARROW: no company half at all, and the drivers' half takes the whole width (R3). */}
        <div
          data-violations-split="true"
          data-violations-mode={narrow ? 'narrow' : 'full'}
          className={cn('grid min-h-0 min-w-0 flex-1 gap-4', !narrow && '2xl:grid-cols-2')}
        >
          {!narrow && (
            <CompanyViolationsPanel
              years={years}
              vehicleCodes={codes}
              settled={companySettled}
              vehicleSet={setQuery}
              entryVehicleId={entryVehicleId}
              onEntryVehicleChange={setEntryVehicleId}
              onMoved={() => setMovedAt((n) => n + 1)}
              onSettledChange={(next) => patch({ cset: next })}
              onYearsChange={(next) => patch({ year: writeList(next) })}
              onVehicleCodesChange={(next) =>
                patch({ codes: next.length === 0 ? null : next.join(',') })
              }
              onClear={() => patch({ year: null, codes: null, cset: null })}
              onInspect={setInspecting}
            />
          )}
          <DriverViolationsPanel
            entryVehicleId={entryVehicleId}
            onEntryVehicleChange={setEntryVehicleId}
            movedAt={movedAt}
            sorts={driverSorts}
            onSortChange={(by) =>
              patch({ dsort: writeSorts(clickSort(driverSortParam, DRIVER_DEFAULT_SORT, by)) })
            }
            vehicleCodes={driverCodes}
            companyVehicleCodes={codes}
            driverEmployeeIds={pickedDrivers}
            vehicleSet={setQuery}
            typeIds={typeIds}
            amount={driverAmount}
            settled={driverSettled}
            years={driverYears}
            onYearsChange={(next) => patch({ dyear: writeList(next) })}
            from={driverFrom}
            to={driverTo}
            onPeriodClear={() => patch({ dfrom: null, dto: null })}
            onSettledChange={(next) => patch({ dset: next })}
            onVehicleCodesChange={(next) =>
              patch({ dcodes: next.length === 0 ? null : next.join(',') })
            }
            onDriverChange={(next) => patch({ driver: next, dunknown: null })}
            onTypeChange={(next) => patch({ dtype: next.length === 0 ? null : next.join(',') })}
            onAmountChange={(next) => patch({ damt: next })}
            onClear={() =>
              patch({
                dcodes: null,
                driver: null,
                dunknown: null,
                dtype: null,
                damt: null,
                dset: null,
                dyear: null,
                dfrom: null,
                dto: null,
              })
            }
            onEdit={setEditing}
            onDelete={setDeleting}
            narrow={narrow}
            may={may}
          />
        </div>

        {/* Every layer and dialog below writes, or reads the company half: none in narrow mode. */}
        {!narrow && (
          <>
            <CompanyViolationsDetailLayer
              row={inspecting}
              onClose={() => setInspecting(null)}
              onEdit={setEditing}
              onDelete={setDeleting}
              onGrievance={(row) => setGrieving(row)}
            />

            {/* The two edit forms, each opened only for the shape it edits. */}
            <VehicleViolationDialog
              open={editing?.kind === 'vehicle'}
              onClose={() => setEditing(null)}
              violation={editing?.kind === 'vehicle' ? editing : null}
            />
            <DriverViolationDialog
              open={editing?.kind === 'driver'}
              onClose={() => setEditing(null)}
              violation={editing?.kind === 'driver' ? editing : null}
            />
            {grieving !== null && grieving.vehicleId !== null && (
              <GrievanceDialog
                open
                onClose={() => setGrieving(null)}
                vehicleId={grieving.vehicleId}
                code={grieving.code}
                year={grieving.year}
                current={grieving.totalBeforeGrievance}
              />
            )}

            {/* DELETING SHOWS THE FINE, not a sentence about it. The same form the edit path uses,
          read-only, over a delete button: a reader confirming the removal of one of nine fines on
          one car needs to see WHICH one — its year, its kind, its value, its count and what those
          come to. The old dialog asked «are you sure?» about a row it never showed. */}
            <VehicleViolationDialog
              open={deleting?.kind === 'vehicle'}
              onClose={() => setDeleting(null)}
              violation={deleting?.kind === 'vehicle' ? deleting : null}
              mode="delete"
              deleting={remove.isPending}
              onConfirmDelete={() => void confirmDelete()}
            />
            <DriverViolationDialog
              open={deleting?.kind === 'driver'}
              onClose={() => setDeleting(null)}
              violation={deleting?.kind === 'driver' ? deleting : null}
              mode="delete"
              deleting={remove.isPending}
              onConfirmDelete={() => void confirmDelete()}
            />
          </>
        )}
      </PageContainer>
    </WithExitedDrivers>
  );
};

// عمليات الدخول — the receipt editor, and the busiest screen in the module.
//
// A guided form in four steps, ticked across the top as each is filled in:
//   1  the receipt — its date and number, and whether our own team carried it;
//   2  the parties — who owns the shipment, who delivered it, who signed for it;
//   3  the bars — one numbered table row per bar, with its vault and drawer;
//   4  where they go — what those drawers will weigh AFTER the receipt is approved.
// The footer lists exactly what still blocks approval, and the approve button waits for it.
//
// The right-hand panel is not decoration: a drawer has a weight limit, and the operator needs to
// see they are about to exceed it BEFORE approving, not as a refusal afterwards.
//
// Nothing here writes bars. Saving stores a draft, and only APPROVE turns the lines into bars —
// which is why a confirmed receipt is read-only and the footer says so.
//
// The words are gold's own (Receiving.jsx), even where the module's shared labels say it another
// way: «سريال السبيكة» and «النوع» on a bar row, «الوزن الإجمالي» under the list, and the printed
// receipt's short heads «السيريال / النوع / قبل / بعد».
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type CreateGoldReceiving,
  type GoldMetalType,
  type GoldReceivingReceiptDto,
  type GoldVaultDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { Can, useCan } from '../../../platform/rbac/Can';
import { Button } from '../../../shared/ui/Button';
import { Dialog } from '../../../shared/ui/Dialog';
import { Checkbox, Field, Input, Select, Textarea } from '../../../shared/ui/form';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { PlusIcon, PrinterIcon, TrashIcon, UploadIcon, CheckIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { listVaultDrawers, receivingNextNumber } from '../api/gold-api';
import {
  useConfirmGoldReceiving,
  useCreateGoldReceiving,
  useGoldRepresentatives,
  useGoldVaultDrawers,
  useGoldVaults,
  useUpdateGoldReceiving,
} from '../api/gold-queries';
import { EmployeePicker } from './EmployeePicker';
import { RecordSignedCopy } from './SignedPaper';
import { VehiclePicker } from './VehiclePicker';
import { metalOptions } from './gold-labels';
import { useGoldCompanyOptions } from './useGoldCompanyOptions';
import {
  fillColor,
  fillRatio,
  fmtPercent,
  fmtWeightValue,
  todayInput,
  toDateInput,
} from '../lib/gold-format';
import { printReceiptHtml } from '../lib/gold-print';
import { parseImportFile } from './receiving-import';
import { FieldGrid, FormSection, GuideSteps, MissingList } from './form-guide';
import { printReceiving } from '../api/gold-api';
import { withLatinFigures } from '../../../shared/lib/format';

interface Line {
  serialNumber: string;
  brand: string;
  metalType: GoldMetalType;
  purity: string;
  weight: string;
  weightBeforePacking: string;
  weightAfterPacking: string;
  vaultId: string;
  drawerId: string;
}

const emptyLine = (): Line => ({
  serialNumber: '',
  brand: '',
  metalType: 'gold',
  purity: '',
  weight: '',
  weightBeforePacking: '',
  weightAfterPacking: '',
  vaultId: '',
  drawerId: '',
});

/**
 * One bar, as a card of its own: a numbered heading with its delete button, then its fields in a
 * grid that wraps to the window — every field labelled, nothing scrolled sideways. The card turns
 * red for a repeated serial and flags its drawer until one is chosen.
 */
const BarCard = ({
  index,
  line,
  vaults,
  duplicate,
  readOnly,
  onChange,
  onRemove,
}: {
  index: number;
  line: Line;
  vaults: GoldVaultDto[];
  duplicate: boolean;
  readOnly: boolean;
  onChange: (patch: Partial<Line>) => void;
  onRemove: () => void;
}): JSX.Element => {
  const t = useT();
  const { data: drawers = [] } = useGoldVaultDrawers(line.vaultId, line.vaultId !== '');
  const filled = line.serialNumber !== '' || line.weight !== '';
  const unplaced = filled && line.drawerId === '';
  const num = (key: keyof Line, label: string, required = false): JSX.Element => (
    <Field label={label} required={required}>
      <Input
        type="number"
        step="0.001"
        inputMode="decimal"
        value={line[key]}
        disabled={readOnly}
        className="tabular-nums"
        onChange={(e) => {
          onChange({ [key]: e.target.value });
        }}
      />
    </Field>
  );
  return (
    <div
      className={`rounded-2xl border p-4 ${
        duplicate
          ? 'border-red-300 bg-red-50/60 dark:border-red-500/40 dark:bg-red-500/10'
          : 'border-slate-200 bg-white/60 dark:border-slate-700 dark:bg-slate-900/40'
      }`}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-slate-50">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-100 text-xs text-brand-800 dark:bg-brand-500/20 dark:text-brand-100">
            {index + 1}
          </span>
          {t('gold.receiving.barCard', { number: index + 1 })}
          {duplicate && (
            <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:bg-red-500/20 dark:text-red-300">
              {t('gold.receiving.missingDuplicates')}
            </span>
          )}
        </span>
        {!readOnly && (
          <Button
            variant="ghost-danger"
            size="sm"
            leftIcon={<TrashIcon className="h-4 w-4" />}
            onClick={onRemove}
          >
            {t('gold.common.delete')}
          </Button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={t('gold.receiving.serial')} required>
          <Input
            value={line.serialNumber}
            disabled={readOnly}
            error={duplicate}
            dir="ltr"
            onChange={(e) => {
              onChange({ serialNumber: e.target.value });
            }}
          />
        </Field>
        <Field label={t('gold.receiving.metal')}>
          <Select
            value={line.metalType}
            disabled={readOnly}
            onChange={(e) => {
              onChange({ metalType: e.target.value as GoldMetalType });
            }}
          >
            {metalOptions(t).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        {num('weight', t('gold.common.weight'), true)}
        <Field label={t('gold.common.purity')}>
          <Input
            value={line.purity}
            disabled={readOnly}
            placeholder="999.9"
            onChange={(e) => {
              onChange({ purity: e.target.value });
            }}
          />
        </Field>
        <Field label={t('gold.common.brand')}>
          <Input
            value={line.brand}
            disabled={readOnly}
            onChange={(e) => {
              onChange({ brand: e.target.value });
            }}
          />
        </Field>
        <Field label={t('gold.common.vault')}>
          <Select
            value={line.vaultId}
            disabled={readOnly}
            error={unplaced && line.vaultId === ''}
            onChange={(e) => {
              onChange({ vaultId: e.target.value, drawerId: '' });
            }}
          >
            <option value="">{t('gold.form.choose')}</option>
            {vaults.map((vault) => (
              <option key={vault.id} value={vault.id}>
                {vault.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('gold.common.drawer')}>
          <Select
            value={line.drawerId}
            disabled={readOnly || line.vaultId === ''}
            error={unplaced && line.vaultId !== ''}
            onChange={(e) => {
              onChange({ drawerId: e.target.value });
            }}
          >
            <option value="">
              {line.vaultId === '' ? t('gold.receiving.vaultFirst') : t('gold.form.choose')}
            </option>
            {drawers.map((drawer) => (
              <option key={drawer.id} value={drawer.id}>
                {t('gold.common.drawerNumber', { number: drawer.number })}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          {num('weightBeforePacking', t('gold.receiving.weightBeforePacking'))}
          {num('weightAfterPacking', t('gold.receiving.weightAfterPacking'))}
        </div>
      </div>
    </div>
  );
};

/** What one vault's target drawers will hold once this receipt is approved. */
const VaultImpact = ({
  vaultId,
  vaultCode,
  lines,
}: {
  vaultId: string;
  vaultCode: string;
  lines: Line[];
}): JSX.Element | null => {
  const t = useT();
  const { data: drawers = [] } = useGoldVaultDrawers(vaultId);
  const added = new Map<string, number>();
  for (const line of lines) {
    if (line.drawerId === '') continue;
    added.set(line.drawerId, (added.get(line.drawerId) ?? 0) + (Number(line.weight) || 0));
  }
  if (added.size === 0) return null;

  return (
    <div className="mb-4">
      <p className="mb-2 text-xs font-medium text-brand-700 dark:text-brand-300">{vaultCode}</p>
      <div className="space-y-2">
        {[...added.entries()].map(([drawerId, extra]) => {
          const drawer = drawers.find((d) => d.id === drawerId);
          if (drawer === undefined) return null;
          const before = drawer.totalWeight;
          const after = before + extra;
          const limit = drawer.weightLimit;
          const ratio = fillRatio(after, limit);
          const pct = limit > 0 ? Math.round((after / limit) * 100) : null;
          const over = limit > 0 && after > limit;
          return (
            <div
              key={drawerId}
              className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-700"
            >
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {t('gold.common.drawerNumber', { number: String(drawer.number) })}
                </span>
                {pct !== null && (
                  <span className={over ? 'text-red-600 dark:text-red-400' : 'text-slate-500'}>
                    {fmtPercent(pct)}
                    {over ? ' ⚠' : ''}
                  </span>
                )}
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${String(Math.min(ratio, 1) * 100)}%`,
                    background: fillColor(ratio),
                  }}
                />
              </div>
              <div className="mt-1 flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>{t('gold.receiving.before', { weight: Math.round(before) })}</span>
                <span className="text-slate-700 dark:text-slate-200">
                  {t('gold.receiving.after', { weight: Math.round(after) })}
                </span>
                {limit > 0 && <span>{t('gold.receiving.limit', { weight: limit })}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const ReceivingEditorDialog = ({
  existing,
  loading,
  onClose,
}: {
  existing: GoldReceivingReceiptDto | null;
  loading: boolean;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const vaultsQuery = useGoldVaults({ pageSize: 100 });
  const vaults = vaultsQuery.data?.items ?? [];
  const companies = useGoldCompanyOptions();
  const create = useCreateGoldReceiving();
  const update = useUpdateGoldReceiving();
  const confirm = useConfirmGoldReceiving();
  const fileRef = useRef<HTMLInputElement>(null);

  const [id, setId] = useState<string | null>(existing?.id ?? null);
  const [version, setVersion] = useState(existing?.version ?? 0);
  // A NEW receipt defaults to server numbering; an existing one keeps what it was saved with.
  const [deliveredByUs, setDeliveredByUs] = useState(existing?.deliveredByUs ?? false);
  const [receiptNumber, setReceiptNumber] = useState(existing?.receiptNumber ?? '');
  const [receiptDate, setReceiptDate] = useState(
    existing === null ? todayInput() : toDateInput(existing.receiptDate),
  );
  const [companyId, setCompanyId] = useState(existing?.companyId ?? '');
  const [companyDelegateId, setCompanyDelegateId] = useState(existing?.companyDelegateId ?? '');
  const [companyDelegateNationalId, setCompanyDelegateNationalId] = useState(
    existing?.companyDelegateNationalId ?? '',
  );
  const [storageDelegateId, setStorageDelegateId] = useState(existing?.storageDelegateId ?? '');
  const [storageDelegateNationalId, setStorageDelegateNationalId] = useState(
    existing?.storageDelegateNationalId ?? '',
  );
  const [leader, setLeader] = useState({
    id: existing?.teamLeaderEmployeeId ?? '',
    name: existing?.teamLeaderName ?? '',
  });
  const [vehicle, setVehicle] = useState({
    id: existing?.vehicleId ?? '',
    plate: existing?.vehicleNumber ?? '',
  });
  const [supervisor1, setSupervisor1] = useState({
    id: existing?.supervisor1EmployeeId ?? '',
    name: existing?.supervisor1Name ?? '',
  });
  const [supervisor2, setSupervisor2] = useState({
    id: existing?.supervisor2EmployeeId ?? '',
    name: existing?.supervisor2Name ?? '',
  });
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [lines, setLines] = useState<Line[]>(
    existing !== null && existing.lines.length > 0
      ? existing.lines.map((line) => ({
          serialNumber: line.serialNumber,
          brand: line.brand ?? '',
          metalType: line.metalType,
          purity: line.purity ?? '',
          weight: String(line.weight),
          weightBeforePacking:
            line.weightBeforePacking === null ? '' : String(line.weightBeforePacking),
          weightAfterPacking:
            line.weightAfterPacking === null ? '' : String(line.weightAfterPacking),
          vaultId: line.vaultId ?? '',
          drawerId: line.drawerId ?? '',
        }))
      : [emptyLine()],
  );

  const readOnly = existing?.status === 'confirmed';
  // The wizard: which step is on screen. Every step stays reachable from the strip above it.
  const [stepIdx, setStepIdx] = useState(0);
  const companyReps = useGoldRepresentatives({ companyId, pageSize: 100 }, companyId !== '');

  // A server-numbered draft shows its number the moment the operator switches to that mode.
  useEffect(() => {
    if (id !== null || deliveredByUs || receiptNumber !== '') return;
    void receivingNextNumber()
      .then((next) => {
        setReceiptNumber(next.number);
      })
      .catch(() => null);
  }, [id, deliveredByUs, receiptNumber]);

  const duplicates = useMemo(() => {
    const counts = new Map<string, number>();
    for (const line of lines) {
      const serial = line.serialNumber.trim().toLowerCase();
      if (serial === '') continue;
      counts.set(serial, (counts.get(serial) ?? 0) + 1);
    }
    return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([s]) => s));
  }, [lines]);
  const isDuplicate = (line: Line): boolean =>
    line.serialNumber.trim() !== '' && duplicates.has(line.serialNumber.trim().toLowerCase());

  const total = lines.reduce((sum, line) => sum + (Number(line.weight) || 0), 0);

  const setLine = (index: number, patch: Partial<Line>): void => {
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  };

  const onImport = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return;
    try {
      const parsed = await parseImportFile(file);
      if (parsed.length === 0) {
        toast.error(t('gold.receiving.importEmpty'));
        return;
      }
      const norm = (value: string): string => value.trim().toLowerCase();
      const drawerCache = new Map<string, { id: string; number: number; label: string }[]>();
      let unresolved = 0;
      const imported: Line[] = [];
      for (const row of parsed) {
        const vault =
          norm(row.vaultRaw) === ''
            ? undefined
            : vaults.find(
                (v) => norm(v.code) === norm(row.vaultRaw) || norm(v.name) === norm(row.vaultRaw),
              );
        let drawerId = '';
        if (vault !== undefined && row.drawerRaw.trim() !== '') {
          if (!drawerCache.has(vault.id)) {
            drawerCache.set(vault.id, await listVaultDrawers(vault.id));
          }
          const wanted = norm(row.drawerRaw);
          // Gold's three comparisons, kept verbatim: the bare number, the drawer's own label, and
          // a «درج N» label. The labeller only ever writes `CODE-007`, so the third never fires on
          // data this system produced — it stays because it is what gold matched on.
          const drawer = (drawerCache.get(vault.id) ?? []).find(
            (d) =>
              String(d.number) === wanted ||
              norm(d.label) === wanted ||
              norm(d.label) === `درج ${wanted}`,
          );
          if (drawer === undefined) unresolved += 1;
          else drawerId = drawer.id;
        } else if (row.vaultRaw.trim() !== '' && vault === undefined) {
          unresolved += 1;
        }
        imported.push({
          serialNumber: row.serialNumber,
          brand: row.brand,
          metalType: row.metalType,
          purity: row.purity,
          weight: row.weight,
          weightBeforePacking: row.weightBeforePacking,
          weightAfterPacking: row.weightAfterPacking,
          vaultId: vault?.id ?? '',
          drawerId,
        });
      }
      setLines((prev) => [
        ...prev.filter((line) => line.serialNumber !== '' || line.weight !== ''),
        ...imported,
      ]);
      toast.success(
        t('gold.receiving.importDone', { count: imported.length }) +
          (unresolved > 0 ? t('gold.receiving.importUnresolved', { count: unresolved }) : ''),
      );
    } catch {
      toast.error(t('gold.receiving.importFailed'));
    }
  };

  const payload = (): CreateGoldReceiving => ({
    deliveredByUs,
    receiptDate: new Date(receiptDate),
    companyId: companyId === '' ? null : companyId,
    companyDelegateId: companyDelegateId === '' ? null : companyDelegateId,
    companyDelegateNationalId: companyDelegateNationalId === '' ? null : companyDelegateNationalId,
    storageDelegateId: storageDelegateId === '' ? null : storageDelegateId,
    storageDelegateNationalId: storageDelegateNationalId === '' ? null : storageDelegateNationalId,
    teamLeaderEmployeeId: leader.id === '' ? null : leader.id,
    vehicleId: vehicle.id === '' ? null : vehicle.id,
    supervisor1EmployeeId: supervisor1.id === '' ? null : supervisor1.id,
    supervisor2EmployeeId: supervisor2.id === '' ? null : supervisor2.id,
    notes: notes === '' ? null : notes,
    ...(deliveredByUs ? { receiptNumber } : {}),
    lines: lines
      .filter((line) => line.serialNumber !== '' || line.weight !== '')
      .map((line) => ({
        serialNumber: line.serialNumber,
        brand: line.brand === '' ? undefined : line.brand,
        metalType: line.metalType,
        purity: line.purity === '' ? undefined : line.purity,
        weight: Number(line.weight) || 0,
        weightBeforePacking:
          line.weightBeforePacking === '' ? null : Number(line.weightBeforePacking),
        weightAfterPacking: line.weightAfterPacking === '' ? null : Number(line.weightAfterPacking),
        vaultId: line.vaultId === '' ? null : line.vaultId,
        drawerId: line.drawerId === '' ? null : line.drawerId,
      })),
  });

  /** The two checks the operator should never discover as a server error. */
  const preflight = (): boolean => {
    if (duplicates.size > 0) {
      toast.error(t('gold.receiving.duplicateBlocked'));
      return false;
    }
    if (deliveredByUs && receiptNumber.trim() === '') {
      toast.error(t('gold.receiving.numberRequired'));
      return false;
    }
    return true;
  };

  /**
   * Save whatever is on screen and hand back the receipt AS THE SERVER NOW HAS IT.
   *
   * The saved document is returned rather than just its id because the very next thing a confirm
   * does is send a version, and the version has just moved — guessing it would 409 the operator
   * out of their own save.
   */
  const persist = async (): Promise<GoldReceivingReceiptDto> => {
    if (id === null) {
      const saved = await create.mutateAsync(payload());
      setId(saved.id);
      setVersion(saved.version);
      setReceiptNumber(saved.receiptNumber);
      return saved;
    }
    const saved = await update.mutateAsync({ id, body: { ...payload(), version } });
    setVersion(saved.version);
    return saved;
  };

  const saveDraft = async (): Promise<void> => {
    if (!preflight()) return;
    try {
      await persist();
      toast.success(t('gold.common.draftSaved'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    }
  };

  const doConfirm = async (): Promise<void> => {
    if (!preflight()) return;
    try {
      const saved = await persist();
      await confirm.mutateAsync({ id: saved.id, version: saved.version });
      toast.success(t('gold.receiving.confirmed'));
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('gold.receiving.confirmFailed'));
    }
  };

  const doPrint = async (): Promise<void> => {
    if (id !== null) await printReceiving(id).catch(() => null);
    const vaultCodes = new Map(vaults.map((vault) => [vault.id, vault.code]));
    const delegate = (delegateId: string): string =>
      companyReps.data?.items.find((rep) => rep.id === delegateId)?.fullName ?? '—';
    // A paper is Latin for everyone, whoever prints it: its lines are built inside the wrap.
    const ok = withLatinFigures(() => {
      const meta: [string, string][] = [
        [
          t('gold.receiving.printCompany'),
          companies.find((c) => c.value === companyId)?.label ?? '—',
        ],
        [
          t('gold.receiving.companyDelegate'),
          `${delegate(companyDelegateId)}${companyDelegateNationalId === '' ? '' : ` — ${companyDelegateNationalId}`}`,
        ],
        [
          t('gold.receiving.storageDelegate'),
          `${delegate(storageDelegateId)}${storageDelegateNationalId === '' ? '' : ` — ${storageDelegateNationalId}`}`,
        ],
        [t('gold.common.supervisor1'), supervisor1.name === '' ? '—' : supervisor1.name],
        [t('gold.common.supervisor2'), supervisor2.name === '' ? '—' : supervisor2.name],
        [
          t('gold.receiving.printTransportedBy'),
          deliveredByUs ? t('gold.receiving.printByUs') : t('gold.receiving.printByOwner'),
        ],
      ];
      if (deliveredByUs) {
        meta.push(
          [t('gold.receiving.teamLeader'), leader.name === '' ? '—' : leader.name],
          [t('gold.receiving.vehicle'), vehicle.plate === '' ? '—' : vehicle.plate],
        );
      }
      meta.push(
        [t('gold.receiving.printBarsCount'), String(lines.length)],
        [t('gold.common.totalWeight'), t('gold.common.grams', { value: fmtWeightValue(total) })],
      );
      return printReceiptHtml({
        title: t('gold.receiving.printTitle'),
        number: receiptNumber === '' ? t('gold.receiving.printDraft') : receiptNumber,
        branch: existing?.branchName ?? '',
        meta,
        table: {
          head: [
            '#',
            t('gold.receiving.printSerial'),
            t('gold.receiving.metal'),
            t('gold.common.purity'),
            t('gold.common.weight'),
            t('gold.receiving.printBefore'),
            t('gold.receiving.printAfter'),
            t('gold.common.vault'),
          ],
          rows: lines.map((line, index) => [
            index + 1,
            line.serialNumber,
            line.metalType,
            line.purity,
            line.weight,
            line.weightBeforePacking,
            line.weightAfterPacking,
            vaultCodes.get(line.vaultId) ?? '—',
          ]),
        },
        footer: notes,
      });
    });
    if (!ok) toast.error(t('gold.common.popupBlocked'));
  };

  const referencedVaults = useMemo(() => {
    const ids = [...new Set(lines.map((line) => line.vaultId).filter((v) => v !== ''))];
    return ids.map((vaultId) => ({
      vaultId,
      code: vaults.find((vault) => vault.id === vaultId)?.code ?? '—',
    }));
  }, [lines, vaults]);

  const title = readOnly
    ? t('gold.receiving.viewTitle', { number: receiptNumber })
    : id !== null
      ? t('gold.receiving.editTitle', {
          // An unnumbered draft is «تعديل مسودة», as gold titled it — not a bare dash.
          number: receiptNumber === '' ? t('gold.docStatus.draft') : receiptNumber,
        })
      : t('gold.receiving.newTitle');

  if (loading) {
    return (
      <Dialog open onClose={onClose} title={t('gold.common.loading')} size="lg">
        <LoadingState />
      </Dialog>
    );
  }

  // The guide: what each step needs, ticked as it is done, and what still blocks approval.
  const filledLines = lines.filter((line) => line.serialNumber !== '' || line.weight !== '');
  const infoDone = receiptDate !== '' && (!deliveredByUs || receiptNumber.trim() !== '');
  const partiesDone = companyId !== '' && companyDelegateId !== '';
  const barsDone =
    filledLines.length > 0 &&
    duplicates.size === 0 &&
    filledLines.every((line) => line.serialNumber.trim() !== '' && Number(line.weight) > 0);
  const placedDone = barsDone && filledLines.every((line) => line.drawerId !== '');
  const unplacedCount = filledLines.filter((line) => line.drawerId === '').length;
  const missing: string[] = [];
  if (!infoDone) missing.push(t('gold.receiving.missingNumber'));
  if (companyId === '') missing.push(t('gold.receiving.missingCompany'));
  else if (companyDelegateId === '') missing.push(t('gold.receiving.missingDelegate'));
  if (filledLines.length === 0) missing.push(t('gold.receiving.missingBars'));
  if (duplicates.size > 0) missing.push(t('gold.receiving.missingDuplicates'));
  if (filledLines.some((line) => line.serialNumber.trim() === '' || !(Number(line.weight) > 0))) {
    missing.push(t('gold.receiving.missingBarFields'));
  }
  if (unplacedCount > 0) {
    missing.push(t('gold.receiving.missingPlacement', { count: unplacedCount }));
  }
  // Only what the server would refuse holds the approve button back; the rest is guidance.
  const blocked =
    filledLines.length === 0 ||
    duplicates.size > 0 ||
    (deliveredByUs && receiptNumber.trim() === '') ||
    filledLines.some((line) => line.serialNumber.trim() === '' || !(Number(line.weight) > 0));
  const goldWeight = filledLines
    .filter((line) => line.metalType === 'gold')
    .reduce((sum, line) => sum + (Number(line.weight) || 0), 0);

  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      size="full"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            {!readOnly && <MissingList items={missing} />}
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {readOnly
                ? t('gold.receiving.lockedHint')
                : existing?.status === 'reverted'
                  ? t('gold.receiving.revertedHint')
                  : t('gold.receiving.draftHint')}
            </span>
          </div>
          <span className="flex flex-wrap gap-2">
            {stepIdx > 0 && (
              <Button
                variant="ghost"
                onClick={() => {
                  setStepIdx((n) => n - 1);
                }}
              >
                {t('gold.form.back')}
              </Button>
            )}
            <Can permission="goldReceiving.print">
              <Button
                variant="secondary"
                leftIcon={<PrinterIcon className="h-4 w-4" />}
                onClick={() => void doPrint()}
              >
                {t('gold.common.print')}
              </Button>
            </Can>
            {/* Once the paper is out it comes back signed, so its copy is filed right here. */}
            {existing !== null && (
              <RecordSignedCopy
                kind="receiving"
                refId={existing.id}
                title={`${t('gold.receiving.printTitle')} ${existing.receiptNumber ?? ''}`}
                size="md"
              />
            )}
            {!readOnly && (
              <Button
                variant="secondary"
                loading={create.isPending || update.isPending}
                onClick={() => void saveDraft()}
              >
                {t('gold.common.saveDraft')}
              </Button>
            )}
            {stepIdx < 3 ? (
              <Button
                onClick={() => {
                  setStepIdx((n) => n + 1);
                }}
              >
                {t('gold.form.next')}
              </Button>
            ) : (
              !readOnly && (
                <Can permission="goldReceiving.confirm">
                  <Button
                    leftIcon={<CheckIcon className="h-4 w-4" />}
                    loading={confirm.isPending}
                    disabled={blocked}
                    title={blocked ? missing.join('، ') : undefined}
                    onClick={() => void doConfirm()}
                  >
                    {t('gold.receiving.confirm')}
                  </Button>
                </Can>
              )
            )}
          </span>
        </div>
      }
    >
      <GuideSteps
        current={stepIdx}
        onSelect={setStepIdx}
        steps={[
          { label: t('gold.receiving.stepInfo'), done: infoDone },
          { label: t('gold.receiving.stepParties'), done: partiesDone },
          { label: t('gold.receiving.stepBars'), done: barsDone },
          { label: t('gold.receiving.stepReview'), done: placedDone },
        ]}
      />
      {/* One step at a time, full width and unhurried; the steps above and the buttons below move
          between them, and nothing typed is lost on the way. */}
      <div className="mx-auto w-full max-w-5xl space-y-4">
        {stepIdx === 0 && (
          <FormSection
            step={1}
            title={t('gold.receiving.stepInfo')}
            hint={t('gold.receiving.stepInfoHint')}
            done={infoDone}
          >
            <FieldGrid>
              <Field label={t('gold.receiving.receiptDate')} required>
                <Input
                  type="date"
                  value={receiptDate}
                  disabled={readOnly}
                  onChange={(e) => {
                    setReceiptDate(e.target.value);
                  }}
                />
              </Field>
              <Field label={t('gold.receiving.number')} required={deliveredByUs}>
                {deliveredByUs ? (
                  <Input
                    value={receiptNumber}
                    disabled={readOnly}
                    placeholder={t('gold.receiving.numberManual')}
                    onChange={(e) => {
                      setReceiptNumber(e.target.value);
                    }}
                  />
                ) : (
                  <p className="flex h-10 items-center rounded-lg border border-dashed border-brand-400/50 bg-brand-50/60 px-3 font-bold tracking-wide text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
                    {receiptNumber === '' ? '…' : receiptNumber}
                  </p>
                )}
              </Field>
            </FieldGrid>
            <div className="mt-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <Checkbox
                label={t('gold.receiving.deliveredByUs')}
                checked={deliveredByUs}
                disabled={readOnly}
                onChange={(e) => {
                  setDeliveredByUs(e.target.checked);
                  if (id === null) setReceiptNumber('');
                }}
              />
              {deliveredByUs && (
                <div className="mt-3 grid gap-3">
                  <EmployeePicker
                    label={t('gold.receiving.teamLeader')}
                    value={leader.id}
                    valueLabel={leader.name}
                    disabled={readOnly}
                    onChange={(employeeId, name) => {
                      setLeader({ id: employeeId, name });
                    }}
                  />
                  <VehiclePicker
                    label={t('gold.receiving.vehicle')}
                    value={vehicle.id}
                    valueLabel={vehicle.plate}
                    disabled={readOnly}
                    onChange={(vehicleId, plate) => {
                      setVehicle({ id: vehicleId, plate });
                    }}
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('gold.receiving.transportHint')}
                  </p>
                </div>
              )}
            </div>
          </FormSection>
        )}
        {stepIdx === 1 && (
          <FormSection
            step={2}
            title={t('gold.receiving.stepParties')}
            hint={t('gold.receiving.stepPartiesHint')}
            done={partiesDone}
          >
            <div className="grid gap-3">
              <Field label={t('gold.receiving.company')} required>
                <Select
                  value={companyId}
                  disabled={readOnly}
                  onChange={(e) => {
                    setCompanyId(e.target.value);
                    setCompanyDelegateId('');
                    setCompanyDelegateNationalId('');
                    setStorageDelegateId('');
                    setStorageDelegateNationalId('');
                  }}
                >
                  <option value="">{t('gold.common.select')}</option>
                  {companies.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <FieldGrid>
                <Field label={t('gold.receiving.companyDelegate')} required>
                  <Select
                    value={companyDelegateId}
                    disabled={readOnly || companyId === ''}
                    onChange={(e) => {
                      setCompanyDelegateId(e.target.value);
                      setCompanyDelegateNationalId(
                        companyReps.data?.items.find((rep) => rep.id === e.target.value)
                          ?.nationalId ?? '',
                      );
                    }}
                  >
                    <option value="">
                      {companyId === ''
                        ? t('gold.receiving.selectCompanyFirst')
                        : t('gold.receiving.selectDelegate')}
                    </option>
                    {(companyReps.data?.items ?? []).map((rep) => (
                      <option key={rep.id} value={rep.id}>
                        {rep.fullName}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('gold.receiving.companyDelegateNationalId')}>
                  <Input
                    value={companyDelegateNationalId}
                    dir="ltr"
                    inputMode="numeric"
                    disabled={readOnly}
                    onChange={(e) => {
                      setCompanyDelegateNationalId(e.target.value);
                    }}
                  />
                </Field>
                <Field label={t('gold.receiving.storageDelegate')}>
                  <Select
                    value={storageDelegateId}
                    disabled={readOnly || companyId === ''}
                    onChange={(e) => {
                      setStorageDelegateId(e.target.value);
                      setStorageDelegateNationalId(
                        companyReps.data?.items.find((rep) => rep.id === e.target.value)
                          ?.nationalId ?? '',
                      );
                    }}
                  >
                    <option value="">
                      {companyId === ''
                        ? t('gold.receiving.selectCompanyFirst')
                        : t('gold.receiving.selectDelegate')}
                    </option>
                    {(companyReps.data?.items ?? []).map((rep) => (
                      <option key={rep.id} value={rep.id}>
                        {rep.fullName}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('gold.receiving.storageDelegateNationalId')}>
                  <Input
                    value={storageDelegateNationalId}
                    dir="ltr"
                    inputMode="numeric"
                    disabled={readOnly}
                    onChange={(e) => {
                      setStorageDelegateNationalId(e.target.value);
                    }}
                  />
                </Field>
              </FieldGrid>
              <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
                <p className="mb-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                  {t('gold.receiving.custodians')}
                </p>
                <FieldGrid>
                  <EmployeePicker
                    label={t('gold.common.supervisor1')}
                    value={supervisor1.id}
                    valueLabel={supervisor1.name}
                    disabled={readOnly}
                    onChange={(employeeId, name) => {
                      setSupervisor1({ id: employeeId, name });
                    }}
                  />
                  <EmployeePicker
                    label={t('gold.common.supervisor2')}
                    value={supervisor2.id}
                    valueLabel={supervisor2.name}
                    disabled={readOnly}
                    onChange={(employeeId, name) => {
                      setSupervisor2({ id: employeeId, name });
                    }}
                  />
                </FieldGrid>
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {t('gold.common.custodianHint')}
                </p>
              </div>
              <Field label={t('gold.common.notes')}>
                <Textarea
                  value={notes}
                  rows={2}
                  disabled={readOnly}
                  onChange={(e) => {
                    setNotes(e.target.value);
                  }}
                />
              </Field>
            </div>
          </FormSection>
        )}
        {stepIdx === 2 && (
          <FormSection
            step={3}
            title={t('gold.receiving.barsHeading', { count: filledLines.length })}
            hint={t('gold.receiving.stepBarsHint')}
            done={placedDone}
            actions={
              readOnly ? undefined : (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      void onImport(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  {can('goldReceiving.import') && (
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<UploadIcon className="h-3.5 w-3.5" />}
                      title={t('gold.receiving.importHint')}
                      onClick={() => {
                        fileRef.current?.click();
                      }}
                    >
                      {t('gold.receiving.import')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    leftIcon={<PlusIcon className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setLines((prev) => [...prev, emptyLine()]);
                    }}
                  >
                    {t('gold.receiving.addBar')}
                  </Button>
                </>
              )
            }
          >
            {duplicates.size > 0 && (
              <p className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:bg-red-500/15 dark:text-red-300">
                {t('gold.receiving.duplicateWarning')}
              </p>
            )}
            <div className="space-y-3">
              {lines.map((line, index) => (
                <BarCard
                  key={`line-${String(index)}`}
                  index={index}
                  line={line}
                  vaults={vaults}
                  duplicate={isDuplicate(line)}
                  readOnly={readOnly}
                  onChange={(patch) => {
                    setLine(index, patch);
                  }}
                  onRemove={() => {
                    setLines((prev) => prev.filter((_, i) => i !== index));
                  }}
                />
              ))}
              {!readOnly && (
                <button
                  type="button"
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-400/50 py-4 text-sm font-bold text-brand-700 transition hover:border-brand-500 hover:bg-brand-50/60 dark:text-brand-300 dark:hover:bg-brand-500/10"
                  onClick={() => {
                    setLines((prev) => [...prev, emptyLine()]);
                  }}
                >
                  <PlusIcon className="h-4 w-4" />
                  {t('gold.receiving.addAnotherBar')}
                </button>
              )}
            </div>
            {/* The running totals, always in view under the list. */}
            <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                [t('gold.receiving.sumBars'), String(filledLines.length)],
                [
                  t('gold.receiving.totalWeight'),
                  t('gold.common.grams', { value: fmtWeightValue(total) }),
                ],
                [
                  t('gold.receiving.sumGold'),
                  t('gold.common.grams', { value: fmtWeightValue(goldWeight) }),
                ],
                [
                  t('gold.receiving.sumSilver'),
                  t('gold.common.grams', { value: fmtWeightValue(total - goldWeight) }),
                ],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/50"
                >
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">{label}</dt>
                  <dd className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-slate-50">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </FormSection>
        )}
        {stepIdx === 3 && (
          <>
            <FormSection
              step={4}
              title={t('gold.receiving.reviewTitle')}
              hint={t('gold.receiving.reviewHint')}
              done={placedDone}
            >
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                {[
                  [t('gold.receiving.number'), receiptNumber === '' ? '…' : receiptNumber],
                  [t('gold.receiving.receiptDate'), receiptDate],
                  [
                    t('gold.receiving.company'),
                    companies.find((c) => c.value === companyId)?.label ?? '—',
                  ],
                  [
                    t('gold.receiving.companyDelegate'),
                    companyReps.data?.items.find((rep) => rep.id === companyDelegateId)?.fullName ??
                      '—',
                  ],
                  [t('gold.receiving.sumBars'), String(filledLines.length)],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="flex justify-between gap-3 border-b border-slate-100 py-1.5 dark:border-slate-800"
                  >
                    <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
                    <dd className="font-bold text-slate-900 dark:text-slate-50">{value}</dd>
                  </div>
                ))}
                <div className="flex justify-between gap-3 border-b border-slate-100 py-1.5 dark:border-slate-800">
                  <dt className="text-slate-500 dark:text-slate-400">
                    {t('gold.receiving.totalWeight')}:
                  </dt>
                  <dd className="font-extrabold text-brand-700 dark:text-brand-300">
                    {t('gold.common.grams', { value: fmtWeightValue(total) })}
                  </dd>
                </div>
              </dl>
            </FormSection>

            <FormSection
              step={5}
              title={t('gold.receiving.targetDrawers')}
              hint={t('gold.receiving.stepPlacementHint')}
              done={placedDone}
            >
              {referencedVaults.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-300 px-3 py-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  {t('gold.receiving.targetHint')}
                </p>
              ) : (
                <div className="grid gap-x-4 sm:grid-cols-2 2xl:grid-cols-3">
                  {referencedVaults.map((entry) => (
                    <VaultImpact
                      key={entry.vaultId}
                      vaultId={entry.vaultId}
                      vaultCode={entry.code}
                      lines={lines.filter((line) => line.vaultId === entry.vaultId)}
                    />
                  ))}
                </div>
              )}
            </FormSection>
          </>
        )}
      </div>
    </Dialog>
  );
};

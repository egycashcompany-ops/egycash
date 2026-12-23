// Leave Types administration (frozen design §11). The catalog is law-as-data: the most
// operational knobs are editable here (active, approval shape); structural fields (pay model,
// balance source, counting mode) display read-only — they are seed-time decisions that would
// rewrite history semantics if flipped casually. «سنوية» is not one of the types somebody asks for
// (L11): it is the balance «اعتيادي» and «عارضة» are taken from, so it stands above the list, with
// what is left of it at the year's end (carryover) as its one setting.
import { useState } from 'react';
import { isRequestableLeaveType, type LeaveTypeDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  Dialog,
  type Column,
} from '../../../../shared/ui';
import { Checkbox, Field, Input, Select } from '../../../../shared/ui/form';
import { toReaderNumeral } from '../../../../shared/lib/format';
import { useLeaveTypes, useUpdateLeaveType } from '../api/leave-queries';

const num = (v: string): number | null => (v.trim() === '' ? null : Number(v));

export const LeaveTypesPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data, isLoading, isError, error, refetch } = useLeaveTypes();
  const update = useUpdateLeaveType();
  const [editing, setEditing] = useState<LeaveTypeDto | null>(null);
  const [form, setForm] = useState({
    active: true,
    approvalShape: 'managerOnly',
    carryoverMode: 'carryAll',
    carryoverCapDays: '',
  });

  const openEdit = (x: LeaveTypeDto): void => {
    setEditing(x);
    setForm({
      active: x.active,
      approvalShape: x.approvalShape,
      carryoverMode: x.carryoverMode,
      carryoverCapDays: x.carryoverCapDays === null ? '' : String(x.carryoverCapDays),
    });
  };

  const save = (): void => {
    if (editing === null) return;
    update.mutate(
      {
        id: editing.id,
        body: {
          active: form.active,
          approvalShape: form.approvalShape as LeaveTypeDto['approvalShape'],
          carryoverMode: form.carryoverMode as LeaveTypeDto['carryoverMode'],
          carryoverCapDays: num(form.carryoverCapDays),
          version: editing.version,
        },
      },
      { onSuccess: () => setEditing(null) },
    );
  };

  const types = (data ?? []).filter(isRequestableLeaveType);
  const annual = data?.find((x) => !isRequestableLeaveType(x));
  const editsAnnual = editing !== null && !isRequestableLeaveType(editing);

  const columns: Column<LeaveTypeDto>[] = [
    { key: 'code', header: t('leave.types.code'), render: (x) => <span className="font-mono text-xs">{x.code}</span> },
    { key: 'name', header: t('leave.types.name'), render: (x) => x.name.ar },
    {
      key: 'policy',
      header: t('leave.types.policy'),
      render: (x) => (
        <span className="text-xs text-slate-500">
          {t(`leave.payModel.${x.payModel}`)} · {t(`leave.counting.${x.countingMode}`)} ·{' '}
          {t(`leave.approvalShape.${x.approvalShape}`)}
          {x.affectsEmployeeStatus ? ` · ${t('leave.types.affectsStatus')}` : ''}
        </span>
      ),
    },
    {
      key: 'active',
      header: t('leave.types.active'),
      render: (x) => (
        <Badge tone={x.active ? 'success' : 'neutral'}>
          {x.active ? t('common.yes') : t('common.no')}
        </Badge>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('leave.types.title')}
        breadcrumbs={[{ label: t('leave.module.title'), to: '/leave' }, { label: t('leave.types.title') }]}
      />
      <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
        {t('leave.types.legalNote')}
      </p>
      {annual !== undefined && (
        <Card className="mb-4">
          <CardHeader
            title={t('leave.types.annualBalance')}
            description={t('leave.types.annualBalanceHint')}
            actions={
              <Button size="sm" variant="secondary" onClick={() => openEdit(annual)}>
                {t('common.edit')}
              </Button>
            }
          />
          <CardBody>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
              <dt className="text-slate-500">{t('leave.types.carryover')}</dt>
              <dd>{t(`leave.carryover.${annual.carryoverMode}`)}</dd>
              {annual.carryoverMode === 'cap' && annual.carryoverCapDays !== null && (
                <>
                  <dt className="text-slate-500">{t('leave.types.carryoverCap')}</dt>
                  <dd>{toReaderNumeral(annual.carryoverCapDays, locale)}</dd>
                </>
              )}
            </dl>
          </CardBody>
        </Card>
      )}
      <DataTable
        columns={columns}
        rows={types}
        rowKey={(x) => x.id}
        loading={isLoading}
        error={isError ? error : undefined}
        onRetry={() => void refetch()}
        onRowClick={openEdit}
      />
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={
          editing === null
            ? ''
            : editsAnnual
              ? t('leave.types.annualBalance')
              : `${editing.name.ar} (${editing.code})`
        }
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
            <Button onClick={save} loading={update.isPending}>{t('common.save')}</Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {!editsAnnual && (
            <Field label={t('leave.types.approval')}>
              <Select value={form.approvalShape} onChange={(e) => setForm({ ...form, approvalShape: e.target.value })}>
                <option value="managerOnly">{t('leave.approvalShape.managerOnly')}</option>
                <option value="managerThenHr">{t('leave.approvalShape.managerThenHr')}</option>
              </Select>
            </Field>
          )}
          {editing?.balanceSource === 'self' && (
            <>
              <Field label={t('leave.types.carryover')}>
                <Select value={form.carryoverMode} onChange={(e) => setForm({ ...form, carryoverMode: e.target.value })}>
                  <option value="carryAll">{t('leave.carryover.carryAll')}</option>
                  <option value="cap">{t('leave.carryover.cap')}</option>
                  <option value="none">{t('leave.carryover.none')}</option>
                </Select>
              </Field>
              {form.carryoverMode === 'cap' && (
                <Field label={t('leave.types.carryoverCap')}>
                  <Input type="number" min="0" value={form.carryoverCapDays} onChange={(e) => setForm({ ...form, carryoverCapDays: e.target.value })} />
                </Field>
              )}
            </>
          )}
          {!editsAnnual && (
            <div className="sm:col-span-2">
              <Checkbox
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
                label={t('leave.types.active')}
              />
            </div>
          )}
        </div>
        {update.isError && <p className="mt-2 text-sm text-red-600">{(update.error as Error).message}</p>}
      </Dialog>
    </PageContainer>
  );
};

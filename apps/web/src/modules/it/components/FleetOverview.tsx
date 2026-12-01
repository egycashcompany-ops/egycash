// IT › Fingerprint machines — filing a branch server under an ECMS branch. (Until 2026-11-30 this file
// also drew the network map, the server cards and the people & memory card; the «Signal» pages in
// fp-signal.tsx draw all of that now.)
import { useState } from 'react';
import { type ItFpServerDto, type Locale } from '@ecms/contracts';
import { Button } from '../../../shared/ui/Button';
import { Dialog } from '../../../shared/ui/Dialog';
import { Field, Select } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useItBranchOptions } from '../api/it-queries';
import { useAssignServerBranch } from '../api/fingerprint-fleet-api';

type T = (key: string, params?: Record<string, string | number>) => string;

export const LinkDialog = ({ server, onClose, t, locale }: { server: ItFpServerDto | null; onClose: () => void; t: T; locale: Locale }): JSX.Element => {
  const branches = useItBranchOptions();
  const assign = useAssignServerBranch();
  const [branchId, setBranchId] = useState('');
  const save = async () => {
    if (!server) return;
    try {
      await assign.mutateAsync({ serverId: server.serverId, branchId });
      toast.success(t('it.fp.attention.saved'), server.name);
      setBranchId('');
      onClose();
    } catch (e) {
      toast.error(t('it.fp.toast.failed'), e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Dialog
      open={server !== null}
      onClose={onClose}
      title={t('it.fp.net.linkTitle', { name: server?.name ?? '' })}
      description={t('it.fp.net.linkHint')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('it.fp.cancel')}
          </Button>
          <Button disabled={!branchId} loading={assign.isPending} onClick={() => void save()}>
            {t('it.fp.attention.save')}
          </Button>
        </>
      }
    >
      <Field label={t('it.fp.filter.branch')} htmlFor="fpo-link">
        <Select id="fpo-link" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
          <option value="">{t('it.fp.attention.choose')}</option>
          {(branches.data ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.name[locale] || b.name.en}
            </option>
          ))}
        </Select>
      </Field>
    </Dialog>
  );
};

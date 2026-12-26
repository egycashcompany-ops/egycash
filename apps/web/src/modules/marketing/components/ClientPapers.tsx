// A client's papers «مستندات العميل» (marketing-module-design §5.1): the shared card, as a supplier's,
// each paper with its kind. Whoever sees the client opens them, so the card says that a paper which
// shows prices does not belong here; from M2 its place is its contract.
import {
  MARKETING_CLIENT_MAX_PAPERS,
  MARKETING_CLIENT_PAPER_MAX_MB,
  MARKETING_CLIENT_PAPER_MIMES,
  type Locale,
  type MarketingClientDetailDto,
} from '@ecms/contracts';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { localized } from '../../../shared/lib/format';
import { RecordPapers } from '../../../shared/ui/RecordPapers';
import { fetchClientPaper } from '../api/clients-api';
import { useAddClientPaper, useRemoveClientPaper } from '../api/clients-queries';
import { usePaperKinds } from './usePaperKinds';

const PAPER_RULES = {
  mimes: MARKETING_CLIENT_PAPER_MIMES,
  maxMb: MARKETING_CLIENT_PAPER_MAX_MB,
} as const;

export const ClientPapers = ({
  client,
  onScanPending,
  className,
}: {
  client: MarketingClientDetailDto;
  /** A paper's viewer met a scan not yet answered: read the record again. */
  onScanPending: () => void;
  className?: string;
}): JSX.Element => {
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const mayEdit = can('marketingClient.edit');
  const kinds = usePaperKinds('marketing.clients.papers', mayEdit);
  const add = useAddClientPaper();
  const remove = useRemoveClientPaper();
  return (
    <RecordPapers
      recordId={client.id}
      about={`${localized(client.name, locale)} — ${client.code}`}
      papers={client.papers.map((paper) => ({
        ...paper,
        id: paper.paperId,
        kindName: paper.kindName === null ? null : localized(paper.kindName, locale),
      }))}
      max={MARKETING_CLIENT_MAX_PAPERS}
      rules={PAPER_RULES}
      kinds={kinds}
      words="marketing.clients.papers"
      mark="client"
      dialogMark="marketing"
      mayEdit={mayEdit}
      adding={add.isPending}
      removing={remove.isPending}
      onAdd={({ file, label, kindId }) =>
        add.mutateAsync({ id: client.id, file, label, kindId, version: client.version })
      }
      onRemove={(paperId) =>
        remove.mutateAsync({ id: client.id, paperId, version: client.version })
      }
      load={(paperId) => fetchClientPaper(client.id, paperId)}
      onScanPending={onScanPending}
      {...(className === undefined ? {} : { className })}
    />
  );
};

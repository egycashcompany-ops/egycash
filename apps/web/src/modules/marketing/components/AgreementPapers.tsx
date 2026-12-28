// The papers of a contract or an annex: the shared card, each paper with its kind, and the signed copy,
// which stays. They are for a reader who sees prices, as the signed copy shows them (§8): anyone else is
// told so in the card's place.
import {
  MARKETING_CONTRACT_PAPER_MAX_MB,
  MARKETING_CLIENT_PAPER_MIMES,
  MARKETING_CONTRACT_MAX_PAPERS,
  type Locale,
  type MarketingAgreementKind,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { localized } from '../../../shared/lib/format';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { RecordPapers } from '../../../shared/ui/RecordPapers';
import { fetchAgreementPaper, type AgreementDetail } from '../api/agreements-api';
import { useAddAgreementPaper, useRemoveAgreementPaper } from '../api/agreements-queries';
import { usePaperKinds } from './usePaperKinds';

const WORDS = 'marketing.agreements.papers';

const PAPER_RULES = {
  mimes: MARKETING_CLIENT_PAPER_MIMES,
  maxMb: MARKETING_CONTRACT_PAPER_MAX_MB,
} as const;

export const AgreementPapers = ({
  kind,
  document,
  about,
  onScanPending,
  className,
}: {
  kind: MarketingAgreementKind;
  document: AgreementDetail;
  about: string;
  /** A paper's viewer met a scan not yet answered: read the document again. */
  onScanPending: () => void;
  className?: string;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const mayEdit = document.pricesShown && can('marketingContract.edit');
  const kinds = usePaperKinds(WORDS, mayEdit);
  const add = useAddAgreementPaper(kind);
  const remove = useRemoveAgreementPaper(kind);
  const of = { kind, id: document.id, version: document.version };
  if (!document.pricesShown) {
    return (
      <Card {...(className === undefined ? {} : { className })}>
        <CardHeader title={t(`${WORDS}.title`)} />
        <CardBody>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${WORDS}.withheld`)}</p>
        </CardBody>
      </Card>
    );
  }
  return (
    <RecordPapers
      recordId={document.id}
      about={about}
      papers={document.papers.map((paper) => ({
        ...paper,
        id: paper.paperId,
        kindName: paper.isSignedCopy
          ? t(`${WORDS}.signedCopy`)
          : paper.kindName === null
            ? null
            : localized(paper.kindName, locale),
        kept: paper.isSignedCopy,
      }))}
      max={MARKETING_CONTRACT_MAX_PAPERS}
      rules={PAPER_RULES}
      kinds={kinds}
      words={WORDS}
      mark="agreement"
      dialogMark="marketing"
      mayEdit={mayEdit}
      adding={add.isPending}
      removing={remove.isPending}
      onAdd={({ file, label, kindId }) => add.mutateAsync({ of, file, label, kindId })}
      onRemove={(paperId) => remove.mutateAsync({ of, paperId })}
      load={(paperId) => fetchAgreementPaper(of, paperId)}
      onScanPending={onScanPending}
      {...(className === undefined ? {} : { className })}
    />
  );
};

// The header buttons of a contract's page and of an annex's, and the dialogs they open. EVERY BUTTON IS
// AN ACT THE SERVER LISTED (`acts`), never derived here from the state or the reader's keys. The edit and
// a new annex are forms of the page's own, so it opens them; the decision stands in the approval panel.
//
// A DIALOG ACTS ON THE DOCUMENT AS IT WAS WHEN THE DIALOG OPENED. Read live, a re-read behind it would hand
// it the version of a document its reader never saw, and the server's check of the version would pass.
import { useState } from 'react';
import {
  type MarketingAgreementAct,
  type MarketingAgreementKind,
  type MarketingContractDetailDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { Button } from '../../../shared/ui/Button';
import { EditIcon, PlusIcon } from '../../../shared/ui/icons';
import { type AgreementDetail } from '../api/agreements-api';
import { HEADER_ACTS, actWordKey } from '../lib/agreement-view';
import {
  ActivateDialog,
  ConfirmActDialog,
  TerminateDialog,
  type ConfirmedAct,
} from './AgreementActDialogs';

const CONFIRMED: readonly ConfirmedAct[] = ['submit', 'withdraw', 'reopen', 'delete'];
/** What moves the document on; every other act is secondary. */
const PRIMARY: readonly MarketingAgreementAct[] = ['submit', 'sign', 'addAnnex'];

const ICONS: Partial<Record<MarketingAgreementAct, JSX.Element>> = {
  edit: <EditIcon className="h-4 w-4" />,
  addAnnex: <PlusIcon className="h-4 w-4" />,
};

export const AgreementActs = ({
  kind,
  document,
  about,
  onEdit,
  onAddAnnex,
  onDeleted,
}: {
  kind: MarketingAgreementKind;
  document: AgreementDetail;
  about: string;
  onEdit: () => void;
  onAddAnnex?: () => void;
  onDeleted: () => void;
}): JSX.Element => {
  const t = useT();
  const [open, setOpen] = useState<{ act: MarketingAgreementAct; on: AgreementDetail } | null>(
    null,
  );
  const close = (): void => setOpen(null);
  const on = open?.on ?? document;
  const dialog = {
    of: { kind, id: on.id, version: on.version },
    about,
    onClose: close,
  };
  const press = (act: MarketingAgreementAct): void => {
    if (act === 'edit') onEdit();
    else if (act === 'addAnnex') onAddAnnex?.();
    else setOpen({ act, on: document });
  };
  const word = (act: MarketingAgreementAct): string =>
    act === 'terminate' && document.status === 'terminated'
      ? t('marketing.agreements.terminate.correct')
      : t(actWordKey(act, kind));
  return (
    <>
      {HEADER_ACTS.filter((act) => document.acts.includes(act)).map((act) => (
        <Button
          key={act}
          size="sm"
          variant={PRIMARY.includes(act) ? 'primary' : 'secondary'}
          data-agreement-act={act}
          {...(ICONS[act] === undefined ? {} : { leftIcon: ICONS[act] })}
          onClick={() => press(act)}
        >
          {word(act)}
        </Button>
      ))}
      {CONFIRMED.map((act) => (
        <ConfirmActDialog
          key={act}
          act={act}
          open={open?.act === act}
          onDeleted={onDeleted}
          changesPrices={!('priceTableId' in on) || on.priceTableId !== null}
          {...dialog}
        />
      ))}
      <ActivateDialog how="sign" open={open?.act === 'sign'} {...dialog} />
      <ActivateDialog how="register" open={open?.act === 'register'} {...dialog} />
      {kind === 'contract' && (
        <TerminateDialog
          open={open?.act === 'terminate'}
          onClose={close}
          contract={on as MarketingContractDetailDto}
        />
      )}
    </>
  );
};

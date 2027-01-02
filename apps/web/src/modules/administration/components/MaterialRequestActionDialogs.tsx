// A material request's acts, each a dialog on its record (P6 plan §9.4; P6.W1b): the submission, the decision
// with what it lowers, the return for amendment, and the cancel, which is its requester's own withdrawal too.
// They are the purchase request's dialogs (`PurchaseRequestActionDialogs.tsx`), for the two kinds of request
// go the same way to a decision; what each is handed here is this kind's: its own write, and the words of a
// refusal (`lib/material-request-refusals.ts`).
//
// A REFUSAL NAMES EACH LINE BY ITS ITEM, one a line, since the record numbers none; and it is worded over the
// record as it was pressed, whose lines the server numbered. A submission is answered with all that the draft
// lacks at once, so nothing is checked before the press; the record, read again, marks a retired item and a
// changed unit.
import { type AdministrationMaterialRequestDetailDto } from '@ecms/contracts';
import { localized } from '../../../shared/lib/format';
import {
  useCancelMaterialRequest,
  useDecideMaterialRequest,
  useReturnMaterialRequest,
  useSubmitMaterialRequest,
} from '../api/material-requests-queries';
import { materialRefusalAlert, materialRefusalWords } from '../lib/material-request-refusals';
import { materialCancelGoneKey } from '../lib/material-request-view';
import { isolatedLabel } from './DocumentAttachments';
import {
  CancelRequestDialog,
  DecideRequestDialog,
  ReturnRequestDialog,
  SubmitRequestDialog,
  type CancelAct,
  type RequestActDialogProps,
  type RequestKind,
} from './PurchaseRequestActionDialogs';

export type MaterialRequestActDialogProps =
  RequestActDialogProps<AdministrationMaterialRequestDetailDto>;

const refusal: RequestKind<AdministrationMaterialRequestDetailDto>['refusal'] = (
  { error, request },
  locale,
  t,
  shown,
) =>
  materialRefusalAlert(error, locale, t, {
    ...(shown === undefined ? {} : { shown: (place) => !('warehouse' in place) && shown(place) }),
    itemName: (index) => {
      const line = request.lines[index];
      return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
    },
  });

export const SubmitMaterialRequestDialog = (props: MaterialRequestActDialogProps): JSX.Element => {
  const write = useSubmitMaterialRequest();
  return <SubmitRequestDialog {...props} write={write} refusal={refusal} />;
};

export const DecideMaterialRequestDialog = (props: MaterialRequestActDialogProps): JSX.Element => {
  const write = useDecideMaterialRequest();
  return <DecideRequestDialog {...props} write={write} refusal={refusal} />;
};

export const ReturnMaterialRequestDialog = (props: MaterialRequestActDialogProps): JSX.Element => {
  const write = useReturnMaterialRequest();
  return <ReturnRequestDialog {...props} write={write} refusal={refusal} />;
};

export const CancelMaterialRequestDialog = (
  props: CancelAct & MaterialRequestActDialogProps,
): JSX.Element => {
  const write = useCancelMaterialRequest();
  const { request, act } = props;
  return (
    <CancelRequestDialog
      {...props}
      write={write}
      refusal={refusal}
      // A stock issue in draft takes the cancel away and moves nothing of the request (P6 plan §7.5): on the
      // version they pressed on, what the server said is why the act is gone.
      gone={(refused, locale, t) =>
        refused !== null &&
        refused.request.version === request.version &&
        materialRefusalWords(refused.error).length > 0
          ? refusal(refused, locale, t)
          : t(materialCancelGoneKey(request, act))
      }
    />
  );
};

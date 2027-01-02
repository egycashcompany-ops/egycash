// A material request's editor (P6 plan §9.4; P6.W2): a department's focal point writes what it asks of a store.
// One form for the two routes, a new request and a stored draft, written after the stock adjustment's editor
// with its line cards and its saves: Save stays enabled and names what is missing, a refusal is said above
// the form and beside what it names, and a stale save rebases the form on the draft as it now is.
//
// THE STORE IS CHOSEN FROM A SHORT LIST, every store in use of the branch the request is filed in, and not
// searched for: whoever asks may read no register of stores, nor know what the one they want is called. A
// draft may change it, as long as it is one. One that went out of use since stays named, and said to be so,
// for every save is refused until another is chosen.
//
// A NEW REQUEST ASKS FOR ITS STORES FIRST, which is where the server says who may begin none: a login with no
// employee, one HR gave no department, a branch that is not the top bar's. No form is opened for what its
// save would be refused, nor in a branch with no store to ask.
//
// NOTHING IS SAID OF THE STOCK, and no quantity is held to it: the store weighs that when it gives.
//
// A SAVE ASKS FOR LITTLE, FOR A DRAFT GOES NOWHERE: it may hold no line yet. What it lacks is asked at the
// submission, which is an act on the record, where its papers are attached too. An item retired since, which a
// save takes and a submission does not, is said beside it.
//
// WHAT IS TYPED STAYS until a save is taken or the reader leaves. The form opens when it may be written, and
// is kept: if the draft can no longer be edited, a red box says so, with a link to its record, and Save is
// disabled under a short word of why.
//
// ONE PRESS SENDS ONE SAVE, and one answered after the reader left says what became of it, taken or refused,
// and takes them nowhere (`editor-save.ts`).
//
// A NEW REQUEST WHOSE SAVE WAS NOT ANSWERED may be a draft already, which another press would write twice: the
// alert says so, and links to the drafts in a tab of their own, so the form waits here. An answer with no body
// (204) says the request is out of the reader's reach, so they go to the department's home.
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { type AdministrationMaterialRequestDetailDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Field, Form, FormActions, Select, Textarea } from '../../../shared/ui/form';
import { PlusIcon } from '../../../shared/ui/icons';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import {
  useCreateMaterialRequest,
  useMaterialRequest,
  useRequestableWarehouses,
  useRereadMaterialRequest,
  useUpdateMaterialRequest,
} from '../api/material-requests-queries';
import { isolatedLabel } from '../components/DocumentAttachments';
import { MaterialRequestLineFields } from '../components/MaterialRequestLineFields';
import { sayRequestOutcome } from '../components/PurchaseRequestActionDialogs';
import { RecordErrorState } from '../components/RecordErrorState';
import {
  DraftAlert,
  DraftShut,
  DraftUnread,
  capTone,
  whyNotEditable,
  type Behind,
} from '../components/StockDraftParts';
import { warehousePickerLabel } from '../components/WarehousePicker';
import { sayLateRefusal, useEditorSave } from '../components/editor-save';
import {
  materialChanges,
  materialCreateBody,
  materialFormFrom,
  materialLineRequired,
  materialRefusalStands,
  newMaterialForm,
  newMaterialLine,
  rebaseMaterialAfterStale,
  retiredItems,
  storeChoices,
  type MaterialLineForm,
  type MaterialRequestForm,
  type MaterialStore,
  type SentMaterialRequest,
} from '../lib/material-request-form';
import {
  materialRefusalAlert,
  materialRefusalAt,
  materialRefusalWords,
  materialStartKey,
} from '../lib/material-request-refusals';
import { MAX_LINES, REQUEST_TEXT_MAX } from '../lib/purchase-request-form';
import { actOf, unnumberedKey } from '../lib/purchase-request-view';
import { isStaleRefusal, maybeStored } from '../lib/refusals';

const P = 'administration.materialRequests';
const E = 'administration.materialRequests.editor';
/** What any request is called by: a purchase request's own words, which name neither kind. */
const ANY = 'administration.purchaseRequests';
const REGISTER = '/administration/material-requests';

/** The stores as they were last read, and how to ask again where they could not be. */
interface Stores {
  read: readonly MaterialStore[] | undefined;
  failed: boolean;
  fetching: boolean;
  retry: () => void;
}

const storesOf = ({
  data,
  error,
  isFetching,
  refetch,
}: ReturnType<typeof useRequestableWarehouses>): Stores => ({
  read: data,
  failed: data === undefined && error !== null,
  fetching: isFetching,
  retry: () => void refetch(),
});

const EditorForm = ({
  request,
  stores,
  behind,
}: {
  /** The draft as it was last read; null for a new request. */
  request: AdministrationMaterialRequestDetailDto | null;
  stores: Stores;
  behind: Behind | null;
}): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The draft the next Save is judged against: the one the page opened, or the one a stale save re-read.
  // A re-read underneath with no refusal (a realtime signal) leaves the typing alone.
  const [base, setBase] = useState(request);
  const [form, setForm] = useState<MaterialRequestForm>(() =>
    request === null ? newMaterialForm(stores.read ?? []) : materialFormFrom(request),
  );
  const [failure, setFailure] = useState<unknown>(null);
  /** A stale save's re-read failed: the form still stands on the draft it was opened on. */
  const [rereadFailed, setRereadFailed] = useState(false);
  const [rereading, setRereading] = useState(false);
  /** What each edit sent whose answer never came: the server may hold it all the same. */
  const [unanswered, setUnanswered] = useState<readonly MaterialRequestForm[]>([]);
  /** What the refused save sent: its refusal names a line by its place there. */
  const [sent, setSent] = useState<SentMaterialRequest>({ store: null, lines: [] });
  const added = useRef(0);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const capRef = useRef<HTMLParagraphElement | null>(null);
  const create = useCreateMaterialRequest();
  const update = useUpdateMaterialRequest();
  const reread = useRereadMaterialRequest();
  const { once, stillHere } = useEditorSave();

  // Save is pressed at the form's foot, below up to a hundred lines: each new refusal is brought into
  // view, as the missing-fields banner does for its own.
  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

  // The draft as it was last known: the page's reading, unless what this form was answered is newer.
  const current =
    base !== null && request !== null && request.version >= base.version ? request : base;
  const whyNot = whyNotEditable(current, {
    notEditable: t(`${ANY}.editor.notEditable`),
    reason: (reason) => t(`${ANY}.reasons.${reason}`),
    movedOn: (status) => t(`${E}.movedOn`, { status: t(`${ANY}.status.${status}`) }),
  });

  const setLines = (press: (lines: MaterialLineForm[]) => MaterialLineForm[]): void =>
    setForm((prev) => ({ ...prev, lines: press(prev.lines) }));
  const addLine = (): void => {
    added.current += 1;
    const line = newMaterialLine(added.current);
    setLines((lines) => [...lines, line]);
  };

  const required = useRequiredFields([
    {
      key: 'store',
      label: t('administration.stockAdjustments.fields.warehouse'),
      ok: form.store !== null,
    },
    ...form.lines.flatMap((line, index) => {
      const filled = materialLineRequired(line);
      const n = formatNumber(index + 1, locale);
      return [
        { key: `item-${line.key}`, label: t(`${ANY}.editor.lineItem`, { n }), ok: filled.item },
        { key: `qty-${line.key}`, label: t(`${ANY}.editor.lineQty`, { n }), ok: filled.qty },
      ];
    }),
  ]);

  // ── What the last save was refused for ──
  // What the reader has answered since is said no more, and once all of it is, neither is the alert:
  // only the next save can say whether that was enough.
  const stands = materialRefusalStands(sent, form);
  const refused = materialRefusalWords(failure, true);
  const words = refused.filter(({ place }) => place === null || stands(place));
  const wordAt = (place: Parameters<typeof materialRefusalAt>[1]): string | undefined => {
    const key = materialRefusalAt(words, place);
    return key === undefined ? undefined : t(key);
  };
  const lineWords = (key: string): Record<'line' | 'item', string | undefined> => {
    const line = sent.lines.findIndex((one) => one.key === key);
    return { line: wordAt({ line, part: 'lineId' }), item: wordAt({ line, part: 'itemId' }) };
  };
  /** A new request that may be saved already: the drafts show it. */
  const lost = base === null && failure !== null && maybeStored(failure);
  const alert = ((): string | null => {
    if (whyNot !== null) return whyNot.whole;
    if (failure === null || (refused.length > 0 && words.length === 0)) return null;
    if (lost) return t(`${E}.recordUnknown`);
    // A stale save says the form was rebased only once it was; a re-read that failed says that.
    if (isStaleRefusal(failure)) {
      return t(rereadFailed ? `${ANY}.editor.staleUnread` : `${ANY}.editor.stale`);
    }
    return materialRefusalAlert(failure, locale, t, {
      onForm: true,
      shown: (place) => 'warehouse' in place || ('part' in place && place.part !== 'qty'),
    });
  })();

  // ── The save ──
  // Someone saved the draft since it was opened: lay the reader's own changes over it as it now is, so
  // the next Save carries its version and never undoes the other save. The boxes stay open while the
  // save and the re-read are out, so the form merged is the one held when the answer comes, not the one
  // the press sent. "Someone" may be this reader, by a save whose answer never came. A re-read that
  // fails leaves the form as it stands, and the alert offers it again.
  const rebase = async (judgedOn: AdministrationMaterialRequestDetailDto): Promise<void> => {
    setRereading(true);
    const fresh = await reread(judgedOn.id).catch(() => null);
    setRereading(false);
    setRereadFailed(fresh === null);
    if (fresh === null) return;
    setBase(fresh);
    setForm((held) =>
      rebaseMaterialAfterStale(
        materialFormFrom(judgedOn),
        held,
        materialFormFrom(fresh),
        unanswered,
      ),
    );
    setUnanswered([]);
  };

  const done = (
    outcome: string,
    answered: AdministrationMaterialRequestDetailDto | undefined,
  ): void => {
    sayRequestOutcome(t, t(outcome), answered);
    if (!stillHere()) return;
    navigate(answered === undefined ? '/administration' : `${REGISTER}/${answered.id}`);
  };
  /**
   * Why a save was refused: said on the page, or once the reader left it as any late refusal is. It names
   * then the item of a line, as the record's dialogs do, for no card is left to say it beside.
   */
  const refuse = (error: unknown): false => {
    if (stillHere()) setFailure(error);
    else {
      sayLateRefusal(t, error, {
        act: t(base === null ? `${P}.create` : `${E}.editTitle`),
        of: base?.number ?? null,
        words: materialRefusalAlert(error, locale, t, {
          onForm: true,
          itemName: (index) => {
            const name = form.lines[index]?.itemName ?? null;
            return name === null ? undefined : isolatedLabel(localized(name, locale));
          },
        }),
        unknown: base === null ? t(`${E}.recordUnknown`) : undefined,
        unanswered: unanswered.length > 0,
      });
    }
    return false;
  };
  /** The two saves, each answering whether it was taken. */
  const saveNew = async (): Promise<boolean> => {
    setSent(form);
    try {
      done(`${ANY}.created`, await create.mutateAsync(materialCreateBody(form)));
      return true;
    } catch (error) {
      return refuse(error);
    }
  };
  const saveStored = async (judgedOn: AdministrationMaterialRequestDetailDto): Promise<boolean> => {
    const changes = materialChanges(form, judgedOn);
    setSent({ store: form.store, lines: changes.lines === undefined ? [] : form.lines });
    try {
      const body = { ...changes, version: judgedOn.version };
      done(`${ANY}.updated`, await update.mutateAsync({ id: judgedOn.id, body }));
      return true;
    } catch (error) {
      if (maybeStored(error)) setUnanswered((prev) => [...prev, form]);
      // The stale sentence is said once the re-read has answered, rebased or not.
      if (isStaleRefusal(error) && stillHere()) await rebase(judgedOn);
      return refuse(error);
    }
  };
  // No press adds a line past the most a draft takes, but a stale save's merge can hold more, what each
  // side added. The contract refuses such a save whole, with no word to say why, so none is sent.
  const full = form.lines.length >= MAX_LINES;
  const over = form.lines.length > MAX_LINES;
  const save = async (): Promise<void> => {
    if (whyNot !== null) return;
    if (over) {
      capRef.current?.focus();
      return;
    }
    await once(() => {
      setFailure(null);
      setRereadFailed(false);
      return base === null ? saveNew() : saveStored(base);
    });
  };

  // ── The store ──
  const { offered, missing } = storeChoices(stores.read, form.store, base !== null);
  const nameOf = (store: MaterialStore): string =>
    warehousePickerLabel({ ...store, branchName: null }, locale);
  const missingWord =
    missing === 'retired'
      ? 'administration.purchaseOrders.refusals.warehouseInactive'
      : `${E}.storeNotOffered`;
  // With no store to choose in its place, whom to ask is said, and not that another be chosen.
  const storeWord =
    stores.read?.length === 0
      ? t(`${E}.noStoreLeft`)
      : (wordAt({ warehouse: true }) ?? (missing === null ? undefined : t(missingWord)));
  const chosen = form.store?.warehouseId ?? '';
  const gone = retiredItems(current);

  return (
    <PageContainer>
      <PageHeader
        title={t(base === null ? `${P}.create` : `${E}.editTitle`)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.materialRequests'), to: REGISTER },
          {
            label:
              current === null
                ? t(`${ANY}.editor.newCrumb`)
                : (current.number ?? t(unnumberedKey(current.status))),
          },
        ]}
      />

      <Form onSubmit={required.guard(save)}>
        <MissingFieldsBanner missing={required.missing} attempt={required.attempt} />
        {alert !== null && (
          <DraftAlert
            ref={alertRef}
            words={alert}
            links={[
              // The register keeps its last filters on a bare address, and they may hide the draft.
              ...(lost
                ? [
                    {
                      to: `${REGISTER}?status=draft`,
                      label: t('administration.nav.materialRequests'),
                    },
                  ]
                : []),
              ...(whyNot !== null && base !== null
                ? [{ to: `${REGISTER}/${base.id}`, label: t(`${E}.record`) }]
                : []),
            ]}
            retry={
              rereadFailed && base !== null
                ? { loading: rereading, press: () => void rebase(base) }
                : null
            }
          />
        )}
        {behind !== null && !rereadFailed && (
          <DraftUnread mark={{ 'data-material-unread': '' }} behind={behind} />
        )}

        <Card>
          <CardHeader title={t(`${ANY}.sections.request`)} />
          <CardBody className="space-y-4">
            <Field
              label={t('administration.stockAdjustments.fields.warehouse')}
              htmlFor="material-store"
              required
              missing={required.isMissing('store')}
              error={storeWord}
            >
              <Select
                id="material-store"
                value={chosen}
                error={storeWord !== undefined}
                onChange={(e) => {
                  const { value } = e.target;
                  const store = offered.find(({ warehouseId }) => warehouseId === value) ?? null;
                  setForm((prev) => ({ ...prev, store }));
                }}
              >
                <option value="">{t('common.select')}</option>
                {offered.map((store) => (
                  <option key={store.warehouseId} value={store.warehouseId}>
                    {missing === 'retired' && store.warehouseId === chosen
                      ? `${nameOf(store)} — ${t('administration.status.inactive')}`
                      : nameOf(store)}
                  </option>
                ))}
              </Select>
            </Field>
            {stores.failed && (
              <DraftUnread
                mark={{ 'data-material-stores-unread': '' }}
                behind={{
                  words: t(`${E}.storesUnread`),
                  fetching: stores.fetching,
                  retry: stores.retry,
                }}
              />
            )}
            <Field label={t(`${ANY}.fields.notes`)} htmlFor="material-notes">
              <Textarea
                id="material-notes"
                dir="auto"
                rows={2}
                maxLength={REQUEST_TEXT_MAX}
                value={form.notes}
                onChange={(e) => {
                  const notes = e.target.value;
                  setForm((prev) => ({ ...prev, notes }));
                }}
              />
            </Field>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t(`${ANY}.sections.lines`)} />
          <CardBody className="space-y-3">
            {form.lines.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t(`${ANY}.editor.noLines`)}
              </p>
            ) : (
              <ol className="space-y-3">
                {form.lines.map((line, index) => (
                  <MaterialRequestLineFields
                    key={line.key}
                    line={line}
                    n={formatNumber(index + 1, locale)}
                    retired={line.lineId !== null && gone.get(line.lineId) === line.itemId}
                    words={lineWords(line.key)}
                    isMissing={(box) => required.isMissing(`${box}-${line.key}`)}
                    onChange={(change) =>
                      setLines((lines) =>
                        lines.map((one) => (one.key === line.key ? { ...one, ...change } : one)),
                      )
                    }
                    onRemove={() =>
                      setLines((lines) => lines.filter(({ key }) => key !== line.key))
                    }
                  />
                ))}
              </ol>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<PlusIcon className="h-4 w-4" />}
                disabled={full}
                onClick={addLine}
              >
                {t(`${ANY}.editor.addLine`)}
              </Button>
              {full && (
                <p ref={capRef} tabIndex={-1} className={capTone(over)}>
                  {t(`${ANY}.editor.linesFull`)}
                </p>
              )}
            </div>
          </CardBody>
        </Card>

        {whyNot !== null && (
          <p className="text-end text-sm text-red-600 dark:text-red-400" data-material-held="">
            {whyNot.word}
          </p>
        )}
        <FormActions>
          <Button
            variant="ghost"
            onClick={() => navigate(base === null ? REGISTER : `${REGISTER}/${base.id}`)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            loading={create.isPending || update.isPending || rereading}
            disabled={whyNot !== null}
            {...(whyNot === null ? {} : { title: whyNot.word })}
          >
            {t('common.save')}
          </Button>
        </FormActions>
      </Form>
    </PageContainer>
  );
};

const StoredMaterialRequest = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const { data: request, error, isFetching, refetch } = useMaterialRequest(id);
  const stores = useRequestableWarehouses(id);
  // The form opens when the edit is first offered, and is then kept with what was typed on it.
  const [kept, setKept] = useState(false);

  if (request === undefined) {
    return (
      <PageContainer>
        {error === null ? (
          <LoadingState />
        ) : (
          <RecordErrorState error={error} onRetry={() => void refetch()} />
        )}
      </PageContainer>
    );
  }
  const act = actOf(request, 'edit');
  // Fails closed: no form for what the server does not offer this reader.
  if (act?.enabled !== true && !kept) {
    return (
      <DraftShut
        title={t(`${ANY}.editor.notEditable`)}
        reason={act === undefined || act.reason === null ? null : t(`${ANY}.reasons.${act.reason}`)}
        record={{
          to: `${REGISTER}/${request.id}`,
          label: request.number ?? t(unnumberedKey(request.status)),
        }}
      />
    );
  }
  if (!kept) setKept(true);
  return (
    <EditorForm
      request={request}
      stores={storesOf(stores)}
      behind={
        error === null
          ? null
          : { words: t(`${E}.unread`), fetching: isFetching, retry: () => void refetch() }
      }
    />
  );
};

const NewMaterialRequest = (): JSX.Element => {
  const t = useT();
  const stores = useRequestableWarehouses();
  // Opened once there is a store to ask, and then kept with what was typed on it.
  const [kept, setKept] = useState(false);
  const { data, error, refetch } = stores;
  const register = { to: REGISTER, label: t('administration.nav.materialRequests') };

  if (data === undefined) {
    const why = materialStartKey(error);
    if (why !== null) {
      return <DraftShut title={t(`${E}.notStarted`)} reason={t(why)} record={register} />;
    }
    return (
      <PageContainer>
        {error === null ? (
          <LoadingState />
        ) : (
          <RecordErrorState error={error} onRetry={() => void refetch()} />
        )}
      </PageContainer>
    );
  }
  if (data.length === 0 && !kept) {
    return <DraftShut title={t(`${E}.noStore`)} reason={t(`${E}.noStoreWhy`)} record={register} />;
  }
  if (!kept) setKept(true);
  return <EditorForm request={null} stores={storesOf(stores)} behind={null} />;
};

/** Keyed by the draft it changes, so nothing typed outlives the request it was typed on. */
export const MaterialRequestEditorPage = (): JSX.Element => {
  const { id } = useParams<{ id?: string }>();
  return id === undefined ? <NewMaterialRequest /> : <StoredMaterialRequest key={id} id={id} />;
};

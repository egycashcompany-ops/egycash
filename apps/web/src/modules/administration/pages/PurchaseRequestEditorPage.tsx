// A purchase request's editor (P2 plan §9.2, §9.5): a new request, or its requester's draft. A page,
// not a dialog — a request holds up to a hundred lines, each with an item search — written in the
// shape of the project's editor pages (Organization's form pages, Fleet's custody memo editor),
// with the module's own form rules: Save stays enabled and names what is missing, a refusal is said
// above the form in the reader's words and beside the line it names, and a stale save rebases the
// form on the request as it now is. A stale save whose re-read fails rebases nothing and says so,
// with the shared retry beside it, which reads the request again and rebases then.
//
// WHAT IT SENDS: a create sends what is set and every line in the order entered; an edit sends what
// changed, `lines` whole once any line differs, each kept line with its `lineId` — also when its
// item is changed — so the server keeps the line it already has (P2 plan §4.2). The requester, the
// branch and the department are never sent: the server reads them from the caller (design §7.3,
// §7.5). Submission is the record's act, never this page's.
//
// ONE PRESS SENDS ONE SAVE, and one answered after the reader left says what became of it, taken or
// refused, and takes them nowhere (`editor-save.ts`).
//
// WHO MAY EDIT: the record's `availableActions` says, as for every act. The edit route on a request
// whose `edit` is not enabled — no longer a draft, or not the reader's own — draws no form, and says
// why with the reason the server gave.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { type AdministrationPurchaseRequestDetailDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Field, Form, FormActions, Input, Textarea } from '../../../shared/ui/form';
import { PlusIcon, TrashIcon } from '../../../shared/ui/icons';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { formatNumber, localized } from '../../../shared/lib/format';
import {
  useCreatePurchaseRequest,
  usePurchaseRequest,
  useRereadPurchaseRequest,
  useUpdatePurchaseRequest,
} from '../api/purchase-requests-queries';
import { ItemPicker, itemPickerLabel } from '../components/ItemPicker';
import { isolatedLabel } from '../components/PurchaseRequestAttachments';
import { sayLateRefusal, useEditorSave } from '../components/editor-save';
import {
  LINE_NOTES_MAX,
  MAX_LINES,
  REQUEST_TEXT_MAX,
  lineRequired,
  newLine,
  qtyOk,
  rebaseAfterStale,
  refusalStands,
  requestChanges,
  requestCreateBody,
  requestFormFrom,
  type RequestForm,
  type RequestLineForm,
} from '../lib/purchase-request-form';
import { actOf, unnumberedKey } from '../lib/purchase-request-view';
import {
  isStaleRefusal,
  maybeStored,
  requestRefusalAlert,
  requestRefusalAt,
  requestRefusalWords,
} from '../lib/refusals';

const P = 'administration.purchaseRequests';
const REGISTER = '/administration/purchase-requests';

/** The cap on the lines, said once they are full; in the refusals' red once they are past it. */
const CAP = 'text-sm text-slate-500 dark:text-slate-400';
const OVER = 'text-sm text-red-600 focus:outline-none dark:text-red-400';

/** The form, over the request it edits (`null` for a new one). */
const EditorForm = ({
  opened,
}: {
  opened: AdministrationPurchaseRequestDetailDto | null;
}): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The request the next Save is judged against: the one the page opened, or the one a stale save
  // re-read. A re-read underneath with no refusal (a realtime signal) leaves the typing alone.
  const [base, setBase] = useState(opened);
  const [form, setForm] = useState<RequestForm>(() => requestFormFrom(opened));
  const [failure, setFailure] = useState<unknown>(null);
  /** A stale save's re-read failed: the form still stands on the request it was opened on. */
  const [rereadFailed, setRereadFailed] = useState(false);
  const [rereading, setRereading] = useState(false);
  /** The lines the refused save sent: a line's refusal names its index there. */
  const [sent, setSent] = useState<readonly RequestLineForm[]>([]);
  /** The forms of saves that may have been stored though no answer said so. */
  const [unanswered, setUnanswered] = useState<readonly RequestForm[]>([]);
  const added = useRef(0);
  const alertRef = useRef<HTMLDivElement | null>(null);
  /** What says how many lines a request takes: a Save stopped for more sends the focus there. */
  const capRef = useRef<HTMLParagraphElement | null>(null);
  const create = useCreatePurchaseRequest();
  const update = useUpdatePurchaseRequest();
  const reread = useRereadPurchaseRequest();
  const { once, stillHere } = useEditorSave();

  const recordPath = base === null ? null : `${REGISTER}/${base.id}`;
  const title = base === null ? null : (base.number ?? t(unnumberedKey(base.status)));

  // Save is pressed at the form's foot, up to a hundred line cards below the refusal: each new one
  // is brought into view, or the press would look like nothing happened — and a stale one has also
  // rebased the fields — as the missing-fields banner does for its own.
  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

  const set = <K extends keyof RequestForm>(key: K, value: RequestForm[K]): void =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const setLine = (key: string, change: Partial<RequestLineForm>): void =>
    setForm((prev) => ({
      ...prev,
      lines: prev.lines.map((line) => (line.key === key ? { ...line, ...change } : line)),
    }));
  const addLine = (): void => {
    added.current += 1;
    const line = newLine(added.current);
    setForm((prev) => ({ ...prev, lines: [...prev.lines, line] }));
  };
  const removeLine = (key: string): void =>
    setForm((prev) => ({ ...prev, lines: prev.lines.filter((line) => line.key !== key) }));

  // Each line's item and quantity; nothing of the request itself is required — a draft may hold
  // no line yet, and the submission asks for one.
  const required = useRequiredFields(
    form.lines.flatMap((line, index) => {
      const filled = lineRequired(line);
      const n = formatNumber(index + 1, locale);
      return [
        { key: `item-${line.key}`, label: t(`${P}.editor.lineItem`, { n }), ok: filled.item },
        { key: `qty-${line.key}`, label: t(`${P}.editor.lineQty`, { n }), ok: filled.qty },
      ];
    }),
  );

  // What the last save was refused for, less what has been answered since: a line taken off, or its
  // refused item or quantity changed. Once none is left, the alert goes too.
  const stands = refusalStands(sent, form);
  const refused = requestRefusalWords(failure);
  const words = refused.filter(({ place }) => stands(place));
  const answered = refused.length > 0 && words.length === 0;
  const lineWord = (key: string): string | undefined => {
    const index = sent.findIndex((line) => line.key === key);
    const word = index === -1 ? undefined : requestRefusalAt(words, { line: index });
    return word === undefined ? undefined : t(word);
  };
  // A stale save says the form was rebased only once it was; a re-read that failed says that. Every
  // line's words stand beside the line, so the alert never says one.
  const alert =
    failure === null || answered
      ? null
      : isStaleRefusal(failure)
        ? t(rereadFailed ? `${P}.editor.staleUnread` : `${P}.editor.stale`)
        : requestRefusalAlert(failure, locale, t, () => true);

  // Someone saved the request since it was opened: lay the reader's own changes over it as it now
  // is, so the next Save carries its version and never undoes the other save. They are read when the
  // re-read answers, so what was typed while it was out is one of them. "Someone" may be this reader,
  // by a save whose answer never came: what it stored is compared with what it sent. A re-read that
  // fails leaves the form as it stands, and the alert offers it again.
  const rebase = async (judged: AdministrationPurchaseRequestDetailDto): Promise<void> => {
    setRereading(true);
    const fresh = await reread(judged.id).catch(() => null);
    if (!stillHere()) return;
    setRereading(false);
    setRereadFailed(fresh === null);
    if (fresh === null) return;
    setBase(fresh);
    setForm((current) => rebaseAfterStale(judged, current, fresh, unanswered).form);
    setUnanswered([]);
  };

  /**
   * Why a save was refused: said on the page, or once the reader left it as any late refusal is. It names
   * then the item of a line, for no card is left to say it beside, and the record numbers no line.
   */
  const refuse = (error: unknown): false => {
    if (stillHere()) setFailure(error);
    else {
      sayLateRefusal(t, error, {
        act: t(base === null ? `${P}.editor.newTitle` : `${P}.editor.editTitle`),
        of: base?.number ?? null,
        words: requestRefusalAlert(error, locale, t, undefined, (index) => {
          const name = form.lines[index]?.itemName ?? null;
          return name === null ? undefined : isolatedLabel(localized(name, locale));
        }),
        unanswered: unanswered.length > 0,
      });
    }
    return false;
  };

  // No press adds a line past the most a request takes, but a stale save's merge can hold more, what
  // each side added. The contract refuses such a save whole, with no word to say why, so none is sent.
  const over = form.lines.length > MAX_LINES;
  const save = async (): Promise<void> => {
    if (over) {
      capRef.current?.focus();
      return;
    }
    await once(async () => {
      setFailure(null);
      setRereadFailed(false);
      setSent(form.lines);
      try {
        if (base === null) {
          const made = await create.mutateAsync(requestCreateBody(form));
          toast.success(t(`${P}.created`));
          if (stillHere()) navigate(`${REGISTER}/${made.id}`);
        } else {
          await update.mutateAsync({
            id: base.id,
            body: { ...requestChanges(form, base), version: base.version },
          });
          toast.success(t(`${P}.updated`));
          if (stillHere()) navigate(`${REGISTER}/${base.id}`);
        }
        return true;
      } catch (error) {
        if (stillHere()) {
          // The stale sentence is said once the re-read has answered, rebased or not.
          if (base !== null && isStaleRefusal(error)) await rebase(base);
          if (maybeStored(error)) setUnanswered((prev) => [...prev, form]);
        }
        return refuse(error);
      }
    });
  };

  const full = form.lines.length >= MAX_LINES;

  return (
    <PageContainer>
      <PageHeader
        title={t(base === null ? `${P}.editor.newTitle` : `${P}.editor.editTitle`)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.purchaseRequests'), to: REGISTER },
          // An edit ends in the record it edits, as the project's editor pages end theirs; its
          // Cancel goes back to the record.
          { label: title ?? t(`${P}.editor.newCrumb`) },
        ]}
      />

      <Form onSubmit={required.guard(save)}>
        <MissingFieldsBanner missing={required.missing} attempt={required.attempt} />
        {alert !== null && (
          <div
            ref={alertRef}
            role="alert"
            data-administration-refusal=""
            className="flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300"
          >
            <p className="min-w-0 sm:flex-1">{alert}</p>
            {/* The shared error panel's retry: the request read again, and the form rebased. Under
                the sentence on a phone, as the panel stacks its own; beside it from `sm`. */}
            {rereadFailed && base !== null && (
              <Button
                size="sm"
                variant="secondary"
                loading={rereading}
                onClick={() => void rebase(base)}
              >
                {t('common.retry')}
              </Button>
            )}
          </div>
        )}

        <Card>
          <CardHeader title={t(`${P}.sections.request`)} />
          <CardBody className="space-y-4">
            <Field label={t(`${P}.fields.neededBy`)} htmlFor="request-needed-by">
              <Input
                id="request-needed-by"
                type="date"
                dir="ltr"
                // A width cap, never `w-auto`: `cn` joins without merging, so the box's own `w-full`
                // would win and stretch a date across the card.
                className="sm:max-w-xs"
                value={form.neededBy}
                onChange={(e) => set('neededBy', e.target.value)}
              />
            </Field>
            <Field label={t(`${P}.fields.justification`)} htmlFor="request-justification">
              <Textarea
                id="request-justification"
                dir="auto"
                rows={2}
                maxLength={REQUEST_TEXT_MAX}
                value={form.justification}
                onChange={(e) => set('justification', e.target.value)}
              />
            </Field>
            <Field label={t(`${P}.fields.notes`)} htmlFor="request-notes">
              <Textarea
                id="request-notes"
                dir="auto"
                rows={2}
                maxLength={REQUEST_TEXT_MAX}
                value={form.notes}
                onChange={(e) => set('notes', e.target.value)}
              />
            </Field>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t(`${P}.sections.lines`)} />
          <CardBody className="space-y-3">
            {form.lines.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t(`${P}.editor.noLines`)}
              </p>
            ) : (
              <ol className="space-y-3">
                {form.lines.map((line, index) => {
                  const n = formatNumber(index + 1, locale);
                  const refusal = lineWord(line.key);
                  const qtyTyped = line.qty.trim() !== '';
                  return (
                    <li
                      key={line.key}
                      data-request-line={line.key}
                      className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                          {t(`${P}.editor.line`, { n })}
                        </span>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={t(`${P}.editor.removeLine`, { n })}
                          title={t(`${P}.editor.removeLine`, { n })}
                          onClick={() => removeLine(line.key)}
                        >
                          <TrashIcon className="h-4 w-4" />
                        </Button>
                      </div>
                      <div className="grid gap-3 lg:grid-cols-2">
                        <Field
                          label={t(`${P}.lines.item`)}
                          required
                          missing={required.isMissing(`item-${line.key}`)}
                          error={refusal}
                        >
                          <ItemPicker
                            searchLabel={t(`${P}.editor.lineItem`, { n })}
                            value={line.itemId}
                            valueLabel={
                              line.itemName === null
                                ? ''
                                : itemPickerLabel(
                                    { name: line.itemName, code: line.itemCode },
                                    locale,
                                  )
                            }
                            error={refusal !== undefined}
                            onChange={(itemId, _label, item) =>
                              setLine(line.key, {
                                itemId,
                                itemCode: item?.code ?? '',
                                itemName: item?.name ?? null,
                                unitName: item?.unitName ?? null,
                                stockTracked: item?.stockTracked ?? null,
                              })
                            }
                          />
                          {line.stockTracked === false && (
                            <Badge size="sm">{t('administration.items.picker.nonStock')}</Badge>
                          )}
                        </Field>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field
                            label={t(`${P}.lines.qty`)}
                            required
                            missing={required.isMissing(`qty-${line.key}`)}
                            {...(line.unitName === null
                              ? {}
                              : {
                                  hint: t(`${P}.editor.qtyHint`, {
                                    unit: localized(line.unitName, locale),
                                  }),
                                })}
                            error={
                              qtyTyped && !qtyOk(line.qty) ? t(`${P}.errors.wholeQty`) : undefined
                            }
                          >
                            <Input
                              rule="integer"
                              dir="ltr"
                              // Every card's box is labelled «Quantity»: its line's number tells
                              // them apart to a screen reader.
                              aria-label={t(`${P}.editor.lineQty`, { n })}
                              value={line.qty}
                              onChange={(e) => setLine(line.key, { qty: e.target.value })}
                            />
                          </Field>
                          <Field label={t(`${P}.lines.notes`)}>
                            <Input
                              dir="auto"
                              aria-label={t(`${P}.editor.lineNotes`, { n })}
                              maxLength={LINE_NOTES_MAX}
                              value={line.notes}
                              onChange={(e) => setLine(line.key, { notes: e.target.value })}
                            />
                          </Field>
                        </div>
                      </div>
                    </li>
                  );
                })}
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
                {t(`${P}.editor.addLine`)}
              </Button>
              {full && (
                <p ref={capRef} tabIndex={-1} className={over ? OVER : CAP}>
                  {t(`${P}.editor.linesFull`)}
                </p>
              )}
            </div>
          </CardBody>
        </Card>

        <FormActions>
          <Button variant="ghost" onClick={() => navigate(recordPath ?? REGISTER)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={create.isPending || update.isPending || rereading}>
            {t('common.save')}
          </Button>
        </FormActions>
      </Form>
    </PageContainer>
  );
};

/** The edit route: the request read, and the form only while its `edit` is enabled. */
const EditRoute = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const { data: request, isPending, error, refetch } = usePurchaseRequest(id);

  if (isPending) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  // The error panel only while no request is held: a background re-read that fails — a realtime
  // signal's, or the subtree's after a refusal — keeps the form and what was typed on it.
  if (request === undefined) {
    return (
      <PageContainer>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </PageContainer>
    );
  }
  // The form keeps the request it opened on (its own state): a re-read that lands takes the typing
  // over only through a stale save's rebase, and one that ends the draft's edit takes the form
  // away.
  const edit = actOf(request, 'edit');
  if (edit?.enabled === true) return <EditorForm opened={request} />;
  // Fails closed: no form for a request the server does not offer this reader to edit.
  return (
    <PageContainer>
      <EmptyState
        title={t(`${P}.editor.notEditable`)}
        {...(edit?.reason === null || edit?.reason === undefined
          ? {}
          : { description: t(`${P}.reasons.${edit.reason}`) })}
        action={
          <Link
            to={`${REGISTER}/${request.id}`}
            className="text-sm font-medium text-brand-700 underline dark:text-brand-300"
          >
            {request.number ?? t(unnumberedKey(request.status))}
          </Link>
        }
      />
    </PageContainer>
  );
};

export const PurchaseRequestEditorPage = (): JSX.Element => {
  const { id } = useParams<{ id: string }>();
  // A new request, or one request's edit mounted afresh for each `:id`.
  return id === undefined ? <EditorForm opened={null} /> : <EditRoute key={id} id={id} />;
};

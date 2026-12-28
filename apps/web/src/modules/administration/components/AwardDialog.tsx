// An RFQ's award (P3 plan §7.5, §9.4; P3.W2): one choice for each line — an offer, or no award — with the
// words a choice asks for, and what the choices come to against the policy. Written after the purchase
// request's decision, the module's other act that asks something of each line, on the same frame.
//
// IT STANDS ON THE COMPARISON, not on the record: its offers, its version and its read. The policy's bands
// move without raising the RFQ's version and no signal of theirs reaches who awards, so the comparison is
// read at each opening and nothing is chosen before that read answers. A line opens on its one lowest
// valid offer. Where two tie, or the lowest is on a quotation that does not count, a person settles it: a
// line sent out unanswered would go without an award for good, so it is a missing value here.
//
// A COMPARISON READ AGAIN KEEPS THE CHOICES AND THE WORDS, by line and by quotation (`rebaseChoices`): a
// line whose offers moved says so, and an offer that can no longer be awarded is let go and asked for
// again, or its line goes without an award where no other is valid. What is sent is always judged on the
// comparison drawn: until the choices stand on it, the confirm waits.
//
// A REFUSAL NAMES ITS CHOICES BY THE ORDER THEY WERE SENT IN, which the dialog keeps. Each is said beside
// the choice it is about while that is still the choice, and no more once it is answered. A reason the
// server asks for opens its own box, though the figures here did not ask for it: they are being read again,
// and once they are, or the choices are others, the figures say it alone. A refusal answered by what was
// read again, not by the reader, still leaves the alert that nothing was recorded.
//
// AN AWARD WHOSE ANSWER WAS LOST, or was the server's own error, may have been recorded. It reads the RFQ
// again, and once the record shows an award the dialog closes saying whose it is, never as an act that was
// refused.
import { memo, useCallback, useEffect, useState } from 'react';
import {
  ADMINISTRATION_QUOTATION_CURRENCY,
  fromMinorUnits,
  type AdministrationRfqComparisonDto,
  type AdministrationRfqComparisonLineDto,
  type AdministrationRfqDetailDto,
  type AwardAdministrationRfq,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { cn } from '../../../shared/lib/cn';
import { formatMoney, formatNumber, localized } from '../../../shared/lib/format';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Field, Textarea } from '../../../shared/ui/form';
import { useFieldMissing, useRequiredFields } from '../../../shared/ui/required-fields';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useAwardRfq, useRfqComparison } from '../api/rfqs-queries';
import { REASON_MAX } from '../lib/purchase-request-form';
import {
  awardRefusalAlert,
  awardRefusalWords,
  awardRefusalsAt,
  isStaleRefusal,
  maybeStored,
  type AwardRefusalPlace,
  type AwardRefusalWord,
} from '../lib/refusals';
import {
  OFFER_MARK_TONE,
  awardBody,
  awardedTotalOf,
  bandOf,
  chosenOffer,
  defaultPick,
  needsJustification,
  needsShortfall,
  offerMarks,
  openingChoices,
  rebaseChoices,
  singleValid,
  type AwardChoices,
  type LineMoved,
} from '../lib/rfq-view';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './PurchaseRequestAttachments';
import { adjustmentWords, bandWords } from './RfqComparison';
import { sayRfqOutcome } from './RfqActionDialogs';
import {
  alertOf,
  awaitsReread,
  rereadFailed,
  useClosedWhenActGone,
  useRefusedPress,
} from './act-dialogs';

const R = 'administration.rfqs';
const P = 'administration.rfqs.dialogs.award';
const C = 'administration.rfqs.comparison';

/** The module's words of a refusal beside what it is about. */
const REFUSED = 'text-xs text-red-600 dark:text-red-400';
const MUTED = 'text-xs text-slate-500 dark:text-slate-400';

/** What asks the reader to act, and what says that nothing can be sent. */
const HELD =
  'rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200';

/** A refused press: what refused it, the comparison it was judged on here, and the choices it sent. */
interface RefusedAward {
  error: unknown;
  comparison: Pick<AdministrationRfqComparisonDto, 'lines' | 'version'>;
  sent: AwardAdministrationRfq['selections'];
}

/**
 * The choice of one line: an offer it was made, or no award, each a card with its radio. Memoised, so every
 * part it is handed keeps its identity: an RFQ may hold 2,000 offers, and a reason is typed beside them.
 */
const LineChoice = memo(function LineChoice({
  line,
  quotations,
  pick,
  refusedOffer,
  onPick,
}: {
  line: AdministrationRfqComparisonLineDto;
  quotations: AdministrationRfqComparisonDto['quotations'];
  /** The quotation chosen, null for no award, undefined while the line is not answered. */
  pick: string | null | undefined;
  /** What the server said of the offer chosen, a sentence to a line; empty where it said nothing. */
  refusedOffer: string;
  onPick: (lineId: string, quotationId: string | null) => void;
}): JSX.Element {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The save was pressed with this line unanswered: its cards turn red, as a box does.
  const missing = useFieldMissing();
  const card = (chosen: boolean, usable: boolean): string =>
    cn(
      'flex items-start gap-2.5 rounded-lg border p-3',
      usable ? 'cursor-pointer' : 'cursor-default opacity-60',
      chosen
        ? 'border-brand-500 bg-brand-50 dark:border-brand-400 dark:bg-brand-900/30'
        : missing
          ? 'border-red-400'
          : 'border-slate-200 dark:border-slate-700',
    );
  const radio = (chosen: boolean, usable: boolean, quotationId: string | null): JSX.Element => (
    <input
      type="radio"
      name={`award-${line.lineId}`}
      value={quotationId ?? ''}
      className="mt-0.5 h-4 w-4 shrink-0 border-slate-300 text-brand-600 focus:ring-brand-500"
      checked={chosen}
      disabled={!usable}
      onChange={() => onPick(line.lineId, quotationId)}
    />
  );
  return (
    <div role="radiogroup" aria-label={localized(line.itemName, locale)} className="space-y-2">
      {line.offers.map((offer) => {
        const quotation = quotations.find((one) => one.quotationId === offer.quotationId);
        const usable = quotation?.valid === true;
        const chosen = pick === offer.quotationId;
        const adjustment = quotation === undefined ? null : adjustmentWords(quotation, locale, t);
        const notes = quotation?.notes ?? null;
        const money = (amount: number): string =>
          formatMoney(amount, quotation?.currency ?? ADMINISTRATION_QUOTATION_CURRENCY, locale);
        const figures: readonly (readonly [label: string, value: string])[] = [
          [t(`${C}.columns.offeredQty`), formatNumber(offer.offeredQty, locale)],
          [t(`${C}.columns.unitPrice`), money(offer.unitPrice)],
          [t(`${C}.columns.lineTotal`), money(offer.lineTotal)],
          ...(offer.leadTimeDays === null
            ? []
            : [[t(`${C}.columns.leadTime`), formatNumber(offer.leadTimeDays, locale)] as const]),
        ];
        return (
          <div key={offer.quotationId}>
            <label className={card(chosen, usable)} data-award-offer={offer.quotationId}>
              {radio(chosen, usable, offer.quotationId)}
              <span className="min-w-0 flex-1 space-y-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span dir="auto" className="font-medium text-slate-800 dark:text-slate-100">
                    {localized(offer.supplier.name, locale)}
                  </span>
                  <span
                    dir="ltr"
                    className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
                  >
                    {offer.supplier.code}
                  </span>
                  {/* Each reason an offer cannot be chosen is a chip, so none waits for a pointer. */}
                  {offerMarks(offer).map((mark) => (
                    <Badge key={mark} size="sm" tone={OFFER_MARK_TONE[mark]}>
                      {t(`${C}.marks.${mark}`)}
                    </Badge>
                  ))}
                </span>
                <span className={cn('flex flex-wrap gap-x-3 gap-y-0.5', MUTED)}>
                  {figures.map(([label, value]) => (
                    <span key={label}>
                      {label}: <span className="whitespace-nowrap tabular-nums">{value}</span>
                    </span>
                  ))}
                </span>
                {(adjustment !== null || notes !== null) && (
                  <span className={cn('block space-y-0.5', MUTED)}>
                    {adjustment !== null && (
                      <span className="block tabular-nums">{adjustment}</span>
                    )}
                    {notes !== null && (
                      <span className="block whitespace-pre-line break-words">
                        <span dir="auto">{notes}</span>
                      </span>
                    )}
                  </span>
                )}
              </span>
            </label>
            {chosen && refusedOffer !== '' && (
              <p className={cn('mt-1 whitespace-pre-line', REFUSED)}>{refusedOffer}</p>
            )}
          </div>
        );
      })}
      <label className={card(pick === null, true)} data-award-offer="">
        {radio(pick === null, true, null)}
        <span className="text-sm text-slate-800 dark:text-slate-100">{t(`${P}.leave`)}</span>
      </label>
    </div>
  );
});

export const AwardDialog = ({
  open,
  onClose,
  rfq,
}: {
  open: boolean;
  onClose: () => void;
  /** The record: the acts it still lists, and who awarded it. What is awarded is the comparison's. */
  rfq: Pick<
    AdministrationRfqDetailDto,
    'id' | 'number' | 'availableActions' | 'status' | 'awardedByUserId'
  >;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const readerId = useAppSelector((state) => state.auth.me?.id);
  const award = useAwardRfq();
  const {
    data: comparison,
    error: unread,
    isFetching: reading,
    refetch,
  } = useRfqComparison(rfq.id, open, { staleTime: 0 });
  const title = t(`${P}.title`);
  /** The words of a refused award, which name a line by its item in the comparison it was made on. */
  const wordsOf = (
    { error, comparison: judged, sent }: RefusedAward,
    shown: (place: AwardRefusalPlace) => boolean,
  ): string =>
    awardRefusalAlert(error, locale, t, {
      shown,
      itemName: (index) => {
        const line = judged.lines.find((one) => one.lineId === sent[index]?.lineId);
        return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
      },
    });
  /** The comparison the choices stand on, null before any; and whether this opening's read answered. */
  const [base, setBase] = useState<AdministrationRfqComparisonDto | null>(null);
  const [ready, setReady] = useState(false);
  const [choices, setChoices] = useState<AwardChoices>({});
  /** What a comparison read again did to a line the reader has not looked at since. */
  const [moved, setMoved] = useState<Readonly<Record<string, LineMoved>>>({});
  const [justifications, setJustifications] = useState<Readonly<Record<string, string>>>({});
  const [shortfall, setShortfall] = useState('');
  const [failure, setFailure] = useRefusedPress<RefusedAward>(
    open,
    { act: title, of: rfq.number },
    (press) => wordsOf(press, () => false),
    () => {
      setBase(base);
      setChoices(choices);
      setJustifications(justifications);
      setShortfall(shortfall);
    },
  );

  useEffect(() => {
    if (open) return;
    setReady(false);
    // A moved version sends the reader to the page and back here: their choices wait for them.
    if (!isStaleRefusal(failure?.error)) {
      setBase(null);
      setChoices({});
      setMoved({});
      setJustifications({});
      setShortfall('');
    }
  }, [open]);

  const { quotationBands: bands = null, validQuotations: valid = null } = comparison ?? {};
  /** Awarded or cancelled meanwhile: it asks no minimum, and there is nothing left to choose. */
  const ended = comparison !== undefined && (bands === null || valid === null);
  useEffect(() => {
    if (!open || reading || unread !== null || comparison === undefined || ended) return;
    if (base === null) setChoices(openingChoices(comparison));
    else if (base !== comparison) {
      const rebased = rebaseChoices(base, comparison, choices);
      setChoices(rebased.choices);
      setMoved((before) => ({ ...before, ...rebased.moved }));
    }
    setBase(comparison);
    setReady(true);
  }, [open, reading, unread, comparison]);

  const lines = ready && comparison !== undefined && !ended ? comparison.lines : [];
  const totalMinor = awardedTotalOf(lines, choices);
  const band = bands === null || totalMinor === null ? undefined : bandOf(bands, totalMinor);
  const refused = awardRefusalWords(failure?.error);
  /** The server asked for the reason, of the choices as they still are. */
  const shortfallRefused =
    refused.some(({ place }) => place?.shortfall === true) &&
    lines.every(
      ({ lineId }) =>
        (choices[lineId] ?? null) ===
        (failure?.sent.find((sent) => sent.lineId === lineId)?.quotationId ?? null),
    );
  // Its word stands over the figures it was judged on. Read again, they say it themselves.
  const askedShortfall =
    (band !== undefined && valid !== null && needsShortfall(valid, band)) ||
    (shortfallRefused && failure?.comparison === comparison);
  const itemOf = (line: AdministrationRfqComparisonLineDto): string =>
    localized(line.itemName, locale);
  const justified = lines.flatMap((line) => {
    const offer = chosenOffer(line, choices);
    return offer !== undefined && needsJustification(offer) ? [line] : [];
  });

  const required = useRequiredFields(
    [
      ...lines.map((line) => ({
        key: `line:${line.lineId}`,
        label: itemOf(line),
        ok: choices[line.lineId] !== undefined,
      })),
      ...justified.map((line) => ({
        key: `justification:${line.lineId}`,
        label: `${t(`${C}.justification`)} — ${itemOf(line)}`,
        ok: (justifications[line.lineId] ?? '').trim() !== '',
      })),
      ...(askedShortfall
        ? [
            {
              key: 'shortfall',
              label: t(`${C}.shortfallReason`),
              ok: shortfall.trim() !== '',
            },
          ]
        : []),
    ],
    open,
  );
  /** A press the server never confirmed, and the RFQ is awarded: it landed, or somebody else's did. */
  const mine = rfq.awardedByUserId === readerId;
  const landed =
    failure !== null && rfq.status === 'awarded' && (mine || maybeStored(failure.error));
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    rfq,
    'award',
    t(`${R}.refusals.moved`),
    onClose,
  );
  useEffect(() => {
    if (!open || !landed) return;
    toast.info(t(`${R}.outcomes.awarded`), t(`${P}.${mine ? 'landed' : 'overtaken'}`));
    onClose();
  }, [open, landed]);

  const waits =
    comparison !== undefined &&
    awaitsReread(failure?.error, failure?.comparison, comparison, reading);
  const unreadSince =
    comparison !== undefined && rereadFailed(unread !== null, failure?.comparison, comparison);

  /** Whether what a refusal says of that place is still so: the reader may have answered it since. */
  const stands = ({ line: index, part, shortfall: reason }: AwardRefusalPlace): boolean => {
    if (reason === true) return askedShortfall && shortfall.trim() === '';
    const chosen = index === undefined ? undefined : failure?.sent[index];
    if (chosen === undefined) return true;
    const now = choices[chosen.lineId] ?? null;
    if (part === undefined) return now !== null;
    if (now !== chosen.quotationId) return false;
    return part === 'offer' || (justifications[chosen.lineId] ?? '').trim() === '';
  };
  const standing = refused.filter(({ place }: AwardRefusalWord) => place === null || stands(place));
  /** What the server said of a line, by the place it has among the choices that were sent. */
  const saidOf = (lineId: string, part?: 'offer' | 'justification'): string[] => {
    const index = (failure?.sent ?? []).findIndex((sent) => sent.lineId === lineId);
    if (index === -1) return [];
    return awardRefusalsAt(standing, {
      line: index,
      ...(part === undefined ? {} : { part }),
    }).map((key) => t(key));
  };
  /** Whether that place is on the dialog: a justification's only while its box is open. */
  const drawn = ({ line: index, part, shortfall: reason }: AwardRefusalPlace): boolean => {
    if (reason === true) return true;
    const lineId = index === undefined ? undefined : failure?.sent[index]?.lineId;
    return (part === 'justification' ? justified : lines).some((line) => line.lineId === lineId);
  };
  // Every detail has been answered since: the sentence over them would say what is no longer so.
  const answered = refused.length > 0 && standing.length === 0;
  /** The comparison read again answered one, not the reader, who still has to be told of the press. */
  const unseen =
    (shortfallRefused && !askedShortfall) ||
    refused.some(({ place }) => {
      const lineId = place?.line === undefined ? undefined : failure?.sent[place.line]?.lineId;
      return lineId !== undefined && moved[lineId] === 'lost';
    });
  const alert =
    failure === null || waits || (answered && !unseen)
      ? null
      : answered
        ? t(`${P}.notRecorded`)
        : alertOf(failure.error, t(unreadSince ? `${P}.staleUnread` : `${P}.stale`), () =>
            wordsOf(failure, (place) => !stands(place) || drawn(place)),
          );

  const pickOn = useCallback((lineId: string, quotationId: string | null): void => {
    setChoices((before) => ({ ...before, [lineId]: quotationId }));
    setMoved(({ [lineId]: _seen, ...rest }) => rest);
  }, []);

  const save = async (): Promise<void> => {
    if (comparison === undefined) return;
    const body = awardBody(comparison, choices, {
      justifications,
      shortfallReason: askedShortfall ? shortfall : null,
    });
    setFailure(null);
    setMoved({});
    try {
      const answeredWith = await award.mutateAsync({ id: rfq.id, body });
      sayRfqOutcome(t, t(`${R}.outcomes.awarded`), answeredWith);
      onClose();
    } catch (error) {
      setFailure({ error, comparison, sent: body.selections });
    }
  };

  /** What each line says over its choice: what moved under it, and what it is waiting for. */
  const noticesOf = (
    line: AdministrationRfqComparisonLineDto,
  ): readonly (readonly [key: string, asks: boolean])[] => {
    const { kind } = defaultPick(line, comparison?.quotations ?? []);
    const since = moved[line.lineId];
    // Its requests have nothing left to buy (P4 plan §7.8): it is said, and may be awarded still.
    const bought = line.sourceableQty === 0 ? [[`${P}.nothingToBuy`, true] as const] : [];
    if (since === 'lost') {
      return [...bought, [kind === 'noValid' ? `${P}.pickLostAlone` : `${P}.pickLost`, true]];
    }
    return [
      ...bought,
      ...(since === 'changed' ? [[`${P}.lineChanged`, true] as const] : []),
      ...(kind === 'noValid' ? [[`${P}.noValid`, false] as const] : []),
      ...(choices[line.lineId] !== undefined
        ? []
        : kind === 'tie'
          ? [[`${P}.tie`, true] as const]
          : kind === 'lowestUnusable'
            ? [[`${P}.lowestUnusable`, true] as const]
            : []),
    ];
  };

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      size="lg"
      title={title}
      required={required}
      onSave={save}
      busy={award.isPending || waits || (ready && !ended && base !== comparison)}
      error={alert}
      {...(unreadSince && isStaleRefusal(failure?.error)
        ? {
            errorContent: (
              <span className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-x-3">
                <span className="min-w-0 sm:flex-1">{alert}</span>
                <Button size="sm" variant="secondary" onClick={() => void refetch()}>
                  {t('common.retry')}
                </Button>
              </span>
            ),
          }
        : {})}
      saveLabel={t(`${P}.confirm`)}
      saveDisabled={totalMinor === null}
    >
      {ended ? (
        <p role="status" className={HELD}>
          {t(`${R}.refusals.moved`)}
        </p>
      ) : !ready || comparison === undefined || bands === null || valid === null ? (
        unread !== null && !reading ? (
          <ErrorState error={unread} onRetry={() => void refetch()} />
        ) : (
          <LoadingState />
        )
      ) : (
        <>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.body`)}</p>
          <ol className="space-y-3">
            {lines.map((line) => {
              const item = itemOf(line);
              return (
                <li
                  key={line.lineId}
                  data-award-line={line.lineId}
                  className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                >
                  <div className="space-y-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-800 dark:text-slate-100">
                      <span className="font-medium">{item}</span>
                      <span
                        dir="ltr"
                        className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
                      >
                        {line.itemCode}
                      </span>
                      {/* One valid offer alone: it is said, and it asks nothing (P3Q-7). */}
                      {singleValid(line, comparison.quotations) && (
                        <Badge size="sm" tone="warning">
                          {t(`${P}.oneValid`)}
                        </Badge>
                      )}
                    </p>
                    <p className={cn('flex flex-wrap gap-x-3 gap-y-0.5', MUTED)}>
                      <span className="tabular-nums">
                        {t(`${P}.asked`, {
                          qty: formatNumber(line.qty, locale),
                          unit: line.unitName === null ? '' : localized(line.unitName, locale),
                        }).trim()}
                      </span>
                      {line.notes !== null && <span dir="auto">{line.notes}</span>}
                    </p>
                    {saidOf(line.lineId).map((words) => (
                      <p key={words} className={REFUSED}>
                        {words}
                      </p>
                    ))}
                    {noticesOf(line).map(([key, asks]) => (
                      <p
                        key={key}
                        className={asks ? 'text-xs text-amber-600 dark:text-amber-400' : MUTED}
                      >
                        {t(key)}
                      </p>
                    ))}
                  </div>
                  {/* A line nobody offered for has nothing to choose, and says so above. */}
                  {line.offers.length > 0 && (
                    <Field missing={required.isMissing(`line:${line.lineId}`)}>
                      <LineChoice
                        line={line}
                        quotations={comparison.quotations}
                        pick={choices[line.lineId]}
                        refusedOffer={saidOf(line.lineId, 'offer').join('\n')}
                        onPick={pickOn}
                      />
                    </Field>
                  )}
                  {justified.includes(line) && (
                    <Field
                      label={t(`${C}.justification`)}
                      required
                      missing={required.isMissing(`justification:${line.lineId}`)}
                      error={saidOf(line.lineId, 'justification')[0]}
                    >
                      <Textarea
                        dir="auto"
                        rows={3}
                        maxLength={REASON_MAX}
                        // Every line's box shares the label: the item names which one.
                        aria-label={`${t(`${C}.justification`)} — ${item}`}
                        value={justifications[line.lineId] ?? ''}
                        onChange={(e) =>
                          setJustifications((before) => ({
                            ...before,
                            [line.lineId]: e.target.value,
                          }))
                        }
                      />
                    </Field>
                  )}
                </li>
              );
            })}
          </ol>

          <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <dl
              aria-live="polite"
              className="grid gap-x-6 gap-y-3 sm:grid-cols-2"
              data-award-sum=""
            >
              {[
                [
                  t(`${C}.awardedTotal`),
                  totalMinor === null
                    ? '—'
                    : formatMoney(
                        fromMinorUnits(totalMinor),
                        ADMINISTRATION_QUOTATION_CURRENCY,
                        locale,
                      ),
                ],
                ...(band === undefined
                  ? []
                  : [
                      [t(`${P}.band`), bandWords(band, bands, locale, t)],
                      [t(`${C}.required`), formatNumber(band.minimumQuotations, locale)],
                    ]),
                [t(`${C}.valid`), formatNumber(valid, locale)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className={MUTED}>{label}</dt>
                  <dd className="mt-0.5 text-sm tabular-nums text-slate-800 dark:text-slate-100">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            <p className={MUTED}>{t(`${C}.valueNote`)}</p>
            {totalMinor === null && (
              <p role="status" className={HELD}>
                {t(`${P}.nothing`)}
              </p>
            )}
            {askedShortfall && (
              <Field
                label={t(`${C}.shortfallReason`)}
                required
                missing={required.isMissing('shortfall')}
                error={awardRefusalsAt(standing, { shortfall: true }).map((key) => t(key))[0]}
              >
                <Textarea
                  dir="auto"
                  rows={3}
                  maxLength={REASON_MAX}
                  value={shortfall}
                  onChange={(e) => setShortfall(e.target.value)}
                />
              </Field>
            )}
          </div>
        </>
      )}
    </AdministrationDialogFrame>
  );
};

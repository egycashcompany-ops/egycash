// The value bands «شرائح القيمة» (P3 plan §4.1, §9.4): how many valid quotations an award needs, by
// its total. One row per band, the last open, saved whole with the version they were read at. The
// rules are `lib/procurement-policy-form.ts`; this draws them and says what a press met.
//
// WHO APPROVES A BAND'S ORDERS is told under its boxes and set elsewhere, on the platform's page of
// approval chains (P4 plan §6.4): each chain switched on for it by its desks, or that there is none,
// so its orders would be refused, and the name to look for on that page.
//
// SAVE SLEEPS while nothing would change, and never for a missing or a wrong value: the press names
// each in the banner and sends nothing. A limit not above the band before it is marked from the
// first press on, since 5,000 passes through 5 and 50 as it is typed; what typing on cannot cure is
// marked at once.
//
// TWO PEOPLE. The page stays open, so the bands follow a newer policy while nothing is typed, and
// nothing moves under typing: one read meanwhile waits for the box to be left. A save refused for a
// moved version waits for the policy to be read again and says nothing until it is answered; the
// reader's bands then stay whole over the newer policy, the alert says that the next Save replaces
// what is stored, and offers to show that instead. The boxes stay open while a save or its re-read is
// out, and what is typed meanwhile is kept.
//
// ANY OTHER FAILURE MAY HAVE STORED THEM, its answer lost. It is said at once, and the policy is read
// again behind it: what the last press sent, found stored, is said to be saved. An earlier save found
// stored under it is not, nor is it blamed on someone else: what the last press met stays on screen.
// Until a read tells, this one or any the page makes later, the alert stays and the value from before
// typed back is still something to save.
import { useEffect, useRef, useState } from 'react';
import {
  ADMINISTRATION_POLICY_MAX_QUOTATIONS,
  MONEY_MAX_AMOUNT,
  type AdministrationProcurementPolicyDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Field, Form, FormActions, Input } from '../../../shared/ui/form';
import { PlusIcon, TrashIcon } from '../../../shared/ui/icons';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { MoneyInput } from '../../../shared/ui/MoneyInput';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { formatMoney, formatNumber } from '../../../shared/lib/format';
import {
  useRereadProcurementPolicy,
  useUpdateProcurementPolicy,
} from '../api/procurement-policy-queries';
import {
  bandsBody,
  bandsChanged,
  bandsFull,
  editBands,
  failedBands,
  followBands,
  holdBands,
  isOwnSave,
  leftBands,
  limitBefore,
  limitProblem,
  minimumProblem,
  numberedRows,
  pressedBands,
  readBands,
  renumbered,
  savedBands,
  settledBands,
  showStoredBands,
  typingBands,
  withBand,
  withBandText,
  withoutBand,
  type BandRow,
  type HeldBands,
} from '../lib/procurement-policy-form';
import { isStaleRefusal } from '../lib/refusals';

const P = 'administration.procurementPolicy';

/** A press of Save: the bands it sends, and the rows with the approval numbers the page showed then. */
interface Press {
  pressed: HeldBands;
  shown: readonly BandRow[];
}

export const QuotationBandsCard = ({
  policy,
  readAt,
}: {
  policy: AdministrationProcurementPolicyDto;
  /** When it was read: the same policy read again after a save that failed says none was stored. */
  readAt: number;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [state, setHeld] = useState<HeldBands>(() => holdBands(policy, readAt));
  /** What a refused Save met, with the version it sent and how often one had been found by then. */
  const [failure, setFailure] = useState<{
    error: unknown;
    version: number;
    found: number;
  } | null>(null);
  const [rereading, setRereading] = useState(false);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const update = useUpdateProcurementPolicy();
  const reread = useRereadProcurementPolicy();
  const busy = update.isPending || rereading;

  /** A stale save whose policy is not read again yet: the bands are still judged against the old. */
  const unread = ({ base }: HeldBands): boolean =>
    failure !== null && isStaleRefusal(failure.error) && base.version <= failure.version;

  // What was just read under the bands is taken while rendering, React's own pattern for it, and
  // stored, so what is typed next is judged against it. It waits for a save or a re-read that is
  // still out: what was typed back meanwhile must not look like nothing typed.
  const held = followBands(state, policy, readAt, { busy, refused: unread(state) });
  if (held !== state) setHeld(held);

  const { rows } = held;
  const changed = bandsChanged(held);
  const stale = failure !== null && isStaleRefusal(failure.error);
  /** What a stale refusal met, once read, was an earlier save of the reader's own: nobody else's. */
  const overOwn = held.own && !unread(held);
  // A failure is said no more once its save is found stored, or once nothing of it is left to save:
  // Save then sleeps, so no press would take it away. Another holder's bands have words for that.
  if (failure !== null && (held.found > failure.found || (!changed && (!stale || overOwn)))) {
    setFailure(null);
  }
  const full = bandsFull(rows);
  /** The later of what was read and what a save answered: a chain set elsewhere moves no version. */
  const latest = policy.version >= held.base.version ? policy : held.base;
  const numbered = numberedRows({ base: latest, rows });
  const numberOf = (index: number): string => formatNumber(index + 1, locale);

  // Save is at the card's foot, below up to ten bands: each new refusal is brought into view.
  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

  useEffect(() => {
    if (held.found > 0) toast.success(t(`${P}.bands.saved`));
  }, [held.found]);

  const required = useRequiredFields(
    rows.flatMap((row, index) => {
      const n = numberOf(index);
      return [
        // The open band has no limit, which is never a problem.
        {
          key: `upTo-${row.key}`,
          label: t(`${P}.bands.bandUpTo`, { n }),
          ok: limitProblem(rows, index) === null,
        },
        {
          key: `minimum-${row.key}`,
          label: t(`${P}.bands.bandMinimum`, { n }),
          ok: minimumProblem(row) === null,
        },
      ];
    }),
    held.round,
  );

  const limitWords = (index: number): string | undefined => {
    const problem = limitProblem(rows, index);
    if (problem === 'tooLarge') {
      return t(`${P}.errors.limitTooLarge`, {
        amount: formatMoney(MONEY_MAX_AMOUNT, 'EGP', locale),
      });
    }
    return problem === 'notAbove' && required.attempt > 0
      ? t(`${P}.errors.limitNotAbove`, {
          amount: formatMoney(limitBefore(rows, index), 'EGP', locale),
        })
      : undefined;
  };
  const minimumWords = (row: BandRow): string | undefined =>
    minimumProblem(row) === 'notWhole'
      ? t(`${P}.errors.wholeMinimum`, { min: 1, max: ADMINISTRATION_POLICY_MAX_QUOTATIONS })
      : undefined;

  const alert =
    failure === null
      ? null
      : !stale
        ? errorMessage(failure.error, locale)
        : unread(held)
          ? t(`${P}.bands.staleUnread`)
          : overOwn
            ? t(`${P}.bands.staleOwn`)
            : changed
              ? t(`${P}.bands.stale`)
              : t(`${P}.bands.staleShown`);

  // A stale refusal is said no more once an edit leaves nothing to save, or starts from nothing to
  // save. One whose policy is still unread stays, with its retry.
  const edit = (change: (current: HeldBands) => HeldBands): void => {
    setHeld((current) => editBands(current, change));
    if (!unread(held) && (!changed || !bandsChanged(change(held)))) setFailure(null);
  };

  /**
   * Reads the policy again after a stale refusal. The version may have moved by an earlier save of the
   * reader's own, whose answer was lost: what was pressed then goes over it, with nobody to tell them
   * of, unless it is what that save had stored. It does not where that would put a band on another
   * approval path than the one shown at the press: the rows are drawn again, and wait for a new one.
   * Answers whether there is nothing to say of the refusal.
   */
  const rebase = async (press: Press | null): Promise<boolean> => {
    setRereading(true);
    const fresh = await reread().catch(() => null);
    if (fresh !== null) setHeld((current) => readBands(current, fresh, true));
    let over: HeldBands | null = null;
    if (fresh !== null && press !== null && isOwnSave(press.pressed, fresh)) {
      over = readBands(press.pressed, fresh, true);
      if (renumbered(press.shown, over)) over = null;
      else if (bandsChanged(over)) await send({ pressed: over, shown: press.shown });
    }
    setRereading(false);
    return over !== null;
  };

  const send = async (press: Press): Promise<void> => {
    const { pressed } = press;
    try {
      const answer = await update.mutateAsync(bandsBody(pressed));
      setHeld((current) => savedBands(current, answer));
      toast.success(t(`${P}.bands.saved`));
    } catch (error) {
      const refused = { error, version: pressed.base.version, found: pressed.found };
      if (isStaleRefusal(error)) {
        // The stale sentence is said once the re-read has answered, whichever way it did.
        if (!(await rebase(press))) setFailure(refused);
        return;
      }
      setFailure(refused);
      setHeld(failedBands);
      const fresh = await reread().catch(() => null);
      // Save was pressed again meanwhile: this read may be from before that press, whose own will tell.
      if (fresh !== null) {
        setHeld((current) =>
          current.pressed === pressed.pressed ? settledBands(current, fresh) : current,
        );
      }
    }
  };

  const save = (): Promise<void> => {
    const pressed = pressedBands(held);
    setHeld(pressed);
    setFailure(null);
    return send({ pressed, shown: numbered });
  };

  /**
   * Who approves each row's orders: a line per chain, led by whom it serves unless it is the only one
   * and serves everybody; and one more where a department or a branch may have none.
   */
  const approvals = numbered.map((row): string[] => {
    const stored = latest.quotationBands.find((band) => band.approvalBand === row.approvalBand);
    if (stored === undefined) return [t(`${P}.bands.chainAfterSave`)];
    if (stored.chains.length === 0) {
      return [t(`${P}.bands.noChain`, { n: formatNumber(stored.approvalBand, locale) })];
    }
    const lines = stored.chains.map(({ department, branch, rungs }) => {
      const desks = rungs
        .map(({ level, label }) => {
          const caption = label?.[locale] ?? '';
          if (caption !== '') return caption;
          // The other levels name a desk; the company's says a reach, which reads here as whom it serves.
          return t(
            level === 'organization' ? `${P}.bands.companyDesk` : `approvals.level.${level}`,
          );
        })
        .join(t(`${P}.bands.then`));
      const served = [department?.[locale], branch?.[locale]].filter((part) => part !== undefined);
      if (served.length === 0 && stored.chains.length === 1) return desks;
      const place = served.length === 0 ? t('approvals.place.default') : served.join(' · ');
      return `${place}: ${desks}`;
    });
    const everywhere = stored.chains.some((one) => one.department === null && one.branch === null);
    return everywhere ? lines : [...lines, t(`${P}.bands.noChainElsewhere`)];
  });

  /** `onChange` says nothing of a 2 typed over a selected 2, which is the first key of a 20. */
  const typedKey = (): void => setHeld(typingBands);

  const bandRow = (row: BandRow, index: number): JSX.Element => {
    const n = numberOf(index);
    const limitError = limitWords(index);
    const minimumError = minimumWords(row);
    const approvalBand = numbered[index]?.approvalBand ?? null;
    return (
      <li
        key={row.key}
        data-quotation-band={row.key}
        className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t(`${P}.bands.band`, { n })}
          </span>
          {row.upTo !== null && (
            <Button
              size="icon"
              variant="ghost"
              aria-label={t(`${P}.bands.remove`, { n })}
              title={t(`${P}.bands.remove`, { n })}
              // The row goes with the box that was typed in, so nothing else says it was left.
              onClick={() => edit((current) => leftBands(withoutBand(current, row.key)))}
            >
              <TrashIcon className="h-4 w-4" />
            </Button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {row.upTo === null ? (
            // The open band has no limit to type: its words stand where the box would, under the
            // same label.
            <div className="space-y-1.5">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                {t(`${P}.bands.upTo`)}
              </p>
              <p className="py-2 text-sm text-slate-800 dark:text-slate-100">
                {t(rows.length === 1 ? `${P}.bands.anyAmount` : `${P}.bands.anyHigher`)}
              </p>
            </div>
          ) : (
            <Field
              label={t(`${P}.bands.upTo`)}
              required
              hint={t(`${P}.bands.upToHint`)}
              missing={required.isMissing(`upTo-${row.key}`)}
              error={limitError}
            >
              <MoneyInput
                aria-label={t(`${P}.bands.bandUpTo`, { n })}
                value={row.upTo}
                error={limitError !== undefined}
                onChange={(upTo) => edit((current) => withBandText(current, row.key, { upTo }))}
                onInput={typedKey}
                onBlur={() => setHeld(leftBands)}
              />
            </Field>
          )}
          <Field
            label={t(`${P}.bands.minimum`)}
            required
            missing={required.isMissing(`minimum-${row.key}`)}
            error={minimumError}
          >
            <Input
              rule="integer"
              dir="ltr"
              aria-label={t(`${P}.bands.bandMinimum`, { n })}
              value={row.minimum}
              error={minimumError !== undefined}
              onChange={(e) => {
                const minimum = e.target.value;
                edit((current) => withBandText(current, row.key, { minimum }));
              }}
              onInput={typedKey}
              onBlur={() => setHeld(leftBands)}
            />
          </Field>
        </div>
        <div className="space-y-1.5" data-band-approval="">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            {approvalBand === null
              ? t(`${P}.bands.approval`)
              : t(`${P}.bands.approvalBand`, { n: formatNumber(approvalBand, locale) })}
          </p>
          {approvals[index]?.map((words) => (
            <p key={words} className="text-sm text-slate-800 dark:text-slate-100">
              {words}
            </p>
          ))}
        </div>
      </li>
    );
  };

  return (
    <Card>
      <CardHeader title={t(`${P}.bands.title`)} description={t(`${P}.bands.hint`)} />
      <CardBody>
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
              {unread(held) ? (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={rereading}
                  onClick={() => void rebase(null)}
                >
                  {t('common.retry')}
                </Button>
              ) : (
                stale &&
                changed && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setHeld(showStoredBands);
                      setFailure(null);
                    }}
                  >
                    {t(`${P}.bands.showSaved`)}
                  </Button>
                )
              )}
            </div>
          )}

          <ol className="space-y-3">{rows.map(bandRow)}</ol>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<PlusIcon className="h-4 w-4" />}
              disabled={full}
              onClick={() => edit(withBand)}
            >
              {t(`${P}.bands.add`)}
            </Button>
            {full && (
              <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${P}.bands.full`)}</p>
            )}
          </div>
          {rows.length > 1 && (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t(`${P}.bands.splitNotChecked`)}
            </p>
          )}

          <FormActions>
            <Button type="submit" loading={busy} disabled={!changed}>
              {t('common.save')}
            </Button>
          </FormActions>
        </Form>
      </CardBody>
    </Card>
  );
};

// The value bands «شرائح القيمة» (P3 plan §4.1, §9.4): how many valid quotations an award needs, by
// its total. One row per band, the last open, saved whole with the version they were read at. The
// rules are `lib/procurement-policy-form.ts`; this draws them and says what a press met.
//
// SAVE SLEEPS while nothing would change, and never for a missing or a wrong value: the press names
// each in the banner and sends nothing. A limit not above the band before it is marked from the
// first press on, since 5,000 passes through 5 and 50 as it is typed; what typing on cannot cure is
// marked at once.
//
// TWO PEOPLE. The page stays open, so the bands follow a newer policy while nothing is typed, and
// nothing moves under typing. A save refused for a moved version waits for the policy to be read
// again and says nothing until it is answered; the reader's bands then stay whole over the newer
// policy, the alert says that the next Save replaces what is stored, and offers to show that
// instead. The boxes stay open while a save or its re-read is out, and what is typed meanwhile is
// kept.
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
  holdBands,
  limitBefore,
  limitProblem,
  minimumProblem,
  readBands,
  savedBands,
  showStoredBands,
  withBand,
  withBandText,
  withoutBand,
  type BandRow,
  type HeldBands,
} from '../lib/procurement-policy-form';
import { isStaleRefusal } from '../lib/refusals';

const P = 'administration.procurementPolicy';

export const QuotationBandsCard = ({
  policy,
}: {
  policy: AdministrationProcurementPolicyDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [state, setHeld] = useState<HeldBands>(() => holdBands(policy));
  /** What a refused Save met, with the version it sent. */
  const [failure, setFailure] = useState<{ error: unknown; version: number } | null>(null);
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
  const held = busy ? state : readBands(state, policy, unread(state));
  if (held !== state) setHeld(held);

  const { rows } = held;
  const changed = bandsChanged(held);
  const full = bandsFull(rows);
  const numberOf = (index: number): string => formatNumber(index + 1, locale);

  // Save is at the card's foot, below up to ten bands: each new refusal is brought into view.
  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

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

  const stale = failure !== null && isStaleRefusal(failure.error);
  const alert =
    failure === null
      ? null
      : !stale
        ? errorMessage(failure.error, locale)
        : unread(held)
          ? t(`${P}.bands.staleUnread`)
          : changed
            ? t(`${P}.bands.stale`)
            : t(`${P}.bands.staleShown`);

  // A refusal is answered once an edit leaves nothing to save, or starts from nothing to save, and is
  // said no more: Save then sleeps, so no press would take it away. One whose policy is still unread
  // stays, with its retry.
  const edit = (change: (current: HeldBands) => HeldBands): void => {
    setHeld(change);
    if (!unread(held) && (!changed || !bandsChanged(change(held)))) setFailure(null);
  };

  const rebase = async (): Promise<void> => {
    setRereading(true);
    const fresh = await reread().catch(() => null);
    setRereading(false);
    if (fresh !== null) setHeld((current) => readBands(current, fresh, true));
  };

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answer = await update.mutateAsync(bandsBody(held));
      setHeld((current) => savedBands(current, answer));
      toast.success(t(`${P}.bands.saved`));
    } catch (error) {
      // The stale sentence is said once the re-read has answered, whichever way it did.
      if (isStaleRefusal(error)) await rebase();
      setFailure({ error, version: held.base.version });
    }
  };

  const bandRow = (row: BandRow, index: number): JSX.Element => {
    const n = numberOf(index);
    const limitError = limitWords(index);
    const minimumError = minimumWords(row);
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
              onClick={() => edit((current) => withoutBand(current, row.key))}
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
            />
          </Field>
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
                  onClick={() => void rebase()}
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

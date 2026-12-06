// «الاستخدام دون اتصال» — offline use on the Security page (offline-mode design §3.3, §3.5, §3.8,
// ADR-043 decisions 7 and 8). Drawn only while a session is live and `me.offlineEnabled` is true
// (the server's switch, which ships off, and an eligible account); otherwise it is nothing at all:
// no header read and no request.
//
// THIS PHONE:
//   · it holds this account's copy: whether the browser keeps it (`persist()`'s answer,
//     `security.persisted` or `security.notPersisted`), and [`turnOff`]: the queue sent first, this
//     phone's grant revoked (the session in use stays), then the copy wiped (`enrol.ts`). When the
//     copy still holds forms in its send queue, it asks first (`TurnOffUnsentDialog`: `turnOffUnsent`
//     and `wipe.unsentWarning` with their count, read from the header within the sign-out's own
//     wait; the owner's decision of 2026-12-06, «أيوه، نفس التحذير»), answered by a button, never by
//     a stray click; a cancel changes nothing, and a header that cannot be read in time turns
//     nothing off. With none waiting, nothing is asked. Either method's copy, the same;
//   · EVICTED: the list holds a grant marked `current` (the one the session in use last issued or
//     renewed) and this phone holds no header. A browser evicts an origin's storage whole, so the
//     server's list is how it is noticed (`evicted`); turning it on again, by either method, first
//     revokes that grant;
//   · otherwise, what the welcome card offers (`enrol.ts` `enrolOffer`, `use-offline-phone.ts`
//     `shownOffer`): [`method.passkey`] to turn it on, [`method.pin`] and the PIN's form
//     (`PinSetupForm.tsx`, S3b) where the fingerprint path is unavailable or a passkey gave no PRF
//     result, `offer.addPasskeyFirst` (the passkey card above adds one), or `offer.installFirst`.
// THE PHONES (`security.devices`, `GET /auth/offline/grants`), on any device, so a lost phone can be
// removed from a computer: each with its label, `security.enabledAt`, `security.lastContact` and
// `security.until`; this phone's marked, and every other one with [`security.revoke`]
// (`DELETE /auth/offline/grants/:id`, which also closes that phone's session, so the Sessions card
// beside it is read again). The session list alone is not enough: a phone whose session closed for
// inactivity has dropped out of it. A label the phone could not name (`enrol.ts`
// `UNNAMED_DEVICE_LABEL`) is shown in the person's language.
// TURNED OFF here, this phone's grant leaves the list at once (`withoutThisPhone`), before the list
// is read again, so the section never reads the copy it just wiped as `evicted`.
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type Locale, type MeDto, type OfflineGrantDto } from '@ecms/contracts';
import { useAppSelector } from '../../store';
import { Badge } from '../../shared/ui/Badge';
import { Button } from '../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../shared/ui/Card';
import { Dialog } from '../../shared/ui/Dialog';
import { FingerprintIcon } from '../../shared/ui/icons';
import { ApiError, unansweredAs } from '../../shared/lib/api-client';
import { errorMessage } from '../../shared/lib/errors';
import { formatDateTime } from '../../shared/lib/format';
import { requestPersist } from '../../shared/lib/idb';
import { useT } from '../localization/useT';
import { readHeader, type CopyHeader } from './copy-store';
import {
  UNNAMED_DEVICE_LABEL,
  turnOffThisPhone,
  type EnrolOffer,
  type TurnOffOutcome,
} from './enrol';
import { listOfflineGrants, revokeOfflineGrant } from './grant-api';
import { NO_PIN, PinOfferView, type PinOffer } from './PinSetupForm';
import {
  OFFLINE_GRANTS_QUERY_KEY,
  copyUntil,
  useOfflinePhone,
  type Translate,
} from './use-offline-phone';
import { WIPE_STEP_WAIT_MS, within } from './wipe';

/** This phone, as the section sees it. */
export type SectionPhone =
  /** The copy is still being read. */
  | 'unknown'
  /** This phone holds this account's copy. */
  | 'here'
  /** The list's current grant has no copy here: the phone removed it (§3.5). */
  | 'evicted'
  /** No copy here, and none listed as this phone's. */
  | 'none';

/** What the section is busy with: turning on, turning off, or removing one grant. */
export type SectionBusy = 'enable' | 'turnOff' | { removing: string } | null;

/** The list once this phone's copy is turned off: its grant, the one marked `current`, is gone. */
export const withoutThisPhone = (
  grants: readonly OfflineGrantDto[] | undefined,
): OfflineGrantDto[] | undefined => grants?.filter((grant) => !grant.current);

/** The Sessions card's list (`SecurityPage.tsx`), which removing another phone's copy changes. */
const SESSIONS_QUERY_KEY = ['platform', 'auth', 'sessions'] as const;

/**
 * The header for turning off: read within the sign-out's own wait (`wipe.ts` `WIPE_STEP_WAIT_MS`,
 * as `copyOfAccount` reads it), and a refusal when it has not answered by then, so a turn-off never
 * goes on without the count it may have to ask about: nothing is turned off.
 */
export const headerWithin = async (
  read: () => Promise<CopyHeader | null> = readHeader,
  ms: number = WIPE_STEP_WAIT_MS,
): Promise<CopyHeader | null> => {
  const header = await within<CopyHeader | null | 'unread'>(read, ms, 'unread');
  if (header === 'unread') throw new Error('The saved copy could not be read in time.');
  return header;
};

/** The question turning off asks while forms wait, and the one way it is answered. */
export interface TurnOffQuestion {
  /** The forms waiting in the copy (the header's `queueCount`). */
  unsent: number;
  answer: (turnOff: boolean) => void;
}

/**
 * The turn-off's `confirmUnsent` (`enrol.ts` `TurnOffEnv`): put the question on screen (`show`)
 * and wait for its answer, `true` to turn off and `false` for a cancel. Answered once: a later
 * answer changes nothing.
 */
export const askToTurnOff =
  (show: (question: TurnOffQuestion | null) => void) =>
  (unsent: number): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      let open = true;
      show({
        unsent,
        answer: (turnOff) => {
          if (!open) return;
          open = false;
          show(null);
          resolve(turnOff);
        },
      });
    });

/**
 * Why turning off did not: the server's refusal, or a request that met no answer, in the app's own
 * words; anything else (the phone's storage, a header not read in time) is the device's.
 */
export const turnOffNotice = (
  outcome: TurnOffOutcome,
  t: Translate,
  locale: Locale,
): string | null => {
  if (outcome.kind !== 'failed') return null;
  const { error } = outcome;
  return error instanceof ApiError || error instanceof TypeError || unansweredAs(error) !== null
    ? errorMessage(error, locale)
    : t('platform.auth.passkey.deviceFailed');
};

/**
 * The question turning off asks while this phone's copy holds forms in its send queue (the owner's
 * decision of 2026-12-06): the copy goes (`turnOffUnsent`), and those forms with it
 * (`wipe.unsentWarning`, with their count). Answered by a button, never by a stray click.
 */
export const TurnOffUnsentDialog = ({
  unsent,
  onConfirm,
  onCancel,
}: {
  unsent: number;
  onConfirm: () => void;
  onCancel: () => void;
}): JSX.Element => {
  const t = useT();
  return (
    <Dialog
      open
      dismissOnOutsideClick={false}
      onClose={onCancel}
      size="sm"
      title={t('platform.offline.turnOff')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" onClick={onConfirm} data-turn-off-unsent="confirm">
            {t('platform.offline.turnOff')}
          </Button>
        </div>
      }
    >
      <p data-turn-off-question="unsent" className="text-sm text-[var(--color-text-muted)]">
        {t('platform.offline.turnOffUnsent')}
      </p>
      <p
        data-unsent-warning={unsent}
        className="mt-2 text-sm font-medium text-red-700 dark:text-red-300"
      >
        {t('platform.offline.wipe.unsentWarning', { count: unsent })}
      </p>
    </Dialog>
  );
};

/** This phone's state, from the copy and the list (see the top of this file). */
export const sectionPhone = (
  copy: { state: 'unknown' | 'none' } | { state: 'present'; userId: string },
  userId: string,
  grants: readonly Pick<OfflineGrantDto, 'current'>[] | undefined,
): SectionPhone => {
  if (copy.state === 'unknown') return 'unknown';
  if (copy.state === 'present') return copy.userId === userId ? 'here' : 'none';
  return grants?.some((grant) => grant.current) === true ? 'evicted' : 'none';
};

/** The section, drawn from what it is given. */
export const OfflineSecuritySectionView = ({
  phone,
  offer,
  persisted,
  enabledUntil,
  grants,
  busy,
  notice,
  locale,
  onEnable,
  onTurnOff,
  onRemove,
  pin = NO_PIN,
}: {
  phone: SectionPhone;
  offer: EnrolOffer;
  /** `persist()`'s answer while this phone holds the copy; null until it answers. */
  persisted: boolean | null;
  /** Turned on here just now: `enabled`'s time, formatted. */
  enabledUntil: string | null;
  grants: readonly OfflineGrantDto[] | undefined;
  busy: SectionBusy;
  /** Something the last action could not do, already worded. */
  notice: string | null;
  locale: Locale;
  onEnable: () => void;
  onTurnOff: () => void;
  onRemove: (grantId: string) => void;
  /** The PIN's part, for `offerPin`. */
  pin?: PinOffer | undefined;
}): JSX.Element => {
  const t = useT();
  const working = busy !== null;
  const turnOnWithPin = <PinOfferView pin={pin} busy={busy === 'enable'} size="sm" />;
  const turnOn = (
    <Button
      size="sm"
      loading={busy === 'enable'}
      disabled={working && busy !== 'enable'}
      leftIcon={<FingerprintIcon className="h-4 w-4" />}
      onClick={onEnable}
    >
      {t('platform.offline.method.passkey')}
    </Button>
  );
  return (
    <Card>
      <CardHeader title={t('platform.offline.security.title')} />
      <CardBody className="space-y-4">
        <div className="space-y-3" data-offline-phone={phone}>
          {enabledUntil !== null && (
            <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
              {t('platform.offline.enabled', { until: enabledUntil })}
            </p>
          )}
          {phone === 'here' && (
            <>
              {persisted !== null && (
                <p
                  className="text-sm text-slate-600 dark:text-slate-300"
                  data-persisted={persisted}
                >
                  {t(
                    persisted
                      ? 'platform.offline.security.persisted'
                      : 'platform.offline.security.notPersisted',
                  )}
                </p>
              )}
              <Button
                size="sm"
                variant="danger"
                loading={busy === 'turnOff'}
                disabled={working && busy !== 'turnOff'}
                onClick={onTurnOff}
              >
                {t('platform.offline.turnOff')}
              </Button>
            </>
          )}
          {phone === 'evicted' && (
            <>
              <p className="text-sm text-amber-800 dark:text-amber-200" role="status">
                {t('platform.offline.evicted')}
              </p>
              {offer === 'offer' && turnOn}
              {offer === 'offerPin' && turnOnWithPin}
            </>
          )}
          {phone === 'none' && enabledUntil === null && (
            <>
              {(offer === 'offer' || offer === 'offerPin') && (
                <>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {t('platform.offline.offer.body')}
                  </p>
                  {offer === 'offer' ? turnOn : turnOnWithPin}
                </>
              )}
              {offer === 'addPasskeyFirst' && (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {t('platform.offline.offer.addPasskeyFirst')}
                </p>
              )}
              {offer === 'installFirst' && (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {t('platform.offline.offer.installFirst')}
                </p>
              )}
            </>
          )}
          {notice !== null && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {notice}
            </p>
          )}
        </div>
        {grants !== undefined && grants.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-sm font-medium text-slate-700 dark:text-slate-200">
              {t('platform.offline.security.devices')}
            </h4>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {grants.map((grant) => (
                <li
                  key={grant.id}
                  className="flex items-center justify-between gap-4 py-3 text-sm"
                  data-offline-grant={grant.id}
                >
                  <div className="min-w-0 space-y-0.5">
                    {grant.deviceLabel === UNNAMED_DEVICE_LABEL ? (
                      <p className="truncate text-slate-700 dark:text-slate-200">
                        {t('account.security.unknownDevice')}
                      </p>
                    ) : (
                      <p className="truncate text-slate-700 dark:text-slate-200" dir="ltr">
                        {grant.deviceLabel}
                      </p>
                    )}
                    <p className="text-xs text-slate-400">
                      {t('platform.offline.security.enabledAt')}:{' '}
                      {formatDateTime(grant.createdAt, locale)}
                      {' · '}
                      {t('platform.offline.security.lastContact')}:{' '}
                      {formatDateTime(grant.lastContactAt, locale)}
                      {' · '}
                      {t('platform.offline.security.until')}:{' '}
                      {formatDateTime(grant.expiresAt, locale)}
                    </p>
                  </div>
                  {grant.current ? (
                    <Badge tone="success">{t('account.security.thisDevice')}</Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={
                        typeof busy === 'object' && busy !== null && busy.removing === grant.id
                      }
                      disabled={working}
                      onClick={() => onRemove(grant.id)}
                    >
                      {t('platform.offline.security.revoke')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardBody>
    </Card>
  );
};

/** The section's own state, mounted only while the switch is on for a live session. */
const Section = ({ me }: { me: MeDto }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const client = useQueryClient();
  const phoneState = useOfflinePhone(me, t, locale);
  const grants = useQuery({ queryKey: OFFLINE_GRANTS_QUERY_KEY, queryFn: listOfflineGrants });
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<SectionBusy>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  // The turn-off's question while it is open; answered as a cancel if the section goes first.
  const [question, setQuestion] = useState<TurnOffQuestion | null>(null);
  const asking = useRef<TurnOffQuestion | null>(null);
  useEffect(
    () => () => {
      asking.current?.answer(false);
    },
    [],
  );

  const { copy } = phoneState;
  const phone = sectionPhone(
    copy.state === 'present' ? { state: 'present', userId: copy.header.userId } : copy,
    me.id,
    grants.data,
  );

  // `persist()`'s answer (§3.5), asked again here while this phone holds the copy.
  useEffect(() => {
    if (phone !== 'here') return undefined;
    let live = true;
    void requestPersist().then((answer) => {
      if (live) setPersisted(answer);
    });
    return () => {
      live = false;
    };
  }, [phone]);

  const current = grants.data?.find((grant) => grant.current);

  // The evicted copy's grant goes first, inside the enrolment (after the passkey's prompt, or once
  // the PIN's form is sent).
  const revokeFirst = (): { revokeFirst?: string | undefined } =>
    phone === 'evicted' ? { revokeFirst: current?.id } : {};

  const enable = (): void => {
    setNotice(null);
    phoneState.enable(revokeFirst());
  };

  const confirmUnsent = askToTurnOff((open) => {
    asking.current = open;
    setQuestion(open);
  });

  const turnOff = (): void => {
    setBusy('turnOff');
    setNotice(null);
    void turnOffThisPhone({ readHeader: () => headerWithin(), confirmUnsent }).then((outcome) => {
      setBusy(null);
      // Kept, with its unsent forms: nothing changed, and nothing is read again.
      if (outcome.kind === 'cancelled') return;
      if (outcome.kind === 'failed') {
        setNotice(turnOffNotice(outcome, t, locale));
      } else {
        // Off: this phone's grant is revoked, so it leaves the list before the header is read
        // again, and the copy just wiped is never read as one the phone removed (`evicted`).
        client.setQueryData(OFFLINE_GRANTS_QUERY_KEY, withoutThisPhone);
      }
      phoneState.refreshCopy();
      setPersisted(null);
      void client.invalidateQueries({ queryKey: OFFLINE_GRANTS_QUERY_KEY });
    });
  };

  const remove = (grantId: string): void => {
    setBusy({ removing: grantId });
    setNotice(null);
    void revokeOfflineGrant(grantId)
      .catch((error: unknown) => setNotice(errorMessage(error, locale)))
      .finally(() => {
        setBusy(null);
        void client.invalidateQueries({ queryKey: OFFLINE_GRANTS_QUERY_KEY });
        // The server also closed that phone's session (§3.8): the Sessions card reads it again.
        void client.invalidateQueries({ queryKey: SESSIONS_QUERY_KEY });
      });
  };

  return (
    <>
      <OfflineSecuritySectionView
        phone={phone}
        offer={phoneState.offer}
        persisted={persisted}
        enabledUntil={
          phoneState.enabled === null ? null : copyUntil(phoneState.enabled, Date.now(), locale)
        }
        grants={grants.data}
        busy={phoneState.busy ? 'enable' : busy}
        notice={phoneState.notice ?? notice}
        locale={locale}
        onEnable={enable}
        onTurnOff={turnOff}
        onRemove={remove}
        pin={{
          fallback: phoneState.pinFallback,
          open: pinOpen,
          totpEnabled: me.totpEnabled,
          username: me.email ?? me.username ?? '',
          onOpen: setPinOpen,
          onSubmit: (input) => {
            setNotice(null);
            return phoneState.enablePin(input, revokeFirst());
          },
        }}
      />
      {question !== null && (
        <TurnOffUnsentDialog
          unsent={question.unsent}
          onConfirm={() => question.answer(true)}
          onCancel={() => question.answer(false)}
        />
      )}
    </>
  );
};

/** On the Security page: nothing at all unless a session is live and the switch is on for it. */
export const OfflineSecuritySection = (): JSX.Element | null => {
  const me = useAppSelector((state) => (state.auth.status === 'signedIn' ? state.auth.me : null));
  if (me?.offlineEnabled !== true) return null;
  return <Section me={me} />;
};

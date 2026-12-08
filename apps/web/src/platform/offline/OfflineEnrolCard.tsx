// «استخدم التطبيق دون إنترنت» — the offer of offline use, on the welcome page under the punch card
// (offline-mode design §3.3, ADR-043 decision 1). It is opt-in: nothing is enrolled by itself.
//
// IT IS DRAWN ONLY while a session is live, `me.offlineEnabled` is true (the server's switch,
// `auth.offline.enabled`, which ships off — or, while it is off, the account named in
// `auth.offline.pilotAccounts` — and an eligible account), eligibility answers `offer` or
// `installFirst`, this phone holds no copy, and «ليس الآن» has not hidden it in the last thirty days
// (`ecms.offlineOffer.<userId>`, which the platform sign-out forgets). With the switch off for the
// account (off, and the account not a pilot), or hidden by «ليس الآن», it mounts nothing at all: no
// header read and no request. On a phone that holds a copy it reads the header and asks the server
// nothing (`use-offline-phone.ts`).
//
// What it says (`enrol.ts` `enrolOffer`, then `use-offline-phone.ts` `shownOffer`):
//   · `offer`: `offer.body`, and [`method.passkey`]: the enrolment, whose passkey prompt opens from
//     the tap itself (`enrol.ts` `enrolThisPhone`), then `enabled` with the time it lasts until;
//   · `offerPin` (S3b), where the fingerprint path is unavailable (passkeys off, no platform
//     authenticator, a relying party that is not this page's address; one that cannot be had,
//     asked twice, offers nothing):
//     `offer.body`, and [`method.pin`], which opens the PIN's form (`PinSetupForm.tsx`: the PIN
//     twice, the current password, and the TOTP code where the account has one). After a passkey
//     that gave no PRF result, the card says so (`method.noPrf`), offers the PIN in its place
//     (`method.noPrfPin`) and shows the form at once;
//   · `addPasskeyFirst`: the person has no sign-in passkey yet, which the Security page adds after
//     asking for the password again; the card links there, and the section there turns it on;
//   · `installFirst`: the app is a browser tab (iOS Safari): a Home Screen app keeps its own storage.
//     Said wherever eligibility answers it: installed, the PIN at least is offered.
// Each says `offer.notNow`, which hides it for thirty days.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { type MeDto } from '@ecms/contracts';
import { useAppSelector } from '../../store';
import { Button } from '../../shared/ui/Button';
import { Card, CardHeader } from '../../shared/ui/Card';
import { FingerprintIcon } from '../../shared/ui/icons';
import { useT } from '../localization/useT';
import { declineOfflineOffer, offlineOfferSuppressed } from './enrol';
import { NO_PIN, PinOfferView, type PinOffer } from './PinSetupForm';
import { copyUntil, useOfflinePhone } from './use-offline-phone';

/** What the card draws. */
export type EnrolCardStep = 'offer' | 'offerPin' | 'addPasskeyFirst' | 'installFirst' | 'enabled';

/** The card, drawn from what it is given. */
export const OfflineEnrolCardView = ({
  step,
  busy,
  notice,
  until,
  onEnable,
  onNotNow,
  pin = NO_PIN,
}: {
  step: EnrolCardStep;
  busy: boolean;
  /** Why the last tap did not turn it on, already worded. */
  notice: string | null;
  /** `enabled`'s time, already formatted. */
  until: string | null;
  onEnable: () => void;
  onNotNow: () => void;
  /** The PIN's part, for `offerPin`. */
  pin?: PinOffer | undefined;
}): JSX.Element => {
  const t = useT();
  return (
    <Card>
      <CardHeader title={t('platform.offline.offer.title')} />
      <div className="space-y-4 p-4" data-offline-offer={step}>
        {step === 'enabled' ? (
          <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
            {t('platform.offline.enabled', { until: until ?? '' })}
          </p>
        ) : (
          <>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {t('platform.offline.offer.body')}
            </p>
            {step === 'installFirst' && (
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                {t('platform.offline.offer.installFirst')}
              </p>
            )}
            {step === 'addPasskeyFirst' && (
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                {t('platform.offline.offer.addPasskeyFirst')}{' '}
                <Link
                  to="/account/security"
                  className="font-medium text-brand-700 hover:underline dark:text-brand-300"
                >
                  {t('account.security.title')}
                </Link>
              </p>
            )}
            {notice !== null && (
              <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                {notice}
              </p>
            )}
            {step === 'offerPin' && <PinOfferView pin={pin} busy={busy} />}
            <div className="flex flex-col gap-2 sm:flex-row">
              {step === 'offer' && (
                <Button
                  type="button"
                  className="justify-center"
                  loading={busy}
                  leftIcon={<FingerprintIcon className="h-5 w-5" />}
                  onClick={onEnable}
                >
                  {t('platform.offline.method.passkey')}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                className="justify-center"
                disabled={busy}
                onClick={onNotNow}
              >
                {t('platform.offline.offer.notNow')}
              </Button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
};

/** The card's own state, mounted only while it is not hidden: nothing is read or asked before. */
const ShownCard = ({ me, onNotNow }: { me: MeDto; onNotNow: () => void }): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const phone = useOfflinePhone(me, t, locale);
  const [pinOpen, setPinOpen] = useState(false);

  // Turned on here: said once, while this page is open.
  if (phone.enabled !== null) {
    return (
      <OfflineEnrolCardView
        step="enabled"
        busy={false}
        notice={null}
        until={copyUntil(phone.enabled, Date.now(), locale)}
        onEnable={() => undefined}
        onNotNow={() => undefined}
      />
    );
  }
  // Already on (or still being read), or nothing to offer.
  if (phone.copy.state !== 'none' || phone.offer === 'none') return null;
  return (
    <OfflineEnrolCardView
      step={phone.offer}
      busy={phone.busy}
      notice={phone.notice}
      until={null}
      onEnable={() => phone.enable()}
      onNotNow={onNotNow}
      pin={{
        fallback: phone.pinFallback,
        open: pinOpen,
        totpEnabled: me.totpEnabled,
        username: me.email ?? me.username ?? '',
        onOpen: setPinOpen,
        onSubmit: (input) => phone.enablePin(input),
      }}
    />
  );
};

/**
 * The card, mounted only while the switch is on for a live session. Hidden by «ليس الآن», it
 * mounts nothing more: no header read and no request.
 */
const EnrolCard = ({ me }: { me: MeDto }): JSX.Element | null => {
  const [hidden, setHidden] = useState(() => offlineOfferSuppressed(me.id));
  if (hidden) return null;
  return (
    <ShownCard
      me={me}
      onNotNow={() => {
        declineOfflineOffer(me.id);
        setHidden(true);
      }}
    />
  );
};

/** On the welcome page: nothing at all unless a session is live and the switch is on for it. */
export const OfflineEnrolCard = (): JSX.Element | null => {
  const me = useAppSelector((state) => (state.auth.status === 'signedIn' ? state.auth.me : null));
  if (me?.offlineEnabled !== true) return null;
  return <EnrolCard me={me} />;
};

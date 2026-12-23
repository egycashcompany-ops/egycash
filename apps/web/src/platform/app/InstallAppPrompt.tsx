// «ثبّت تطبيق ECMS» — the popup that offers to install ECMS on a phone or tablet where
// it is open in a browser tab. Who is asked, and what «ليس الآن» and the × remember, is
// `install-offer.ts`.
//
// Drawn from AppShell, so only a signed-in person inside ECMS is asked: not the sign-in page, the
// portals or the public application form. It never opens over another dialog: Chrome hands its
// install event over when it judges the site engaging enough, often in the middle of a form, so an
// offer that arrives while a dialog is open waits for the next page the person opens. A tap outside
// it does nothing (`install-offer.ts` says why); the ×, Escape and «ليس الآن» close it. What it says:
//   · `prompt` (Android): the body, and [تثبيت], which opens the browser's own install dialog from
//     the tap. Installed or not, the popup goes once that dialog answers: a «Cancel» there counts
//     as «ليس الآن»;
//   · `iosSteps` (iPhone, iPad): the body and the three steps of Share → «إضافة إلى الشاشة
//     الرئيسية» → «إضافة», with the glyph each step looks for, and that they are Safari's.
// Both say [ليس الآن].
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { useReaderNumeral } from '../../shared/lib/figure-scope';
import { Button } from '../../shared/ui/Button';
import { Dialog } from '../../shared/ui/Dialog';
import { DownloadIcon, PlusIcon, UploadIcon, type IconProps } from '../../shared/ui/icons';
import { useT } from '../localization/useT';
import {
  browserInstallEnvironment,
  canPromptInstall,
  closeInstallOffer,
  declineInstallOffer,
  installOffer,
  installOfferSuppressed,
  promptInstall,
  subscribeInstallPrompt,
  type InstallOffer,
} from './install-offer';

/** The iOS steps, each with the glyph it points at on the screen. */
const IOS_STEPS: ReadonlyArray<{ key: string; Icon: ((p: IconProps) => JSX.Element) | null }> = [
  { key: 'platform.install.ios.share', Icon: UploadIcon },
  { key: 'platform.install.ios.addToHome', Icon: PlusIcon },
  { key: 'platform.install.ios.add', Icon: null },
];

/** The popup, drawn from what it is given. */
export const InstallAppDialogView = ({
  offer,
  busy,
  onInstall,
  onNotNow,
  onClose,
}: {
  offer: Exclude<InstallOffer, 'none'>;
  /** The browser's install dialog is open. */
  busy: boolean;
  onInstall: () => void;
  onNotNow: () => void;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const numeral = useReaderNumeral();
  return (
    <Dialog
      open
      onClose={onClose}
      // Opened unasked: a tap outside would close it and land on what lies under it.
      dismissOnOutsideClick={false}
      size="sm"
      title={t('platform.install.title')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={onNotNow}>
            {t('platform.install.notNow')}
          </Button>
          {offer === 'prompt' && (
            <Button
              variant="primary"
              loading={busy}
              leftIcon={<DownloadIcon className="h-5 w-5" />}
              onClick={onInstall}
            >
              {t('platform.install.install')}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4" data-install-offer={offer}>
        <p className="text-sm text-slate-600 dark:text-slate-300">{t('platform.install.body')}</p>
        {offer === 'iosSteps' && (
          <>
            <ol className="space-y-3">
              {IOS_STEPS.map(({ key, Icon }, index) => (
                <li key={key} className="flex items-start gap-2.5">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-600 text-xs font-bold text-white">
                    {numeral(index + 1)}
                  </span>
                  <span className="min-w-0 flex-1 pt-1 text-sm font-medium text-slate-800 dark:text-slate-100">
                    {t(key)}
                  </span>
                  {Icon !== null && (
                    <Icon className="mt-1 h-5 w-5 shrink-0 text-brand-600 dark:text-brand-400" />
                  )}
                </li>
              ))}
            </ol>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('platform.install.ios.safariOnly')}
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
};

/** Another dialog or sheet is open on the page: the offer waits rather than cover it. */
const anotherDialogOpen = (): boolean =>
  typeof document !== 'undefined' &&
  document.querySelector('[data-dialog-root], [role="dialog"]') !== null;

/** In AppShell: nothing at all on a desktop, in the installed app, or while it is hidden. */
export const InstallAppPrompt = (): JSX.Element | null => {
  const canPrompt = useSyncExternalStore(subscribeInstallPrompt, canPromptInstall, () => false);
  const { pathname } = useLocation();
  const [hidden, setHidden] = useState(() => installOfferSuppressed());
  // Drawn once nothing else is open; asked again at each page the person opens until then.
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const offer = installOffer(browserInstallEnvironment(), canPrompt);

  useEffect(() => {
    if (shown || hidden || offer === 'none' || anotherDialogOpen()) return;
    setShown(true);
  }, [shown, hidden, offer, pathname]);

  // `busy` holds the popup open while the browser's dialog is up: the event is spent at the tap,
  // so `offer` reads `none` until that dialog answers.
  if (hidden || !shown || (offer === 'none' && !busy)) return null;

  const notNow = (): void => {
    declineInstallOffer();
    setHidden(true);
  };
  const install = (): void => {
    setBusy(true);
    void promptInstall().then((outcome) => {
      setBusy(false);
      if (outcome === 'dismissed') declineInstallOffer();
      setHidden(true);
    });
  };

  return (
    <InstallAppDialogView
      offer={offer === 'none' ? 'prompt' : offer}
      busy={busy}
      onInstall={install}
      onNotNow={notNow}
      onClose={() => {
        if (busy) return;
        closeInstallOffer();
        setHidden(true);
      }}
    />
  );
};

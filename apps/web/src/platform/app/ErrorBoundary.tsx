// Top-level React error boundary: catches render-time crashes so a single broken screen never
// blanks the whole app. Async/data errors are handled by TanStack Query + toasts; this covers
// the synchronous render path. The default fallback is localized and offers reset + reload.
//
// One error is not a crash: a chunk of an OLDER build that a deploy has since removed. For that
// the page reloads itself into the current build (`stale-build.ts`) and says so meanwhile, rather
// than showing a scary message for something the person did not do and cannot fix.
//
// Without a network the same error means something else: a screen never opened on this phone, whose
// chunk was never saved, asked for with no network. No reload then (a reload offline used to land on
// `/login`); the screen says it is not saved on this phone, and loads itself once the api answers
// again (offline-mode design §3.8). While online the reload waits for the api's answer first, and
// is called off when none comes: the network was gone before anything had noticed.
import { Component, useEffect, type ReactNode } from 'react';
import { useT } from '../localization/useT';
import { Spinner } from '../../shared/ui/Spinner';
import { WifiOffIcon } from '../../shared/ui/icons';
import { isOnline, useConnectivity } from '../offline/connectivity';
import {
  isStaleBuildError,
  loadOnceTheApiAnswers,
  onReloadCalledOff,
  reloadIntoNewBuild,
} from './stale-build';
import { AppVersion } from './AppVersion';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  message: string | null;
  /**
   * The failure was a chunk of an older build, and a reload into the current one is under way, or
   * waits for the api's answer.
   */
  staleBuild: boolean;
  /** The failure was a chunk asked for while not online: a screen never saved on this phone. */
  notSaved: boolean;
}

/** Shown for the moment between noticing an older build and the page reloading into the new one. */
const UpdatingNotice = (): JSX.Element => {
  const t = useT();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center dark:bg-slate-950">
      <Spinner className="h-6 w-6 text-brand-600" />
      <div className="max-w-md">
        <h1 className="text-lg font-semibold text-slate-800 dark:text-slate-100">
          {t('common.staleBuild.title')}
        </h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{t('common.staleBuild.body')}</p>
      </div>
    </div>
  );
};

/**
 * A screen never opened on this phone, asked for without a network.
 *
 * React keeps a failed import for the life of the page, so only a load can bring the screen: it is
 * made once connectivity is `online` again and the api has answered a probe, never on the browser's
 * `online` alone (`loadOnceTheApiAnswers`). Until then the person can leave for the welcome page,
 * or go back with the phone's own gesture, to screens that are saved.
 */
const PageNotSaved = ({ onReset }: { onReset: () => void }): JSX.Element => {
  const t = useT();
  const online = useConnectivity() === 'online';
  useEffect(() => {
    if (!online) return undefined;
    let left = false;
    void loadOnceTheApiAnswers(() => !left);
    return () => {
      left = true;
    };
  }, [online]);
  useEffect(() => {
    window.addEventListener('popstate', onReset);
    return () => window.removeEventListener('popstate', onReset);
  }, [onReset]);
  const home = (): void => {
    // In place, never a load: a load without a network is the one that ended on `/login`.
    window.history.pushState(null, '', import.meta.env.BASE_URL);
    onReset();
  };
  return (
    <div
      data-page-not-saved="true"
      className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center dark:bg-slate-950"
    >
      <WifiOffIcon className="h-8 w-8 text-slate-400 dark:text-slate-500" />
      <div className="max-w-md">
        <h1 className="text-lg font-semibold text-slate-800 dark:text-slate-100">
          {t('platform.offline.pageNotSaved')}
        </h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          {t('platform.offline.bannerPlain')}
        </p>
      </div>
      <button
        type="button"
        onClick={home}
        className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
      >
        {t('common.backHome')}
      </button>
      <AppVersion />
    </div>
  );
};

const DefaultFallback = ({ message, onReset }: { message: string | null; onReset: () => void }): JSX.Element => {
  const t = useT();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center dark:bg-slate-950">
      <div className="max-w-md">
        <h1 className="text-lg font-semibold text-slate-800 dark:text-slate-100">
          {t('common.errorBoundary.title')}
        </h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          {t('common.errorBoundary.body')}
        </p>
        {message !== null && (
          <p className="mt-2 break-words font-mono text-xs text-slate-400" dir="ltr">
            {message}
          </p>
        )}
      </div>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onReset}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {t('common.retry')}
        </button>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          {t('common.errorBoundary.reload')}
        </button>
      </div>
      {/* The screen people screenshot when they report a crash: it says which build crashed. */}
      <AppVersion />
    </div>
  );
};

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false, message: null, staleBuild: false, notSaved: false };

  static getDerivedStateFromError(error: Error): State {
    // Assumed to be on its way to a reload from the first render, so the error screen never
    // flashes up in front of it; `componentDidCatch` withdraws the assumption if the reload is
    // refused. Not while not online: no reload is made then (`stale-build.ts`).
    const chunk = isStaleBuildError(error);
    const online = isOnline();
    return {
      hasError: true,
      message: error.message,
      staleBuild: chunk && online,
      notSaved: chunk && !online,
    };
  }

  private stopListening: (() => void) | null = null;

  override componentDidMount(): void {
    this.stopListening = onReloadCalledOff(this.reloadCalledOff);
  }

  override componentWillUnmount(): void {
    this.stopListening?.();
    this.stopListening = null;
  }

  /**
   * The reload behind the updating notice was called off. The api did not answer, so the network
   * is gone and this screen is not saved here; or the cooldown refused it, and the ordinary screen
   * says the rest.
   */
  private readonly reloadCalledOff = (): void => {
    if (!this.state.staleBuild) return;
    this.setState({ staleBuild: false, notSaved: !isOnline() });
  };

  override componentDidCatch(error: Error): void {
    // Refused means a reload already happened moments ago and the chunk is STILL missing — the
    // current build is broken, not this tab. The ordinary screen and its reload button, then.
    if (isStaleBuildError(error) && !reloadIntoNewBuild()) this.setState({ staleBuild: false });
  }

  private readonly reset = (): void =>
    this.setState({ hasError: false, message: null, staleBuild: false, notSaved: false });

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    if (this.state.staleBuild) return <UpdatingNotice />;
    // A boundary with a fallback of its own (a map in a dialog) keeps it, offline too.
    const { fallback } = this.props;
    if (fallback !== undefined && fallback !== null) return fallback;
    if (this.state.notSaved) return <PageNotSaved onReset={this.reset} />;
    return <DefaultFallback message={this.state.message} onReset={this.reset} />;
  }
}

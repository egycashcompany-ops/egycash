// A paper the page draws by itself says nothing when no answer came (ADR-044 decision 5).
//
// The contract's previews are sent by the page, not by a tap: after each edit (debounced), or as a
// paper opens. Every mutation now fails at once without a network, so before each declared its own
// `onError` the global toast raised «needs an internet connection» after every keystroke, with
// nothing submitted. Now a preview that met no answer while not online is quiet (the offline banner
// says it once); one that met none while online, with no banner, is toasted as a network error; the
// api's own refusal of one is still toasted, and a print, a tap, keeps the toast either way.
//
// The real hooks, through the real query client and api client: rendered once to get them (the
// suite has no DOM), then called as the page calls them.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { queryClient } from '../../../shared/lib/query-client';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  usePreviewContract,
  usePreviewEmployeePaper,
  useRenderCandidate,
} from './api/contract-queries';

/** `actionNeedsConnection`, in whichever language the store speaks. */
const OFFLINE_WORDS = [
  'هذا الإجراء يحتاج إلى اتصال بالإنترنت.',
  'This action needs an internet connection.',
];

/** `NETWORK`, in whichever language the store speaks. */
const NETWORK_WORDS = [
  'خطأ في الشبكة — تحقق من اتصالك.',
  'Network error — please check your connection.',
];

/** The browser reports a network, and a gateway answers with a page of its own (its HTML 504). */
const gatewayPage = (): void => {
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal(
    'fetch',
    async () => new Response('<html><body>504 Gateway Time-out</body></html>', { status: 504 }),
  );
};

interface Hooks {
  preview: ReturnType<typeof usePreviewContract>;
  paper: ReturnType<typeof usePreviewEmployeePaper>;
  candidate: ReturnType<typeof useRenderCandidate>;
}

const mountHooks = (): Hooks => {
  let hooks: Hooks | null = null;
  const Probe = (): null => {
    hooks = {
      preview: usePreviewContract(),
      paper: usePreviewEmployeePaper('e-1'),
      candidate: useRenderCandidate('o-1'),
    };
    return null;
  };
  renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>,
  );
  if (hooks === null) throw new Error('the hooks did not render');
  return hooks;
};

/** No network: the browser says so, and every request fails as it would. */
const goOffline = (): void => {
  vi.stubGlobal('navigator', { onLine: false });
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('Failed to fetch');
  });
};

/** The api refuses whatever is sent, in its own envelope. */
const apiRefuses = (): void => {
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'BUSINESS_RULE', message: 'The template has no body.' },
        }),
        { status: 422 },
      ),
  );
};

let error: MockInstance<typeof toast.error>;

beforeEach(() => {
  error = vi.spyOn(toast, 'error');
});

afterEach(() => {
  onlineManager.setOnline(true);
  queryClient.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a preview the page draws by itself', () => {
  it('raises no toast when no answer came, on any of the three papers', async () => {
    goOffline();
    const hooks = mountHooks();
    await expect(hooks.preview.mutateAsync({ overrides: [] })).rejects.toBeInstanceOf(TypeError);
    await expect(hooks.paper.mutateAsync('contract')).rejects.toBeInstanceOf(TypeError);
    await expect(
      hooks.candidate.mutateAsync({ keys: ['contract'], print: false }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(error).not.toHaveBeenCalled();
  });

  // `unreachable`: the browser reports a network, the api does not answer, and the banner is up.
  it('raises no toast when no answer came while the page is not online, whatever the browser says', async () => {
    gatewayPage();
    onlineManager.setOnline(false);
    const hooks = mountHooks();
    await hooks.preview.mutateAsync({ overrides: [] }).catch(() => undefined);
    await hooks.paper.mutateAsync('contract').catch(() => undefined);
    await hooks.candidate.mutateAsync({ keys: ['contract'], print: false }).catch(() => undefined);
    expect(error).not.toHaveBeenCalled();
  });

  // Online, no answer is one request's own (a heavy render past the proxy's timeout, a blip): no
  // banner says it, and the page would keep an out-of-date paper with nothing saying why.
  it('toasts no answer while online, as a network error: a preview changes nothing', async () => {
    gatewayPage();
    const hooks = mountHooks();
    await hooks.preview.mutateAsync({ overrides: [] }).catch(() => undefined);
    await hooks.paper.mutateAsync('contract').catch(() => undefined);
    await hooks.candidate.mutateAsync({ keys: ['contract'], print: false }).catch(() => undefined);
    expect(error).toHaveBeenCalledTimes(3);
    for (const [words] of error.mock.calls) expect(NETWORK_WORDS).toContain(words);
  });

  it('still toasts the api’s own refusal of it', async () => {
    apiRefuses();
    const hooks = mountHooks();
    await hooks.preview.mutateAsync({ overrides: [] }).catch(() => undefined);
    await hooks.paper.mutateAsync('contract').catch(() => undefined);
    await hooks.candidate.mutateAsync({ keys: ['contract'], print: false }).catch(() => undefined);
    expect(error).toHaveBeenCalledTimes(3);
  });
});

describe('a print, which is a tap', () => {
  it('keeps the toast when no answer came', async () => {
    goOffline();
    const hooks = mountHooks();
    await expect(
      hooks.candidate.mutateAsync({ keys: ['contract'], print: true }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(error).toHaveBeenCalledTimes(1);
    expect(OFFLINE_WORDS).toContain(error.mock.calls[0]?.[0]);
  });
});

// The notification rule's form asks the server for its verdict after each edit, in an effect. The
// form needs a live client to mount, so its wiring is read from its source.
describe('the notification rule’s check', () => {
  const HERE = dirname(fileURLToPath(import.meta.url));
  const EDITOR = readFileSync(
    resolve(HERE, '../notification-rules/components/RuleEditor.tsx'),
    'utf8',
  )
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');

  it('is quiet when no answer came, as the previews are', () => {
    expect(EDITOR).toMatch(
      /useMutation\(\{\s*mutationFn: checkNotificationRule,\s*onError: toastUnlessUnanswered,?\s*\}\)/,
    );
  });
});

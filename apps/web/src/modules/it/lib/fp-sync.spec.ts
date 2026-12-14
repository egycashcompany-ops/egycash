// «مزامنة» pressed once: the button is off from the press until the machine's sync (and anything
// else open on it) has ended, the bar says the stage the branch server reports, and the API's
// «not yet» (IT_FP_COOLDOWN, 429) reads in the reader's language with the seconds left.
import { describe, expect, it } from 'vitest';
import { ErrorCodes, type ItFpSyncRequestDto, type Locale } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { translate } from '../../../platform/localization/i18n';
import { formatNumber } from '../../../shared/lib/format';
import {
  SYNC_SHOWN_MS,
  cooldownText,
  laterSync,
  syncBlocked,
  syncLine,
  syncOpen,
  syncShown,
  syncStage,
} from './fp-sync';
import { formatDateTime } from '../../../shared/lib/format';

const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const sync = (over: Partial<ItFpSyncRequestDto> = {}): ItFpSyncRequestDto => ({
  id: 'c1',
  status: 'waiting',
  message: null,
  createdAt: '2026-12-01T11:59:00.000Z',
  finishedAt: null,
  ...over,
});
const tOf = (locale: Locale) => (key: string, params?: Record<string, string | number>) =>
  translate(locale, key, params);
const LOCALES: Locale[] = ['en', 'ar'];

describe('where a sync is', () => {
  it('waits while ECMS or the branch server holds it, syncs while it runs, then ends', () => {
    for (const status of ['waiting', 'sent', 'queued'] as const)
      expect(syncStage(sync({ status }))).toBe('waiting');
    expect(syncStage(sync({ status: 'running' }))).toBe('running');
    expect(syncStage(sync({ status: 'succeeded' }))).toBe('done');
    for (const status of ['failed', 'cancelled', 'expired'] as const)
      expect(syncStage(sync({ status }))).toBe('failed');
    expect(syncOpen(sync({ status: 'running' }))).toBe(true);
    expect(syncOpen(sync({ status: 'succeeded' }))).toBe(false);
    expect(syncOpen(null)).toBe(false);
  });

  it('keeps the button off while pressing, while anything is open, and while its sync is open', () => {
    expect(syncBlocked({ busy: 0, syncRequest: null }, false)).toBe(false);
    expect(syncBlocked({ busy: 0, syncRequest: null }, true)).toBe(true);
    expect(syncBlocked({ busy: 1, syncRequest: null }, false)).toBe(true);
    expect(syncBlocked({ busy: 0, syncRequest: sync({ status: 'queued' }) }, false)).toBe(true);
    // Ended: the button comes back.
    expect(
      syncBlocked(
        {
          busy: 0,
          syncRequest: sync({ status: 'failed', finishedAt: '2026-12-01T11:59:30.000Z' }),
        },
        false,
      ),
    ).toBe(false);
  });

  it('reads the later of two readings: a newer press, else the one further along', () => {
    const running = sync({ status: 'running' });
    const done = sync({ status: 'succeeded', finishedAt: '2026-12-01T11:59:40.000Z' });
    expect(laterSync(running, done)).toBe(done);
    expect(laterSync(done, running)).toBe(done);
    expect(laterSync(sync({ status: 'sent' }), running)).toBe(running);
    const newer = sync({ id: 'c2', createdAt: '2026-12-01T11:59:50.000Z' });
    expect(laterSync(done, newer)).toBe(newer);
    expect(laterSync(newer, done)).toBe(newer);
    expect(laterSync(null, running)).toBe(running);
    expect(laterSync(running, undefined)).toBe(running);
    expect(laterSync(null, null)).toBeNull();
  });

  it('shows an open sync, and an ended one only for a while after it ended', () => {
    expect(syncShown(sync({ status: 'running', createdAt: '2026-12-01T10:30:00.000Z' }), NOW)).toBe(
      true,
    );
    const ended = (msAgo: number) =>
      sync({ status: 'succeeded', finishedAt: new Date(NOW - msAgo).toISOString() });
    expect(syncShown(ended(10_000), NOW)).toBe(true);
    expect(syncShown(ended(SYNC_SHOWN_MS + 1), NOW)).toBe(false);
    expect(syncShown(null, NOW)).toBe(false);
  });
});

describe('the words under the bar, in both languages', () => {
  for (const locale of LOCALES) {
    const t = tOf(locale);
    it(`says each stage, «Synced HH:MM», and the branch server's own message — ${locale}`, () => {
      expect(syncLine(sync(), t, locale)).toBe(t('it.fp.syncing.waiting'));
      expect(syncLine(sync({ status: 'running' }), t, locale)).toBe(t('it.fp.syncing.running'));
      const done = syncLine(
        sync({ status: 'succeeded', finishedAt: '2026-12-01T09:05:00.000Z' }),
        t,
        locale,
      );
      // The reader's digits («الأرقام»), Latin by default, through the shared helper.
      const time = formatDateTime('2026-12-01T09:05:00.000Z', locale, {
        hour: '2-digit',
        minute: '2-digit',
      });
      expect(done).toBe(t('it.fp.syncing.done', { time }));
      // The branch server's words are shown as they are, isolated in their own direction.
      expect(
        syncLine(sync({ status: 'failed', message: 'Could not reach 10.0.0.21:4370' }), t, locale),
      ).toContain('\u2068Could not reach 10.0.0.21:4370\u2069');
      expect(syncLine(sync({ status: 'expired' }), t, locale)).toBe(
        t('it.fp.syncing.failedPlain', { status: t('it.fp.status.expired') }),
      );
      for (const line of [
        syncLine(sync(), t, locale),
        done,
        syncLine(sync({ status: 'cancelled' }), t, locale),
      ]) {
        expect(line).not.toMatch(/it\.fp\.[A-Za-z_.]+/u);
        expect(line).not.toMatch(/\{\{/u);
      }
    });
  }
});

describe('the API’s «not yet» (IT_FP_COOLDOWN)', () => {
  const refusal = (kind: string, outcome: string, seconds: number) =>
    new ApiError(
      ErrorCodes.IT_FP_COOLDOWN,
      `This machine just synced. Try again in ${seconds} seconds.`,
      429,
      [{ field: kind, code: outcome, message: String(seconds) }],
    );

  for (const locale of LOCALES) {
    const t = tOf(locale);
    it(`says what just ended and how long to wait, with the right plural — ${locale}`, () => {
      for (const [kind, outcome] of [
        ['sync', 'succeeded'],
        ['sync', 'failed'],
        ['set_time', 'succeeded'],
        ['set_time', 'failed'],
      ] as const) {
        for (const seconds of [1, 2, 5, 11, 25, 30]) {
          const text = cooldownText(refusal(kind, outcome, seconds), t, locale);
          expect(text, `${kind} ${outcome} ${seconds}`).not.toBeNull();
          expect(text).not.toMatch(/it\.fp\.[A-Za-z_.]+/u);
          expect(text).not.toMatch(/\{\{/u);
        }
      }
      expect(cooldownText(refusal('sync', 'succeeded', 25), t, locale)).toBe(
        t('it.fp.cooldown.sync.succeeded', {
          wait: t(`it.fp.cooldown.wait.${new Intl.PluralRules(locale).select(25)}`, {
            n: formatNumber(25, locale),
          }),
        }),
      );
    });
  }

  it('says one second, two seconds and a few seconds as Arabic does', () => {
    const t = tOf('ar');
    expect(cooldownText(refusal('sync', 'succeeded', 1), t, 'ar')).toContain('ثانية واحدة');
    expect(cooldownText(refusal('sync', 'succeeded', 2), t, 'ar')).toContain('ثانيتين');
    expect(cooldownText(refusal('sync', 'succeeded', 5), t, 'ar')).toContain('ثوانٍ');
    expect(cooldownText(refusal('sync', 'failed', 5), tOf('en'), 'en')).toBe(
      'This machine’s sync just failed. Try again in 5 seconds.',
    );
    expect(cooldownText(refusal('set_time', 'succeeded', 1), tOf('en'), 'en')).toBe(
      'This machine’s clock was just set. Try again in 1 second.',
    );
  });

  it('leaves every other failure its own words', () => {
    const t = tOf('en');
    expect(
      cooldownText(
        new ApiError(ErrorCodes.BUSINESS_RULE_VIOLATION, 'K40 is turned off.', 422),
        t,
        'en',
      ),
    ).toBeNull();
    expect(
      cooldownText(new ApiError(ErrorCodes.IT_FP_COOLDOWN, 'no details', 429), t, 'en'),
    ).toBeNull();
    expect(cooldownText(new Error('offline'), t, 'en')).toBeNull();
  });
});

// «منع تكرار الطلب في الصفحة» (owner, 2026-12-13): the odometer log asks the whole fleet's alarm
// projection ONCE per view, and asks nothing for the bare view a remembered one is about to replace.
//
// The server side — that the list computes the projection exactly when the view orders or filters
// by the alarm, and hands back what the screen needs of it — is counted at the repository in
// `apps/api/tests/integration/fleet-odometer-page-requests.spec.ts`. Here: which requests the
// screen sends for each view, that exactly one of them computes the projection, and that the
// screen is wired to the decision.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FLEET_ALARM_SORT_KEYS } from '@ecms/contracts';
import {
  listComputesAlarms,
  odometerRequests,
  summaryComputesAlarms,
  type OdometerListAnswer,
  type OdometerRequests,
  type OdometerView,
} from './odometer-requests';
import { restoresOnArrival } from '../../../shared/lib/useRememberedFilters';

const HERE = dirname(fileURLToPath(import.meta.url));
const PAGE = readFileSync(join(HERE, '../pages/OdometerPage.tsx'), 'utf8');

const PLAIN: OdometerView = { alerts: [], sorts: [{ by: 'date' }] };
const BY_ALARM: OdometerView = { alerts: [], sorts: [{ by: 'alarmSinceService' }] };
const BY_REMAINING: OdometerView = {
  alerts: [],
  sorts: [{ by: 'date' }, { by: 'alarmRemaining' }],
};
const FILTERED: OdometerView = { alerts: ['red', 'yellow'], sorts: [{ by: 'date' }] };
const BOTH: OdometerView = { alerts: ['red'], sorts: [{ by: 'alarmSinceService' }] };

/** What a list that hands back everything it computed answers — the server as shipped. */
const carrying = (view: OdometerView): OdometerListAnswer => ({
  alarms: listComputesAlarms(view),
  summary: summaryComputesAlarms(view),
});

/**
 * How many projections the server computes for the requests a view sends: `/alarms` always does;
 * the list does when the view orders or filters by the alarm; the total does under the filter.
 */
const computed = (view: OdometerView, sent: OdometerRequests): number =>
  [
    sent.alarms,
    sent.list && listComputesAlarms(view),
    sent.summary && summaryComputesAlarms(view),
  ].filter(Boolean).length;

describe('the requests each view sends', () => {
  it('a plain view: the page, its total and /alarms — the list computes nothing of it', () => {
    expect(odometerRequests({ restoring: false, view: PLAIN, list: null })).toEqual({
      list: true,
      summary: true,
      alarms: true,
    });
  });

  it.each([BY_ALARM, BY_REMAINING])(
    'ordered by an alarm figure: no /alarms — the list hands back its cars’ rows',
    (view) => {
      const sent = { list: true, summary: true, alarms: false };
      expect(odometerRequests({ restoring: false, view, list: null })).toEqual(sent);
      expect(odometerRequests({ restoring: false, view, list: carrying(view) })).toEqual(sent);
    },
  );

  it.each([FILTERED, BOTH])(
    'filtered by «الإنذار»: the list alone — it hands back the total too',
    (view) => {
      const sent = { list: true, summary: false, alarms: false };
      expect(odometerRequests({ restoring: false, view, list: null })).toEqual(sent);
      expect(odometerRequests({ restoring: false, view, list: carrying(view) })).toEqual(sent);
    },
  );

  it('a server that hands nothing back (mid-deploy): both are asked, once the list has answered', () => {
    const silent = { alarms: false, summary: false };
    expect(odometerRequests({ restoring: false, view: FILTERED, list: silent })).toEqual({
      list: true,
      summary: true,
      alarms: true,
    });
  });

  it('the arrival that is about to restore the remembered view asks nothing at all', () => {
    for (const view of [PLAIN, BY_ALARM, FILTERED]) {
      expect(odometerRequests({ restoring: true, view, list: null })).toEqual({
        list: false,
        summary: false,
        alarms: false,
      });
    }
  });

  it('the screen’s idea of an alarm order is the contracts’ list — the one the server sorts by', () => {
    for (const by of FLEET_ALARM_SORT_KEYS) {
      expect(listComputesAlarms({ alerts: [], sorts: [{ by }] }), by).toBe(true);
    }
    expect(listComputesAlarms({ alerts: [], sorts: [{ by: 'outReading' }] })).toBe(false);
  });
});

describe('ONE projection per view', () => {
  it.each([PLAIN, BY_ALARM, BY_REMAINING, FILTERED, BOTH])('view %#', (view) => {
    // While the list is on its way, and once it has answered.
    expect(computed(view, odometerRequests({ restoring: false, view, list: null }))).toBe(1);
    expect(computed(view, odometerRequests({ restoring: false, view, list: carrying(view) }))).toBe(
      1,
    );
  });

  it('it was two or three before — every request sent whatever the view', () => {
    const before = { list: true, summary: true, alarms: true };
    expect(computed(PLAIN, before)).toBe(1);
    expect(computed(BY_ALARM, before)).toBe(2);
    expect(computed(FILTERED, before)).toBe(3);
  });
});

describe('restoresOnArrival — the bare arrival a remembered view is about to replace', () => {
  it('a bare address bar and a stored view: hold the requests', () => {
    expect(
      restoresOnArrival({
        settled: false,
        current: '',
        saved: 'sort=alarmSinceService%3Adesc',
        fallback: '',
      }),
    ).toBe(true);
  });

  it('a link that says something, nothing stored, or a decision already taken: ask at once', () => {
    expect(
      restoresOnArrival({ settled: false, current: 'alerts=red', saved: 'x=1', fallback: '' }),
    ).toBe(false);
    expect(restoresOnArrival({ settled: false, current: '', saved: '', fallback: '' })).toBe(false);
    expect(restoresOnArrival({ settled: true, current: '', saved: 'x=1', fallback: '' })).toBe(
      false,
    );
  });
});

describe('the screen is wired to the decision', () => {
  it('holds its requests on the restoring arrival, and asks each only when the view needs it', () => {
    expect(PAGE).toContain(
      'const restoring = useRememberedFilters([urlSp, setSp], REMEMBERED_FILTERS);',
    );
    expect(PAGE).toMatch(
      /useOdometerLogs\(\s*params,\s*!restoring,\s*summaryComputesAlarms\(view\) \? filters : undefined,?\s*\)/,
    );
    // The total is taken care of unless the list ASKED for it and did not hand it back (an older
    // server): a page that did not ask leaves the total the first page brought.
    expect(PAGE).toContain('summary: data.summary !== undefined || !data.askedTotal,');
    expect(PAGE).toContain('const send = odometerRequests({ restoring, view, list: answered });');
    expect(PAGE).toContain('useOdometerSummary(filters, send.summary)');
    expect(PAGE).toContain('useMaintenanceAlarms(send.alarms)');
    // A placeholder is the previous view's answer, not this one's.
    expect(PAGE).toContain('data === undefined || isPlaceholderData');
  });

  it('reads the figures and the total from the list when the list computed them', () => {
    expect(PAGE).toContain(
      'const carriedAlarms = listComputesAlarms(view) ? data?.alarms : undefined;',
    );
    expect(PAGE).toContain('const alarmRows = carriedAlarms ?? alarmsQuery.data;');
    // The list files the total it hands back under the total's own key (`useOdometerLogs`), so the
    // key is read first: it holds the newest total, whichever page of the view brought it.
    expect(PAGE).toMatch(
      /summaryComputesAlarms\(view\)\s*\?\s*\(summaryQuery\.data \?\? data\?\.summary\)/,
    );
  });

  it('the file collects each page’s figures, so an alarm view’s export misses no car', () => {
    expect(PAGE).toContain(
      'for (const alarm of answer.alarms ?? []) sheetAlarms.set(alarm.vehicleId, alarm);',
    );
    expect(PAGE).toContain('sheetAlarms.get(log.vehicleId)');
  });
});

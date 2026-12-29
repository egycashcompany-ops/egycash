// «فحص من انتهت خدمتهم» — «Excel» is a file the browser makes, so it is Latin for everyone
// («الأرقام», the owner's answer C of 8 December 2026): built for the default reader and for one who
// chose Arabic-Indic digits, it is the same file, and it holds no Arabic-Indic figure.
//
// SAMPLE DATA ONLY. Every id, code and name below is invented for this file.
import { describe, expect, it } from 'vitest';
import {
  IT_FP_LEAVER_GRACE_DAYS_DEFAULT,
  IT_FP_LEAVER_RUN_LIMIT_DEFAULT,
  type ItFpCheckDto,
  type ItFpLeaverRowDto,
  type ItFpRemovalDto,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import {
  ARABIC_INDIC_FIGURE,
  builtForBothReaders,
} from '../../../shared/lib/reader-digits-fixture';
import { leaversBook } from './fp-leavers-xlsx';

const t = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const KEY = '0f6a2c1e-3b4d-4e5f-8a9b-1c2d3e4f5a6b:1';
const BRANCH = {
  id: '6b191d9e08922d1bac06c3d1',
  name: { ar: 'فرع المثال', en: 'Example branch' },
};

const row = (over: Partial<ItFpLeaverRowDto>): ItFpLeaverRowDto => ({
  rowKey: `${KEY}|${over.personId ?? '1'}`,
  group: 'leaver',
  machineKey: KEY,
  machineName: 'K40 - باب المثال',
  serverName: 'خادم المثال',
  serverOnline: true,
  branch: BRANCH,
  personId: '9900701',
  personName: 'موظف المثال',
  admin: false,
  matchedBy: 'enrollment',
  employee: {
    id: 'e-701',
    code: '9900701',
    name: { ar: 'موظف المثال', en: null },
    status: 'exited',
    branch: BRANCH,
    exitType: 'resignation',
    exitDate: '2026-05-31',
    daysSinceExit: 197,
    nationalIdKnown: true,
  },
  lastScanOnMachineAt: '2026-05-30T06:10:00.000Z',
  lastScanAt: '2026-05-30T06:10:00.000Z',
  blockers: [],
  tags: [],
  nameGuesses: [],
  peopleAt: '2026-12-13T08:00:00.000Z',
  removal: null,
  autoHold: null,
  ...over,
});

const removal: ItFpRemovalDto = {
  id: 'rm-701',
  machineKey: KEY,
  machineName: 'K40 - باب المثال',
  branch: BRANCH,
  userId: '9900702',
  personName: 'موظف آخر للمثال',
  employeeId: 'e-702',
  employeeCode: '9900702',
  matchedBy: 'code',
  status: 'done',
  source: 'manual',
  message: null,
  attempts: 0,
  reason: null,
  detail: null,
  startedAt: null,
  restoring: false,
  earlierRestores: [],
  autoSkipClearedAt: null,
  autoSkipClearedBy: null,
  dueAt: null,
  backupAt: '2026-12-12T08:05:00.000Z',
  backupFingers: 4,
  requestedBy: { id: 'u-700', name: 'مسؤول المثال' },
  restoredAt: null,
  restoredBy: null,
  createdAt: '2026-12-12T08:04:00.000Z',
  finishedAt: '2026-12-12T08:06:00.000Z',
};

const rows = [
  row({}),
  row({ personId: '9900703', group: 'recentExit', employee: null, matchedBy: 'code' }),
  row({ personId: '9900704', group: 'unknown', employee: null, matchedBy: null }),
];

const check: ItFpCheckDto = {
  rows,
  totals: {
    leavers: 1,
    recentExits: 1,
    unknown: 1,
    unknownScanning: 0,
    testEntries: 0,
    ready: 1,
    blocked: 0,
    machines: 1,
    branches: 1,
    byEnrollment: 1,
    byCode: 1,
  },
  exitYears: [
    { year: 2026, count: 12 },
    { year: 2025, count: 3 },
  ],
  machines: [],
  skipped: [],
  truncated: false,
  checkedAt: '2026-12-13T09:00:00.000Z',
  policy: {
    enabled: false,
    graceDays: IT_FP_LEAVER_GRACE_DAYS_DEFAULT,
    runLimit: IT_FP_LEAVER_RUN_LIMIT_DEFAULT,
    dryRun: false,
    branchIds: [],
    updatedAt: null,
    updatedBy: null,
  },
};

/** The parts of a STORED zip (the writer never deflates), by name. */
const parts = async (blob: Blob): Promise<Map<string, string>> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const out = new Map<string, string>();
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength));
    const start = at + 30 + nameLength;
    out.set(name, new TextDecoder().decode(bytes.subarray(start, start + size)));
    at = start + size;
  }
  return out;
};

/** Every sheet's XML, in order — what a person reads when the file opens. */
const sheets = async (blob: Blob): Promise<string[]> =>
  [...(await parts(blob)).entries()]
    .filter(([name]) => name.startsWith('xl/worksheets/'))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, xml]) => xml);

describe('«فحص من انتهت خدمتهم» — the Excel file is Latin for every reader', () => {
  it('is the same file for the default reader and for one who chose Arabic-Indic digits', async () => {
    const { latin, arabic } = builtForBothReaders(() =>
      leaversBook(check, rows, [removal], t, 'ar'),
    );
    const [latinSheets, arabicSheets] = await Promise.all([sheets(latin), sheets(arabic)]);
    // The summary, the three sections and the removals: five sheets, each with rows.
    expect(arabicSheets).toHaveLength(5);
    expect(arabicSheets).toEqual(latinSheets);
    for (const xml of arabicSheets) expect(xml).not.toMatch(ARABIC_INDIC_FIGURE);
  });

  it('writes its days, years and counts in Latin digits', async () => {
    const { arabic } = builtForBothReaders(() => leaversBook(check, rows, [removal], t, 'ar'));
    const all = (await sheets(arabic)).join('\n');
    expect(all).toContain('2026-12-13 09:00');
    expect(all).toContain(`${t('it.fp.lv.xlsx.exitYear')} 2026`);
    expect(all).toContain('2026-05-31');
    expect(all).toContain('4 · 2026-12-12');
  });

  it('says somebody is back, and since when, though putting them back once more failed', async () => {
    const back: ItFpRemovalDto = {
      ...removal,
      earlierRestores: [
        { at: '2026-12-14T09:00:00.000Z', by: { id: 'u-700', name: 'مسؤول المثال' } },
      ],
    };
    const last = (await sheets(leaversBook(check, rows, [back], t, 'ar'))).at(-1);
    expect(last).toContain(t('it.fp.lv.rm.putBack'));
    expect(last).toContain('2026-12-14');
  });
});

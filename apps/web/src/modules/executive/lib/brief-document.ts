// «الموجز اليومي» on paper (docs/12-planning/executive-module-design.md §6): one A4 page the
// secretariat puts on the general manager's desk. ONE document — the page previews this very HTML
// and the print button prints it — so what was read on the screen is what comes out.
//
// A company paper is Arabic with Latin figures whoever prints it (the owner's answer C of
// 8 December 2026), so it is built in `ar` inside `withLatinFigures`. It carries no script: the
// dialog is opened by the app (`shared/lib/print-window.ts`).
import {
  EXECUTIVE_HEADLINE_FIGURES,
  executiveAlerts,
  type CompanyFigureKey,
  type ExecutiveAppointmentDto,
  type ExecutiveDecisionDto,
  type ExecutiveDiarySummaryDto,
  type ExecutiveFiguresDto,
  type LocalizedString,
} from '@ecms/contracts';
import { EGYCASH_LOGO } from '@ecms/contracts/egycash-logo';
import { translate } from '../../../platform/localization/i18n';
import {
  formatBusinessDateTime,
  formatDate,
  formatNumber,
  localized,
  withLatinFigures,
} from '../../../shared/lib/format';
import { PAPER_FONT_CSS, STACK } from '../../../shared/lib/paper-fonts';
import { appointmentTime } from './appointment-time';
import { decisionMeta, decisionTitle, waitedFor } from './decision-view';
import {
  alertText,
  branchNamer,
  countedWith,
  figureView,
  filedUnder,
  shareText,
  unplacedIn,
  valueIn,
  type Translate,
} from './figure-view';
import { allJudged, notJudgedYet, unreadLimits } from './judged';

/** The table's columns: what a branch is asked about every morning. */
const BRANCH_COLUMNS = [
  'attendance',
  'shipmentsDelivered',
  'atmReplenished',
  'vehiclesAvailable',
] as const satisfies readonly CompanyFigureKey[];

/** The page is one page: the rest is on the screen, and the paper says how many more there are. */
const MOST_ALERTS = 6;
const MOST_DECISIONS = 5;
const MOST_APPOINTMENTS = 6;

export interface BriefContents {
  dto: ExecutiveFiguresDto;
  /** Null: the reader may not see them, and the paper leaves the section out. */
  decisions: {
    rows: readonly ExecutiveDecisionDto[];
    total: number;
    /** A module could not be asked: the paper says so, or a short list would read as all of it. */
    isShort: boolean;
  } | null;
  appointments: readonly ExecutiveAppointmentDto[] | null;
  diary: ExecutiveDiarySummaryDto | null;
}

const t: Translate = (key, params) => translate('ar', key, params, 'latn');

const esc = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const STYLE = `${PAPER_FONT_CSS}
  * { box-sizing: border-box; }
  @page { size: A4 portrait; margin: 12mm 14mm; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; background: #fff; }
  body { margin: 0; font-family: ${STACK.cal}; color: #1f2340; font-size: 10pt; line-height: 1.35; }
  header { display: flex; align-items: flex-end; justify-content: space-between; border-bottom: 1.5pt solid #2e2e74; padding-bottom: 2mm; }
  header img { height: 12mm; }
  h1 { margin: 0; font-size: 18pt; color: #2e2e74; }
  header p { margin: 0.5mm 0 0; color: #6b6f86; font-size: 9.5pt; }
  .lead { margin: 3mm 0 0; font-size: 12pt; font-weight: 700; }
  h2 { margin: 3mm 0 1mm; font-size: 11pt; color: #2e2e74; }
  ul { margin: 0; padding: 0 5mm 0 0; }
  li { margin: 0 0 0.5mm; break-inside: avoid; }
  ul.pairs { columns: 2; column-gap: 8mm; }
  .muted { color: #6b6f86; }
  table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  th, td { border: 0.5pt solid #d4d5ea; padding: 0.8mm 2.5mm; text-align: right; }
  th { background: #e9e9f7; font-weight: 700; }
  tr { break-inside: avoid; }
  tr.total td { background: #f4f4fb; font-weight: 700; }
  footer { margin-top: 5mm; display: flex; gap: 10mm; break-inside: avoid; }
  footer .notes { flex: 1; }
  footer .notes span { display: block; border-bottom: 0.5pt dotted #6b6f86; height: 6mm; }
  @media screen { body { padding: 12mm 14mm; } }
  @media screen and (max-width: 640px) {
    body { padding: 5mm; }
    ul.pairs { columns: 1; }
    header img { height: 8mm; }
    th, td { padding: 1.2mm 1mm; }
  }
`;

/** `pairs`: short lines two to a row, so that the whole day stays on its one page. */
const list = (items: readonly string[], pairs = false): string =>
  `<ul${pairs ? ' class="pairs"' : ''}>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;

const section = (key: string, body: string): string =>
  `<h2>${esc(t(`executive.brief.${key}`))}</h2>${body}`;

/**
 * Pure: what the page opens with — who needs somebody today, or that nobody does. The second is
 * said outright only when every figure with a limit was read and held to it.
 */
export const briefLead = (dto: ExecutiveFiguresDto): string => {
  const nameOf = branchNamer(dto, 'ar');
  const alerts = executiveAlerts(dto);
  const named = (level: 'critical' | 'warn', except: ReadonlySet<string>): string[] => [
    ...new Set(
      alerts
        .filter((alert) => alert.level === level)
        .flatMap((alert) => nameOf(alert.branchId) ?? [])
        .filter((name) => !except.has(name)),
    ),
  ];
  const critical = named('critical', new Set());
  const watched = named('warn', new Set(critical));
  const separator = t('common.validation.separator');
  const said = [
    ...(critical.length === 0
      ? []
      : [t('executive.brief.critical', { names: critical.join(separator) })]),
    ...(watched.length === 0
      ? []
      : [t('executive.brief.watched', { names: watched.join(separator) })]),
  ];
  if (said.length > 0) return said.join(' ');
  return t(allJudged(dto) ? 'executive.brief.allWell' : 'executive.brief.wellSoFar');
};

/** The figures with a limit that nobody could look at: not all of them have a line of their own. */
const unreadLine = (dto: ExecutiveFiguresDto): string => {
  const names = unreadLimits(dto).map((key) => t(`executive.figure.${key}`));
  return names.length === 0
    ? ''
    : `<p class="muted" style="margin:1mm 0 0">${esc(
        t('executive.alerts.unread', { names: names.join(t('common.validation.separator')) }),
      )}</p>`;
};

const figureLines = (dto: ExecutiveFiguresDto): string[] =>
  EXECUTIVE_HEADLINE_FIGURES.flatMap((key) => {
    const figure = dto.figures.find((f) => f.key === key);
    if (figure === undefined || figure.state === 'hidden') return [];
    const view = figureView(t, 'ar', figure, {
      branchId: '',
      period: dto.period,
      runningHour: dto.runningHour,
      nameOf: branchNamer(dto, 'ar'),
    });
    const caption =
      view.caption === undefined ? '' : ` <span class="muted">(${esc(view.caption)})</span>`;
    return [`${esc(t(`executive.figure.${key}`))}: <b>${esc(view.value ?? '—')}</b>${caption}`];
  });

const branchTable = (dto: ExecutiveFiguresDto): string => {
  const nameOf = branchNamer(dto, 'ar');
  const figures = BRANCH_COLUMNS.flatMap((key) => dto.figures.find((f) => f.key === key) ?? []);
  const cell = (figure: (typeof figures)[number], branchId: string): string => {
    if (figure.state !== 'ready') return '—';
    const into = branchId === '' ? null : filedUnder(figure, branchId);
    if (into !== null) return countedWith(t, nameOf(into));
    const value = valueIn(figure, branchId);
    return value === null || value.of === 0 ? '—' : shareText(t, 'ar', value);
  };
  const line = (name: string, cells: readonly string[], total = false): string =>
    `<tr${total ? ' class="total"' : ''}><td>${esc(name)}</td>${cells
      .map((said) => `<td>${esc(said)}</td>`)
      .join('')}</tr>`;
  const row = (name: string, branchId: string, total = false): string =>
    line(
      name,
      figures.map((figure) => cell(figure, branchId)),
      total,
    );
  // What is in the company's line and in no branch's, or the column would not add up to it.
  const left = figures.map((figure) => unplacedIn(figure));
  const unplaced = left.some((value) => value !== null)
    ? line(
        t('executive.matrix.unplaced'),
        left.map((value) => (value === null ? '—' : shareText(t, 'ar', value))),
      )
    : '';
  return `<table><thead><tr><th>${esc(t('executive.matrix.branch'))}</th>${figures
    .map((figure) => `<th>${esc(t(`executive.figure.${figure.key}`))}</th>`)
    .join('')}</tr></thead><tbody>${dto.branches
    .map((branch) => row(localized(branch.name, 'ar'), branch.id))
    .join('')}${unplaced}${row(t('executive.matrix.company'), '', true)}</tbody></table>`;
};

/** The whole of it is on the screen: on the paper an appointment takes two lines at most. */
const clipped = (text: string, most: number): string =>
  text.length <= most ? text : `${text.slice(0, most - 1).trimEnd()}…`;

const shortName = ({ ar, en }: LocalizedString): LocalizedString => ({
  ar: clipped(ar, 24),
  en: clipped(en, 24),
});

/**
 * A request as the paper names it: an order's supplier, and the warehouse of an adjustment or of a material
 * request, go by a name that leaves its row one line.
 */
const onPaper = (request: ExecutiveDecisionDto): ExecutiveDecisionDto => {
  const { detail } = request;
  if (detail.kind === 'purchaseOrder' && detail.supplierName !== null) {
    return { ...request, detail: { ...detail, supplierName: shortName(detail.supplierName) } };
  }
  if (detail.kind === 'stockAdjustment' || detail.kind === 'materialRequest') {
    return { ...request, detail: { ...detail, warehouseName: shortName(detail.warehouseName) } };
  }
  return request;
};

const more = (left: number): string[] =>
  left > 0
    ? [
        `<span class="muted">${esc(t('executive.brief.more', { count: formatNumber(left, 'ar') }))}</span>`,
      ]
    : [];

/** The whole paper, ready to be shown or printed. */
export const briefDocument = ({ dto, decisions, appointments, diary }: BriefContents): string =>
  withLatinFigures(() => {
    const nameOf = branchNamer(dto, 'ar');
    const alerts = executiveAlerts(dto);
    const now = new Date(dto.asOf);
    const sections = [
      section('figures', list(figureLines(dto), true)),
      ...(alerts.length === 0
        ? []
        : [
            section(
              'alerts',
              list(
                [
                  ...alerts
                    .slice(0, MOST_ALERTS)
                    .map((alert) => esc(alertText(t, 'ar', alert, nameOf(alert.branchId)))),
                  ...more(alerts.length - MOST_ALERTS),
                ],
                true,
              ),
            ),
          ]),
      section('branches', branchTable(dto)),
      ...(decisions === null
        ? []
        : [
            section(
              'decisions',
              (decisions.isShort
                ? `<p class="muted">${esc(t('executive.decisions.unavailable'))}</p>`
                : decisions.rows.length === 0
                  ? `<p class="muted">${esc(t('executive.decisions.none'))}</p>`
                  : '') +
                (decisions.rows.length === 0
                  ? ''
                  : list([
                      ...decisions.rows
                        .slice(0, MOST_DECISIONS)
                        .map(
                          (request) =>
                            `${esc(decisionTitle(t, 'ar', request))} <span class="muted">(${esc(
                              [
                                decisionMeta(t, 'ar', onPaper(request), nameOf(request.branchId)),
                                waitedFor(request.waitingSince, now, 'ar'),
                              ]
                                .filter((part) => part !== '')
                                .join(' · '),
                            )})</span>`,
                        ),
                      ...more(decisions.total - Math.min(MOST_DECISIONS, decisions.rows.length)),
                    ])),
            ),
          ]),
      ...(appointments === null
        ? []
        : [
            section(
              'appointments',
              appointments.length === 0
                ? `<p class="muted">${esc(t('executive.appointments.none'))}</p>`
                : list(
                    [
                      ...appointments
                        .slice(0, MOST_APPOINTMENTS)
                        .map(
                          (a) =>
                            `<b>${esc(appointmentTime(a.time, 'ar'))}</b> — ${esc(clipped(a.title, 60))}${
                              a.detail === null || a.detail === ''
                                ? ''
                                : ` <span class="muted">(${esc(clipped(a.detail, 40))})</span>`
                            }`,
                        ),
                      ...more(appointments.length - MOST_APPOINTMENTS),
                    ],
                    true,
                  ),
            ),
          ]),
      ...(diary === null || diary.followUpsOpen === 0
        ? []
        : [
            section(
              'followUps',
              `<p style="margin:0">${esc(
                t('executive.brief.followUpCounts', {
                  open: formatNumber(diary.followUpsOpen, 'ar'),
                  late: formatNumber(diary.followUpsLate, 'ar'),
                }),
              )}</p>`,
            ),
          ]),
    ];
    const day = formatDate(dto.to, 'ar', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8" /><title>${esc(
      `${t('executive.nav.brief')} ${dto.to}`,
    )}</title><style>${STYLE}</style></head><body>
<header><div><h1>${esc(t('executive.nav.brief'))}</h1><p>${esc(day)} · ${esc(
      t('executive.asOf', { at: formatBusinessDateTime(dto.asOf, 'ar') }),
    )}</p>${
      notJudgedYet(dto) ? `<p>${esc(t('executive.asOf.running'))}</p>` : ''
    }</div><img src="${EGYCASH_LOGO}" alt="EGYCASH" /></header>
<p class="lead">${esc(briefLead(dto))}</p>${unreadLine(dto)}
${sections.join('\n')}
<footer><div>${esc(t('executive.brief.preparedBy'))}</div><div class="notes">${esc(
      t('executive.brief.managerNotes'),
    )}<span></span><span></span></div></footer>
</body></html>`;
  });

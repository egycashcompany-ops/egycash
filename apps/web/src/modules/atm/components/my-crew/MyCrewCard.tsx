// «تشغيلتي» — a crew member's own days on the home page (docs/12-planning/atm-crew-board.md §25).
//
// THE OWNER, 2026-12-23: the plan goes «للقادة والاخصائيين عشان هتظهر عندهم فى الموبايل». The home page
// is the one page every account has and opens on, so the plan needs no permission and no menu entry
// there. Read on a phone, by somebody on their way out: the shift and the time first, then the van,
// the line, and who rides with them.
//
// Nothing at all for whoever is of no ATM crew — most of the company — nor while the first answer is
// on its way or could not be had: a box that may turn out not to concern them is not drawn. An answer
// already here stays when a later read fails.
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import {
  MY_ATM_CREW_ANCHOR,
  cairoYmd,
  type Locale,
  type MyAtmCrewDayDto,
  type MyAtmCrewRowDto,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { cn } from '../../../../shared/lib/cn';
import { Card } from '../../../../shared/ui/Card';
import { MoonIcon, SunIcon, TruckIcon } from '../../../../shared/ui/icons';
import { useAppSelector } from '../../../../store';
import { vanName } from '../../../operations/lib/crew-vehicles';
import { useMyAtmCrew } from '../../api/crew-queries';
import { crewDayWords, crewNearDay, crewWhenWords, myCrewDaysOn } from '../../lib/crew-release';
import { formatTime12 } from '../../lib/settlement-dates';
import { useNowTick } from '../LiveTimer';

export const MyCrewCard = ({ enabled }: { enabled: boolean }): JSX.Element | null => {
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const now = useNowTick(60_000);
  const { data, refetch } = useMyAtmCrew(enabled);
  const days = data === undefined ? [] : myCrewDaysOn(data.days, now);
  const shown = days.length > 0;
  // A tap on the notice opens the home page at this card. Tapped with the page already open, the page
  // stays: the plan is asked for again. The card is drawn once its answer is in, after the browser
  // would have looked for it.
  const { hash, key } = useLocation();
  const asked = hash === `#${MY_ATM_CREW_ANCHOR}`;
  useEffect(() => {
    if (asked && enabled) void refetch({ cancelRefetch: false });
  }, [asked, enabled, key, refetch]);
  useEffect(() => {
    if (shown && asked) document.getElementById(MY_ATM_CREW_ANCHOR)?.scrollIntoView();
  }, [shown, asked, key]);
  if (!shown) return null;
  return <MyCrewCardView today={cairoYmd(now)} days={days} now={now} locale={locale} />;
};

export const MyCrewCardView = ({
  today,
  days,
  now,
  locale,
}: {
  today: string;
  days: readonly MyAtmCrewDayDto[];
  now: Date;
  locale: Locale;
}): JSX.Element => {
  const t = useT();
  return (
    <Card className="p-5">
      <h2
        id={MY_ATM_CREW_ANCHOR}
        className="flex scroll-mt-4 items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100"
      >
        <span className="grid h-9 w-9 place-items-center rounded-full bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300">
          <TruckIcon className="h-5 w-5" />
        </span>
        {t('atm.myCrew.title')}
      </h2>
      <div className="mt-4 grid gap-5" data-my-crew="true">
        {days.map((day) => (
          <section key={day.date} data-my-crew-day={day.date} data-my-crew-state={day.state}>
            <h3 className="flex flex-wrap items-baseline gap-x-2 text-base font-bold text-slate-900 dark:text-white">
              {day.date < today ? t('atm.myCrew.lastNight') : crewNearDay(day.date, today, t)}
              <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                {crewDayWords(day.date, locale)}
              </span>
            </h3>
            {day.state === 'out' ? (
              <ul className="mt-2 grid gap-3">
                {day.rows.map((row) => (
                  <Row
                    key={`${row.shift}|${row.vehicle?.vehicleCode ?? ''}`}
                    row={row}
                    locale={locale}
                  />
                ))}
              </ul>
            ) : (
              <p className="mt-2 rounded-xl bg-slate-50 px-3.5 py-3 text-[15px] leading-6 text-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
                {day.state === 'off'
                  ? t('atm.myCrew.off')
                  : day.dueAt !== null && new Date(day.dueAt) > now
                    ? t('atm.myCrew.waiting', { when: crewWhenWords(day.dueAt, now, locale, t) })
                    : t('atm.myCrew.notYet')}
              </p>
            )}
          </section>
        ))}
      </div>
    </Card>
  );
};

const Row = ({ row, locale }: { row: MyAtmCrewRowDto; locale: Locale }): JSX.Element => {
  const t = useT();
  const van = row.vehicle === null ? null : vanName(row.vehicle);
  const model = row.vehicle?.uncoded?.typeName ?? null;
  // The names below are of the row's own crew, then Fleet's driver of the van.
  const crew = [
    ...row.seats.map((seat) => ({
      key: seat.slot as string,
      place: t(`atm.crew.columns.${seat.slot}`),
      name: seat.fullNameAr,
      self: seat.self,
    })),
    ...row.drivers.map((name) => ({
      key: `driver|${name}`,
      place: t('atm.myCrew.driver'),
      name,
      self: false,
    })),
  ];
  const place = [row.sector === null ? null : row.sector[locale] || row.sector.ar, row.direction]
    .filter((part) => part !== null && part !== '')
    .join(' — ');
  return (
    <li
      data-my-crew-row={row.shift}
      className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-2.5 py-1 text-sm font-bold text-sky-900 dark:bg-sky-400/10 dark:text-sky-100">
          {row.shift !== 'evening' && <SunIcon className="h-4 w-4" />}
          {row.shift !== 'morning' && <MoonIcon className="h-4 w-4" />}
          {t(`atm.crew.shift.${row.shift}`)}
        </span>
        {row.plannedTime !== null && (
          <span className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatTime12(row.plannedTime, locale)}
          </span>
        )}
        {row.type !== null && (
          <span className="ms-auto text-sm font-semibold text-slate-600 dark:text-slate-300">
            {row.type[locale] || row.type.ar}
          </span>
        )}
      </div>
      <p className="mt-2.5 text-lg font-bold leading-7 text-slate-900 dark:text-white">
        {van === null ? (
          <span className="text-base text-slate-600 dark:text-slate-300">
            {t('atm.myCrew.noVan')}
          </span>
        ) : (
          <>
            {t('atm.crew.columns.vehicle')} <bdi>{van}</bdi>
            {model !== null && (
              <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                {' '}
                · {model[locale] || model.ar}
              </span>
            )}
          </>
        )}
      </p>
      {place !== '' && (
        <p className="text-[15px] font-semibold leading-6 text-slate-700 dark:text-slate-200">
          {place}
        </p>
      )}
      <dl className="mt-3 grid gap-1.5 border-t border-slate-100 pt-3 text-[15px] leading-6 dark:border-slate-800">
        {crew.map((one) => (
          <div key={one.key} className="flex gap-3">
            <dt className="w-20 shrink-0 text-slate-500 dark:text-slate-400">{one.place}</dt>
            <dd
              className={cn(
                'min-w-0 break-words text-slate-900 dark:text-slate-100',
                one.self ? 'font-bold' : 'font-medium',
              )}
            >
              {one.name}
              {one.self && ` (${t('atm.myCrew.you')})`}
            </dd>
          </div>
        ))}
      </dl>
    </li>
  );
};

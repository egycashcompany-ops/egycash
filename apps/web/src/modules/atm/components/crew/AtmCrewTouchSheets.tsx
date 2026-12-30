// The lists a card of the ATM crew screens opens on a phone and a tablet (docs/12-planning/atm-crew-
// board.md §23): from the bottom of a phone, a window in the middle of a tablet (`BottomSheet`'s
// `centred`). One tap picks and closes; nothing is written before «حفظ», and «تراجع» takes each pick
// back. Every list is the table's own — the same people, lines, types and vans, by the same rules.
import { useState, type ReactNode } from 'react';
import { OPERATIONS_DIRECTION_MAX_LENGTH, type OperationsCrewMemberDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { cn } from '../../../../shared/lib/cn';
import { formatNumber } from '../../../../shared/lib/format';
import {
  CheckIcon,
  CloseIcon,
  MoonIcon,
  SearchIcon,
  SunIcon,
  SwapIcon,
  TagIcon,
  TrashIcon,
  TruckIcon,
} from '../../../../shared/ui/icons';
import { NUM } from '../../../fleet/components/FuelCardBoard';
import { BottomSheet } from '../../../fleet/components/roster/RosterBottomSheet';
import { AWAY_BADGE } from '../../../operations/components/CrewPlanChip';
import { NoCodeTag } from '../../../operations/components/CrewVehiclePicker';
import { scopedKey, useCrewPlanScope } from '../../../operations/components/crew-plan-scope';
import {
  NoColourSwatch,
  SHIFT_TYPE_TONE,
  ShiftTypeDot,
  shiftTypeName,
} from '../../../operations/components/shift-type-look';
import {
  PLAN_POOLS,
  awayOf,
  crewNickname,
  crewSearchTexts,
  shiftTypeChoices,
  type CrewSlot,
  type PlanPool,
} from '../../../operations/lib/crew-plan';
import { PICK_SECTIONS } from '../../../operations/lib/crew-picker';
import { searchVehicleChoices } from '../../../operations/lib/crew-vehicles';
import { directionItems, directionTooLong } from '../../../operations/lib/direction-pick';
import { PALETTE, rowColourChoices } from '../../../operations/lib/type-colours';
import { directionUnder, heldLineId, lineGroups } from '../../lib/atm-crew-lines';
import { ATM_SLOT_OF, type AtmPlanRow } from '../../lib/atm-crew-plan';
import { TOUCH_TIMES, matchesTouchSearch, touchLineGroups } from '../../lib/atm-crew-touch';
import { ShiftIcons } from './AtmCrewTouchCard';
import { RESERVE_LOOK } from './atm-crew-look';
import { type AtmCrewTouchModel, type TouchSheet } from './atm-crew-touch-model';
import { sectorName } from './SectorPicker';

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500';
/** One choice of a list: a line of 54px, the whole of it the target. */
const OPTION = cn(
  'flex min-h-[54px] w-full items-center gap-3 rounded-xl border px-3.5 py-2 text-start text-[16px] font-bold leading-6 transition-colors disabled:cursor-not-allowed disabled:opacity-55',
  FOCUS,
);
const PLAIN =
  'border-slate-200 bg-white text-slate-900 active:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50 dark:active:bg-slate-800';
const CHOSEN =
  'border-brand-500 bg-brand-50 text-brand-900 dark:border-brand-400 dark:bg-brand-500/20 dark:text-brand-50';
const TAKE_OFF =
  'border-rose-300 bg-white text-rose-700 active:bg-rose-50 dark:border-rose-500/50 dark:bg-slate-900 dark:text-rose-300 dark:active:bg-rose-500/10';
const HEADING = 'px-1 pt-3 text-[14px] font-bold leading-5 text-slate-600 dark:text-slate-300';
const NOTE = 'px-1 py-4 text-center text-[15px] font-semibold text-slate-600 dark:text-slate-300';

const ROLE_DOT = {
  leader: 'bg-emerald-600 dark:bg-emerald-500',
  specialist: 'bg-rose-600 dark:bg-rose-500',
  reserve: RESERVE_LOOK.dot,
} as const;

/** The search over a list — 16px words: smaller, and a phone zooms the page in as it is pressed. */
export const TouchSearch = ({
  value,
  label,
  hint = label,
  onChange,
  mark,
}: {
  value: string;
  label: string;
  /** Shorter words inside the box, where the whole label would be cut on a phone. */
  hint?: string;
  onChange: (text: string) => void;
  mark: string;
}): JSX.Element => (
  <div className="relative">
    <SearchIcon className="pointer-events-none absolute start-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
    <input
      type="search"
      aria-label={label}
      placeholder={hint}
      autoComplete="off"
      enterKeyHint="search"
      value={value}
      data-touch-search={mark}
      onChange={(event) => onChange(event.target.value)}
      className={cn(
        'h-12 w-full rounded-xl border border-slate-300 bg-white pe-3 ps-11 text-[16px] font-semibold text-slate-900 placeholder:font-medium placeholder:text-slate-500 dark:border-slate-600 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-400',
        FOCUS,
      )}
    />
  </div>
);

const Sheet = ({
  name,
  title,
  subtitle,
  search,
  onClose,
  children,
}: {
  name: string;
  title: string;
  subtitle?: string;
  search?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}): JSX.Element | null => (
  <BottomSheet
    open
    centred
    tall={search !== undefined}
    name={`atm-crew-${name}`}
    title={title}
    subtitle={subtitle}
    toolbar={search}
    onClose={onClose}
  >
    <div className="grid content-start gap-2 px-4 pb-5 pt-2">{children}</div>
  </BottomSheet>
);

/**
 * One person of a list: his role's colour, his name, code and nickname (§27), and where he sits or why
 * he is away.
 * `role` — said beside the code where the list holds more than one.
 */
const PersonOption = ({
  m,
  member,
  disabled,
  chosen = false,
  sayRole = false,
  long = false,
  onPick,
}: {
  m: AtmCrewTouchModel;
  member: OperationsCrewMemberDto;
  disabled: boolean;
  chosen?: boolean;
  sayRole?: boolean;
  /** The slot he sits in beside his van. */
  long?: boolean;
  onPick: () => void;
}): JSX.Element => {
  const t = useT();
  const role = m.roleOf(member.employeeId);
  const nickname = crewNickname(member);
  const away = awayOf(member);
  const placed = m.placedAt(member.employeeId);
  const words = (
    <>
      <span aria-hidden className={cn('h-3 w-3 shrink-0 rounded-full', ROLE_DOT[role])} />
      <span className="min-w-0 flex-1">
        <span className="block break-words">{member.fullNameAr}</span>
        <span className="block text-[13px] font-semibold leading-4 text-slate-500 dark:text-slate-400">
          <bdi dir="ltr" className={NUM}>
            {member.code}
          </bdi>
          {nickname !== null && ` · ${nickname}`}
          {sayRole && ` · ${t(`atm.crewRoles.role.${role}`)}`}
        </span>
      </span>
      {away !== null ? (
        <span className={cn('shrink-0 rounded-md px-2 py-0.5 text-[13px]', AWAY_BADGE[away])}>
          {t(`operations.crewPlan.away.${away}`)}
        </span>
      ) : (
        placed !== null && (
          <span className="max-w-[45%] shrink-0 break-words text-end text-[13px] font-semibold leading-4 text-slate-600 dark:text-slate-300">
            {long ? placed.long : placed.short}
          </span>
        )
      )}
    </>
  );
  // Nothing to plan here: a list to read, not one of choices all closed.
  return m.canPlan ? (
    <button
      type="button"
      data-touch-person={member.employeeId}
      aria-pressed={chosen}
      disabled={disabled}
      onClick={onPick}
      className={cn(OPTION, chosen ? CHOSEN : PLAIN)}
    >
      {words}
    </button>
  ) : (
    <div data-touch-person={member.employeeId} className={cn(OPTION, PLAIN)}>
      {words}
    </div>
  );
};

/** A slot's list: whoever sits there to take off, then who may take his place. */
const SeatSheet = ({
  m,
  row,
  slot,
  onClose,
}: {
  m: AtmCrewTouchModel;
  row: AtmPlanRow;
  slot: CrewSlot;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const scope = useCrewPlanScope();
  const [search, setSearch] = useState('');
  const seated = m.seatOf(row, slot);
  const options = m.picksFor(row.key, slot, search);
  return (
    <Sheet
      name="seat"
      title={t(`atm.crew.columns.${ATM_SLOT_OF[slot]}`)}
      subtitle={m.labelOf(row)}
      onClose={onClose}
      search={
        <TouchSearch
          mark="people"
          label={t('atm.crew.pools.search')}
          value={search}
          onChange={setSearch}
        />
      }
    >
      {seated !== null && (
        <button
          type="button"
          data-touch-take-off={seated.employeeId}
          onClick={() => {
            m.unseat(row.key, seated.employeeId);
            onClose();
          }}
          className={cn(OPTION, TAKE_OFF)}
        >
          <CloseIcon className="h-5 w-5 shrink-0" />
          {t('atm.crew.touch.takeOff', { name: seated.name })}
        </button>
      )}
      {options.length === 0 && (
        <p className={NOTE}>
          {t(
            search.trim() === ''
              ? scopedKey(
                  scope,
                  `operations.crewPlan.pools.empty.${slot === 'captain' ? 'captains' : 'specialists'}`,
                )
              : 'operations.crewPlan.pools.noMatch',
          )}
        </p>
      )}
      {options.length === 0 && m.rolesHint}
      {PICK_SECTIONS.map((section) => {
        const part = options.filter((option) => option.section === section);
        if (part.length === 0) return null;
        return (
          <section key={section} className="grid gap-2" data-touch-section={section}>
            <h3 className={HEADING}>
              {t(
                section === 'seated'
                  ? 'atm.crew.touch.seated'
                  : `operations.crewPlan.picker.section.${section}`,
              )}
            </h3>
            {part.map(({ member, pickable }) => (
              <PersonOption
                key={member.employeeId}
                m={m}
                member={member}
                disabled={!pickable}
                sayRole={slot === 'captain'}
                long
                onPick={() => {
                  m.seat(row.key, slot, member.employeeId);
                  onClose();
                }}
              />
            ))}
          </section>
        );
      })}
    </Sheet>
  );
};

/**
 * The branch's people by pool, the free first — the tablet's side panel and the phone's sheet. A tap
 * takes somebody in hand; the empty seats he fits then say «ضع … هنا».
 */
export const TouchPeople = ({
  m,
  search,
  onPicked,
}: {
  m: AtmCrewTouchModel;
  search: string;
  onPicked?: () => void;
}): JSX.Element => {
  const t = useT();
  const scope = useCrewPlanScope();
  const list = (members: readonly OperationsCrewMemberDto[]): JSX.Element[] =>
    members.map((member) => (
      <PersonOption
        key={member.employeeId}
        m={m}
        member={member}
        disabled={awayOf(member) !== null}
        chosen={m.picked?.employeeId === member.employeeId}
        onPick={() => {
          m.onPick(member.employeeId);
          onPicked?.();
        }}
      />
    ));
  const group = (pool: PlanPool): JSX.Element => {
    const { listed, reserves, free } = m.poolOf(pool, search);
    const none = listed.length === 0 && reserves.listed.length === 0;
    return (
      <section key={pool} className="grid gap-2" data-touch-pool={pool}>
        <h3 className={HEADING}>
          {t(scopedKey(scope, `operations.crewPlan.pools.${pool}`))} ·{' '}
          {m.ready
            ? t('operations.crewPlan.pools.free', { count: formatNumber(free, m.locale) })
            : '…'}
        </h3>
        {none && m.ready && (
          <p className={NOTE}>
            {t(
              search.trim() === ''
                ? scopedKey(scope, `operations.crewPlan.pools.empty.${pool}`)
                : 'operations.crewPlan.pools.noMatch',
            )}
          </p>
        )}
        {list(listed)}
        {reserves.listed.length > 0 && (
          <h4 className={HEADING}>
            {t('atm.crew.pools.reserves', { count: formatNumber(reserves.total, m.locale) })}
          </h4>
        )}
        {list(reserves.listed)}
      </section>
    );
  };
  return (
    <>
      {m.rolesHint}
      {PLAN_POOLS.map(group)}
    </>
  );
};

const PeopleSheet = ({
  m,
  onClose,
}: {
  m: AtmCrewTouchModel;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const [search, setSearch] = useState('');
  return (
    <Sheet
      name="people"
      title={t('atm.crew.touch.available')}
      onClose={onClose}
      search={
        <TouchSearch
          mark="people"
          label={t('atm.crew.pools.search')}
          value={search}
          onChange={setSearch}
        />
      }
    >
      <TouchPeople m={m} search={search} onPicked={onClose} />
    </Sheet>
  );
};

/**
 * «القطاع والخط» in one pick: the lines under their sectors, a line setting its sector with it. A row
 * whose sector has no line (or a branch with none) takes an area or a direction typed by hand, as the
 * table's box does (CL-6).
 */
const LineSheet = ({
  m,
  row,
  onClose,
}: {
  m: AtmCrewTouchModel;
  row: AtmPlanRow;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const [search, setSearch] = useState('');
  const { sectors, locale } = m;
  const groups = touchLineGroups(sectors, row.sectorId, search);
  const byHand = lineGroups(sectors, row.sectorId) === null;
  const held = heldLineId(sectors, row);
  const kept = m.keptOf(row);
  const tooLong = byHand ? directionTooLong(search, m.directions) : null;
  const directions = byHand
    ? directionItems(search, m.directions).filter((item) => item.kind !== 'add')
    : [];
  const pick = (fields: Pick<AtmPlanRow, 'sectorId' | 'direction'>, stay = false): void => {
    if (fields.sectorId !== row.sectorId) m.patch(row.key, fields);
    else if (fields.direction !== row.direction) m.patch(row.key, { direction: fields.direction });
    if (!stay) onClose();
  };
  const searchLabel = byHand ? t('operations.crewPlan.direction.empty') : t('atm.crew.line.search');
  return (
    <Sheet
      name="line"
      title={t('atm.crew.touch.line')}
      subtitle={m.labelOf(row)}
      onClose={onClose}
      search={<TouchSearch mark="line" label={searchLabel} value={search} onChange={setSearch} />}
    >
      {kept === 'notALine' && row.direction !== null && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-[14px] font-semibold text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">
          {t('atm.crew.line.notALine', { name: row.direction })}
        </p>
      )}
      {(row.sectorId !== null || row.direction !== null) && search.trim() === '' && (
        <button
          type="button"
          data-touch-line-clear="true"
          onClick={() => pick({ sectorId: null, direction: null })}
          className={cn(OPTION, TAKE_OFF)}
        >
          <CloseIcon className="h-5 w-5 shrink-0" />
          {t('atm.crew.touch.clearLine')}
        </button>
      )}
      {byHand && row.sectorId !== null && row.direction !== null && search.trim() === '' && (
        <button
          type="button"
          data-touch-direction="clear"
          onClick={() => pick({ sectorId: row.sectorId, direction: null })}
          className={cn(OPTION, TAKE_OFF)}
        >
          <CloseIcon className="h-5 w-5 shrink-0" />
          {t('operations.crewPlan.direction.clear')}
        </button>
      )}
      {tooLong !== null && (
        <p className={NOTE}>
          {t('operations.crewPlan.direction.tooLong', {
            count: formatNumber(tooLong, locale),
            max: formatNumber(OPERATIONS_DIRECTION_MAX_LENGTH, locale),
          })}
        </p>
      )}
      {directions.length > 0 && (
        <section className="grid gap-2" data-touch-directions="true">
          <h3 className={HEADING}>{t('atm.crew.columns.direction')}</h3>
          {directions.map((item) => (
            <button
              key={`${item.kind}:${item.direction}`}
              type="button"
              aria-pressed={item.direction === row.direction}
              data-touch-direction={item.kind}
              onClick={() => pick({ sectorId: row.sectorId, direction: item.direction })}
              className={cn(OPTION, item.direction === row.direction ? CHOSEN : PLAIN)}
            >
              <span className="min-w-0 flex-1 break-words">
                {item.kind === 'typed'
                  ? t('operations.crewPlan.direction.useTyped', { text: item.direction })
                  : item.direction}
              </span>
            </button>
          ))}
        </section>
      )}
      {groups.length === 0 && directions.length === 0 && tooLong === null && (
        <p className={NOTE}>
          {t(search.trim() === '' ? 'atm.crew.sector.empty' : 'atm.crew.line.noMatch')}
        </p>
      )}
      {groups.map(({ sector, lines }) => {
        const name = sector.isActive
          ? sectorName(sector, locale)
          : t('atm.crew.sector.archived', { name: sectorName(sector, locale) });
        const alone = row.sectorId === sector.id && row.direction === null;
        // A sector without lines leaves the row's direction to be said next, in the same sheet.
        const bySector = (): void =>
          sector.lines.length === 0
            ? pick(
                { sectorId: sector.id, direction: directionUnder(sectors, row, sector.id) },
                true,
              )
            : pick({ sectorId: sector.id, direction: null });
        if (lines.length === 0) {
          return (
            <button
              key={sector.id}
              type="button"
              aria-pressed={row.sectorId === sector.id}
              data-touch-sector={sector.id}
              onClick={bySector}
              className={cn(OPTION, row.sectorId === sector.id ? CHOSEN : PLAIN)}
            >
              <span className="min-w-0 flex-1 break-words">{name}</span>
              {row.sectorId === sector.id && <CheckIcon className="h-5 w-5 shrink-0" />}
            </button>
          );
        }
        return (
          <section key={sector.id} className="grid gap-2" data-touch-line-group={sector.id}>
            <div className="flex items-center gap-2 pt-1">
              <h3 className={cn(HEADING, 'min-w-0 flex-1 break-words !pt-0')}>{name}</h3>
              <button
                type="button"
                aria-pressed={alone}
                aria-label={`${t('atm.crew.touch.sectorOnly')} — ${name}`}
                data-touch-sector={sector.id}
                onClick={bySector}
                className={cn(
                  'min-h-11 shrink-0 rounded-xl px-3 text-[14px] font-bold text-brand-700 active:bg-brand-50 dark:text-brand-200 dark:active:bg-brand-500/15',
                  alone && 'bg-brand-50 dark:bg-brand-500/20',
                  FOCUS,
                )}
              >
                {t('atm.crew.touch.sectorOnly')}
              </button>
            </div>
            {lines.map((line) => (
              <button
                key={line.id}
                type="button"
                aria-pressed={line.id === held}
                data-touch-line-option={line.id}
                onClick={() => pick({ sectorId: sector.id, direction: line.name })}
                className={cn(OPTION, line.id === held ? CHOSEN : PLAIN)}
              >
                <span className="min-w-0 flex-1 break-words">{line.name}</span>
                {line.id === held && <CheckIcon className="h-5 w-5 shrink-0" />}
              </button>
            ))}
          </section>
        );
      })}
    </Sheet>
  );
};

/** The half hours, one tap each; any other minute in the phone's own time box above them. */
const TimeSheet = ({
  m,
  row,
  onClose,
}: {
  m: AtmCrewTouchModel;
  row: AtmPlanRow;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const set = (plannedTime: string | null): void => {
    if (plannedTime !== row.plannedTime) m.patch(row.key, { plannedTime });
  };
  const done = (): void => {
    m.settleTime();
    onClose();
  };
  return (
    <Sheet name="time" title={t('atm.crew.columns.time')} subtitle={m.labelOf(row)} onClose={done}>
      <label className="flex min-h-[54px] items-center gap-3 rounded-xl border border-slate-200 px-3.5 text-[15px] font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200">
        <span className="min-w-0 flex-1">{t('atm.crew.touch.exactTime')}</span>
        <input
          type="time"
          dir="ltr"
          value={row.plannedTime ?? ''}
          data-touch-exact-time="true"
          onChange={(event) => set(event.target.value === '' ? null : event.target.value)}
          className={cn(
            NUM,
            'h-11 rounded-lg border border-slate-300 bg-white px-2 text-[16px] font-bold text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-white dark:[color-scheme:dark]',
            FOCUS,
          )}
        />
      </label>
      {row.plannedTime !== null && (
        <button
          type="button"
          data-touch-time-clear="true"
          onClick={() => {
            set(null);
            done();
          }}
          className={cn(OPTION, TAKE_OFF, 'justify-center')}
        >
          {t('operations.crewPlan.time.clear')}
        </button>
      )}
      <div className="grid grid-cols-4 gap-2">
        {TOUCH_TIMES.map((time) => (
          <button
            key={time}
            type="button"
            aria-pressed={time === row.plannedTime}
            data-touch-time={time}
            onClick={() => {
              set(time);
              done();
            }}
            className={cn(
              OPTION,
              NUM,
              'justify-center !px-0',
              time === row.plannedTime ? CHOSEN : PLAIN,
            )}
          >
            {time}
          </button>
        ))}
      </div>
    </Sheet>
  );
};

const TypeSheet = ({
  m,
  row,
  onClose,
}: {
  m: AtmCrewTouchModel;
  row: AtmPlanRow;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const types = shiftTypeChoices(m.shiftTypes, row.shiftTypeId);
  const pick = (shiftTypeId: string | null): void => {
    if (shiftTypeId !== row.shiftTypeId) m.patch(row.key, { shiftTypeId });
    onClose();
  };
  return (
    <Sheet
      name="type"
      title={t('atm.crew.columns.type')}
      subtitle={m.labelOf(row)}
      onClose={onClose}
    >
      {types.length === 0 && <p className={NOTE}>{t('operations.crewPlan.type.empty')}</p>}
      {types.map((type) => (
        <button
          key={type.id}
          type="button"
          aria-pressed={type.id === row.shiftTypeId}
          data-touch-type={type.id}
          onClick={() => pick(type.id)}
          className={cn(OPTION, type.id === row.shiftTypeId ? CHOSEN : PLAIN)}
        >
          <ShiftTypeDot colour={type.colour} />
          <span className="min-w-0 flex-1 break-words">
            {shiftTypeName(type, m.locale)}
            {!type.isActive && ` (${t('operations.crewPlan.type.archived')})`}
          </span>
          {type.id === row.shiftTypeId && <CheckIcon className="h-5 w-5 shrink-0" />}
        </button>
      ))}
      <button
        type="button"
        aria-pressed={row.shiftTypeId === null}
        data-touch-type="none"
        onClick={() => pick(null)}
        className={cn(OPTION, row.shiftTypeId === null ? CHOSEN : PLAIN)}
      >
        {t('operations.crewPlan.type.clear')}
      </button>
    </Sheet>
  );
};

/** ⋮ — what the table puts in the row's own buttons: the swap, the evening row, the shift, the colour, the bin. */
const MenuSheet = ({
  m,
  row,
  onOpen,
  onClose,
}: {
  m: AtmCrewTouchModel;
  row: AtmPlanRow;
  onOpen: (sheet: TouchSheet) => void;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const { key } = row;
  const bin = m.binOf(row);
  const colour = m.colourOf(row);
  const addable = m.addable(row);
  const item = (
    act: string,
    icon: ReactNode,
    words: string,
    onPress: () => void,
    more: { value?: ReactNode; bad?: boolean; disabled?: boolean } = {},
  ): JSX.Element => (
    <button
      type="button"
      data-touch-act={act}
      disabled={more.disabled}
      onClick={onPress}
      className={cn(OPTION, more.bad === true ? TAKE_OFF : PLAIN)}
    >
      <span className="shrink-0" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1 break-words">{words}</span>
      {more.value !== undefined && (
        <span className="flex shrink-0 items-center gap-1.5 text-[14px] font-semibold text-slate-600 dark:text-slate-300">
          {more.value}
        </span>
      )}
    </button>
  );
  return (
    <Sheet name="menu" title={m.labelOf(row)} onClose={onClose}>
      {item('swap', <SwapIcon className="h-5 w-5" />, t('operations.crewPlan.swap.open'), () =>
        onOpen({ kind: 'swap', key }),
      )}
      {addable !== null &&
        item(
          addable,
          addable === 'evening' ? (
            <MoonIcon className="h-5 w-5" />
          ) : (
            <SunIcon className="h-5 w-5" />
          ),
          t(addable === 'evening' ? 'atm.crew.touch.addEvening' : 'atm.crew.touch.addMorning'),
          () => {
            m.addOther(row);
            onClose();
          },
        )}
      {m.shiftsOf(row).length > 0 &&
        item(
          'shift',
          <ShiftIcons shift={row.shift} />,
          t('atm.crew.shift.change'),
          () => onOpen({ kind: 'shift', key }),
          { value: t(`atm.crew.shift.${row.shift}`) },
        )}
      {item(
        'colour',
        <TagIcon className="h-5 w-5" />,
        t('operations.crewPlan.colour.open'),
        () => onOpen({ kind: 'colour', key }),
        {
          value:
            colour === null ? (
              t('operations.crewPlan.colour.none')
            ) : (
              <>
                <span
                  aria-hidden
                  className={cn('h-4 w-4 rounded-full', SHIFT_TYPE_TONE[colour].dot)}
                />
                {t(`operations.catalogs.shiftType.colours.${colour}`)}
              </>
            ),
        },
      )}
      {item(
        'discard',
        <TrashIcon className="h-5 w-5" />,
        bin.label,
        () => {
          m.discard(row);
          onClose();
        },
        { bad: true, disabled: bin.disabled },
      )}
    </Sheet>
  );
};

const ShiftSheet = ({
  m,
  row,
  onClose,
}: {
  m: AtmCrewTouchModel;
  row: AtmPlanRow;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  return (
    <Sheet
      name="shift"
      title={t('atm.crew.shift.change')}
      subtitle={m.labelOf(row)}
      onClose={onClose}
    >
      {m.shiftsOf(row).map(({ shift, held }) => (
        <button
          key={shift}
          type="button"
          aria-pressed={shift === row.shift}
          data-touch-shift-option={shift}
          disabled={held}
          onClick={() => {
            if (shift !== row.shift) m.changeShift(row, shift);
            onClose();
          }}
          className={cn(OPTION, shift === row.shift ? CHOSEN : PLAIN)}
        >
          <ShiftIcons shift={shift} />
          <span className="min-w-0 flex-1">
            <span className="block">{t(`atm.crew.shift.${shift}`)}</span>
            <span className="block text-[13.5px] font-semibold leading-5 text-slate-600 dark:text-slate-300">
              {held
                ? t('atm.crew.shift.eveningExists')
                : (shift === 'both' ? (['morning', 'evening'] as const) : [shift])
                    .map((one) => t(`atm.crew.shift.window.${one}`))
                    .join(' · ')}
            </span>
          </span>
        </button>
      ))}
    </Sheet>
  );
};

const ColourSheet = ({
  m,
  row,
  onClose,
}: {
  m: AtmCrewTouchModel;
  row: AtmPlanRow;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const shown = m.colourOf(row);
  return (
    <Sheet
      name="colour"
      title={t('operations.crewPlan.colour.open')}
      subtitle={m.labelOf(row)}
      onClose={onClose}
    >
      <button
        type="button"
        aria-pressed={shown === null}
        data-touch-colour="none"
        onClick={() => {
          if (shown !== null) m.recolour(row.key, null);
          onClose();
        }}
        className={cn(OPTION, shown === null ? CHOSEN : PLAIN)}
      >
        <NoColourSwatch size="md" />
        {t('operations.crewPlan.colour.none')}
      </button>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(3.25rem,1fr))] gap-2 pt-1">
        {rowColourChoices(PALETTE, row.rowColour).map(({ colour }) => {
          const name = t(`operations.catalogs.shiftType.colours.${colour}`);
          return (
            <button
              key={colour}
              type="button"
              aria-pressed={colour === shown}
              aria-label={name}
              data-touch-colour={colour}
              onClick={() => {
                if (colour !== shown) m.recolour(row.key, colour);
                onClose();
              }}
              className={cn(
                'flex h-[3.25rem] items-center justify-center rounded-xl border',
                FOCUS,
                colour === shown ? CHOSEN : PLAIN,
              )}
            >
              <span
                aria-hidden
                className={cn('h-8 w-8 rounded-full', SHIFT_TYPE_TONE[colour].dot)}
              />
            </button>
          );
        })}
      </div>
    </Sheet>
  );
};

/**
 * «تبديل مع سيارة أخرى» in two taps: everything of the two rows, or the crew alone, exchanged at once
 * with a row of the same shift (DA-12). Moving one way, or parts, is the table's window, one tap more.
 */
const SwapSheet = ({
  m,
  row,
  onClose,
  onLeave,
}: {
  m: AtmCrewTouchModel;
  row: AtmPlanRow;
  onClose: () => void;
  /** Closed for the window: the focus is its. */
  onLeave: () => void;
}): JSX.Element => {
  const t = useT();
  const [search, setSearch] = useState('');
  const [what, setWhat] = useState<'all' | 'crew'>('all');
  const others = m.rows.filter((one) => one.key !== row.key && one.shift === row.shift);
  const peopleOf = (one: AtmPlanRow): OperationsCrewMemberDto[] =>
    Object.values(one.slots).flatMap((ids) => ids.map((id) => m.memberOf(id)));
  const listed = others.filter((one) =>
    matchesTouchSearch(
      [m.vanOf(one), one.direction, ...peopleOf(one).flatMap(crewSearchTexts)],
      search,
    ),
  );
  return (
    <Sheet
      name="swap"
      title={t('atm.crew.touch.swapWith', { van: m.labelOf(row) })}
      onClose={onClose}
      search={
        <div className="space-y-2.5">
          <div
            role="group"
            aria-label={t('atm.crew.touch.swapParts')}
            className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"
          >
            {(['all', 'crew'] as const).map((one) => (
              <button
                key={one}
                type="button"
                aria-pressed={one === what}
                data-touch-swap-what={one}
                onClick={() => setWhat(one)}
                className={cn(
                  'min-h-11 rounded-lg text-[15px] font-bold',
                  FOCUS,
                  one === what
                    ? 'bg-white text-brand-800 shadow-sm dark:bg-slate-950 dark:text-brand-100'
                    : 'text-slate-600 dark:text-slate-300',
                )}
              >
                {t(`operations.crewPlan.swap.quick.${one}`)}
              </button>
            ))}
          </div>
          <TouchSearch
            mark="swap"
            label={t('atm.crew.touch.search')}
            hint={t('atm.crew.touch.searchHint')}
            value={search}
            onChange={setSearch}
          />
        </div>
      }
    >
      {listed.length === 0 && (
        <p className={NOTE}>
          {t(others.length === 0 ? 'atm.crew.touch.swapNone' : 'atm.crew.touch.noMatch')}
        </p>
      )}
      {listed.map((one) => (
        <button
          key={one.key}
          type="button"
          data-touch-swap-with={one.key}
          onClick={() => {
            m.swap(row.key, one.key, what);
            onClose();
          }}
          className={cn(OPTION, PLAIN)}
        >
          <bdi className={cn(NUM, 'shrink-0 font-black')}>{m.vanOf(one)}</bdi>
          <span className="min-w-0 flex-1 text-[14px] font-semibold leading-5 text-slate-600 dark:text-slate-300">
            <span className="block break-words">{one.direction ?? '—'}</span>
            <span className="block break-words">
              {peopleOf(one)
                .map((member) => member.fullNameAr)
                .join('، ')}
            </span>
          </span>
        </button>
      ))}
      <button
        type="button"
        data-touch-swap-window="true"
        onClick={() => {
          onLeave();
          m.openSwapWindow(row.key);
        }}
        className={cn(OPTION, PLAIN, 'justify-center text-brand-700 dark:text-brand-200')}
      >
        {t('atm.crew.touch.swapParts')}
      </button>
    </Sheet>
  );
};

/** A row without a van: the branch's vans free for its shift. */
const VanSheet = ({
  m,
  row,
  onClose,
}: {
  m: AtmCrewTouchModel;
  row: AtmPlanRow;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const [search, setSearch] = useState('');
  const vans = searchVehicleChoices(m.vansFor(row.key), search);
  return (
    <Sheet
      name="van"
      title={t('atm.crew.vehicles.title')}
      subtitle={t('atm.crew.vehicles.subtitle')}
      onClose={onClose}
      search={
        <TouchSearch
          mark="van"
          label={t('atm.crew.vehicles.search')}
          value={search}
          onChange={setSearch}
        />
      }
    >
      {vans.length === 0 && (
        <p className={NOTE}>
          {t(
            search.trim() === ''
              ? 'atm.crew.vehicles.none'
              : 'operations.crewPlan.vehicles.noMatch',
          )}
        </p>
      )}
      {vans.map((van) => {
        const drivers = van.drivers.flatMap((driver) => driver.fullNameAr ?? []);
        return (
          <button
            key={van.vehicleId}
            type="button"
            data-touch-van-option={van.vehicleId}
            disabled={!van.pickable}
            onClick={() => {
              m.giveVan(row, van);
              onClose();
            }}
            className={cn(OPTION, PLAIN)}
          >
            <TruckIcon className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <bdi className={cn(van.uncoded === null && NUM)}>
                  {van.uncoded?.plateNumber ?? van.vehicleCode}
                </bdi>
                {van.uncoded !== null && <NoCodeTag />}
              </span>
              {drivers.length > 0 && (
                <span className="block break-words text-[13px] font-semibold leading-5 text-slate-600 dark:text-slate-300">
                  {drivers.join('، ')}
                </span>
              )}
            </span>
            {van.inWorkshop && (
              <span className="shrink-0 rounded-md bg-rose-50 px-2 py-0.5 text-[13px] text-rose-800 dark:bg-rose-500/15 dark:text-rose-200">
                {t('operations.crewPlan.vehicles.inWorkshop')}
              </span>
            )}
          </button>
        );
      })}
      {m.unidentifiedVehicles > 0 && (
        <p className={NOTE} data-touch-unidentified="true">
          {t('operations.crewPlan.vehicles.unidentified', {
            count: formatNumber(m.unidentifiedVehicles, m.locale),
          })}
        </p>
      )}
    </Sheet>
  );
};

/** The sheet open now, over the row as the draft holds it. */
export const TouchSheets = ({
  m,
  sheet,
  onOpen,
  onClose,
  onLeave,
}: {
  m: AtmCrewTouchModel;
  sheet: TouchSheet;
  onOpen: (sheet: TouchSheet) => void;
  onClose: () => void;
  onLeave: () => void;
}): JSX.Element | null => {
  if (sheet.kind === 'people') return <PeopleSheet m={m} onClose={onClose} />;
  const row = m.rows.find((one) => one.key === sheet.key);
  if (row === undefined) return null;
  const own = { m, row, onClose };
  switch (sheet.kind) {
    case 'seat':
      return <SeatSheet key={sheet.slot} {...own} slot={sheet.slot} />;
    case 'line':
      return <LineSheet {...own} />;
    case 'time':
      return <TimeSheet {...own} />;
    case 'type':
      return <TypeSheet {...own} />;
    case 'menu':
      return <MenuSheet {...own} onOpen={onOpen} />;
    case 'shift':
      return <ShiftSheet {...own} />;
    case 'colour':
      return <ColourSheet {...own} />;
    case 'swap':
      return <SwapSheet {...own} onLeave={onLeave} />;
    case 'van':
      return <VanSheet {...own} />;
  }
};

// «اسم الشهرة» of a leader on the maintenances and the feedings (docs/12-planning/atm-crew-board.md §27).
//
// The owner, 2026-12-30: «عاوز اضيف بعد الاسم nice name اقدر اعمل سيرش به فى التشغيلة او الصيانات او
// التغذية يعتبر فى الatm كله». A maintenance and a feeding record the leader's NAME as text, so the
// nickname is found by the name: the leader list (`GET /atm/leaders/options`) says each name's. It is
// shown beside the name where one is picked and found by the searches there — never recorded, and never
// in a table's cell, a statement or an export.
import { useMemo } from 'react';
import { type AtmLeaderOptionDto } from '@ecms/contracts';
import { cellValue } from '../../../shared/lib/column-filter';
import { useAtmLeaderOptions } from '../api/atm-queries';

/** The leader column of the four tables (`operation-sheet.ts`). */
const LEADER_COLUMN = 'leader';

/**
 * Pure: a leader's name, as a column filter knows a cell (`cellValue`), → what they are called. Two
 * people of one name show both nicknames: the name alone does not say which of them it is.
 */
export const leaderNicknames = (
  options: readonly AtmLeaderOptionDto[],
): ReadonlyMap<string, string> => {
  const byName = new Map<string, string[]>();
  for (const { name, nickname } of options) {
    // Loose on purpose: an answer from before the field holds none.
    if (nickname == null) continue;
    const key = cellValue(name);
    const known = byName.get(key) ?? [];
    if (!known.includes(nickname)) byName.set(key, [...known, nickname]);
  }
  return new Map([...byName].map(([name, known]) => [name, known.join('، ')]));
};

/**
 * Pure: a leader's name → each nickname somebody of that name is known by, one by one: what the leader
 * box takes for the name when it is typed whole (`Combobox` `optionAliases`).
 */
export const leaderAliases = (
  options: readonly AtmLeaderOptionDto[],
  name: string,
): readonly string[] =>
  options.flatMap((option) =>
    option.nickname != null && cellValue(option.name) === cellValue(name) ? [option.nickname] : [],
  );

/** Pure: a name as a picker shows it — «name — nickname», or the name alone. */
export const withNickname = (name: string, nickname: string | null | undefined): string =>
  nickname == null ? name : `${name} — ${nickname}`;

/** These tables stay open all day, and a desk with no crew permission is not told of a new nickname. */
const NOTES_REFRESH_MS = 5 * 60_000;

/**
 * What the four tables' column filters say of a leader's name (`DataTable` `columnFilters.note`). The same
 * function until the list's answer changes, so an open filter is made again only then.
 */
export const useLeaderFilterNote = (): ((key: string, value: string) => string | null) => {
  const options = useAtmLeaderOptions(true, NOTES_REFRESH_MS);
  return useMemo(() => {
    const nicknames = leaderNicknames(options.data ?? []);
    return (key, value) => (key === LEADER_COLUMN ? (nicknames.get(value) ?? null) : null);
  }, [options.data]);
};

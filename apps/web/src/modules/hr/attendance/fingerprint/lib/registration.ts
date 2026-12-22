// The page's rules, apart from its drawing.
import {
  IT_FP_FINAL_STATUSES,
  type HrFpMachineDto,
  type HrFpMachineState,
  type HrFpRequestDto,
  type HrFpTransferDto,
  type Locale,
} from '@ecms/contracts';
import { TERMINAL_ART } from '../../../../it/components/fp-props';

/** The machine's own rules for a person's ID and name. */
export const idOk = (id: string): boolean => /^[1-9][0-9]{0,8}$/.test(id);
export const nameFits = (name: string): boolean =>
  new TextEncoder().encode(name.trim()).length <= 24;

export const requestOpen = (r: Pick<HrFpRequestDto, 'status'>): boolean =>
  !IT_FP_FINAL_STATUSES.includes(r.status);

export const transferOpen = (x: Pick<HrFpTransferDto, 'status'>): boolean =>
  x.status === 'exporting' || x.status === 'importing';

/** The rendered terminal, its screen showing the machine's state. */
export const artOf = (m: { state: HrFpMachineState; busy?: boolean }): string =>
  TERMINAL_ART[
    m.state === 'ready'
      ? m.busy === true
        ? 'busy'
        : 'live'
      : m.state === 'off'
        ? 'off'
        : 'offline'
  ];

/** The lamp beside a machine's state. */
export const pillOf = (state: HrFpMachineState): 'ok' | 'off' | 'bad' =>
  state === 'ready' ? 'ok' : state === 'off' ? 'off' : 'bad';

type Placed = Pick<HrFpMachineDto, 'name' | 'branch' | 'serverName'>;

export interface BranchMachines<M extends Placed = HrFpMachineDto> {
  key: string;
  label: string;
  machines: M[];
}

/** The machines by branch, by name. A branch server not filed under a branch goes by its own name. */
export const byBranch = <M extends Placed>(
  machines: readonly M[],
  locale: Locale,
): BranchMachines<M>[] => {
  const map = new Map<string, BranchMachines<M>>();
  for (const m of machines) {
    const key = m.branch.id ?? `server:${m.serverName}`;
    const name = m.branch.name;
    const group = map.get(key) ?? {
      key,
      label: name === null ? m.serverName : name[locale] || name.en || name.ar,
      machines: [],
    };
    group.machines.push(m);
    map.set(key, group);
  }
  for (const g of map.values()) g.machines.sort((a, b) => a.name.localeCompare(b.name, locale));
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, locale));
};

// What the employees list is narrowed by besides who somebody is: what needs following up, and when
// they came or left. The names in the address live here, for the page that reads them and for the HR
// home page, whose every figure opens this list.
import {
  EMPLOYEE_ATTENTION_FILTERS,
  EMPLOYEE_EXIT_TYPES,
  EMPLOYEE_SERVICE_BANDS,
  isYmd,
  type EmployeeAttentionFilter,
  type EmployeeExitType,
  type EmployeeServiceBand,
} from '@ecms/contracts';

/** When somebody came or left, and how they left. */
export interface MovementFilters {
  /** 'YYYY-MM-DD', both days included; empty for no bound. */
  hiredFrom: string;
  hiredTo: string;
  leftFrom: string;
  leftTo: string;
  exitTypes: EmployeeExitType[];
  service: EmployeeServiceBand[];
}

export const NO_MOVEMENT: MovementFilters = {
  hiredFrom: '',
  hiredTo: '',
  leftFrom: '',
  leftTo: '',
  exitTypes: [],
  service: [],
};

/** What the address says, a stray value dropped. */
export const attentionOf = (picked: readonly string[]): EmployeeAttentionFilter[] =>
  EMPLOYEE_ATTENTION_FILTERS.filter((state) => picked.includes(state));

const day = (value: string | null): string => (value !== null && isYmd(value) ? value : '');

export const movementOf = (raw: {
  hiredFrom: string | null;
  hiredTo: string | null;
  leftFrom: string | null;
  leftTo: string | null;
  exitTypes: readonly string[];
  service: readonly string[];
}): MovementFilters => ({
  hiredFrom: day(raw.hiredFrom),
  hiredTo: day(raw.hiredTo),
  leftFrom: day(raw.leftFrom),
  leftTo: day(raw.leftTo),
  exitTypes: EMPLOYEE_EXIT_TYPES.filter((type) => raw.exitTypes.includes(type)),
  service: EMPLOYEE_SERVICE_BANDS.filter((band) => raw.service.includes(band)),
});

/** The address's words for them, each `null` where it narrows nothing. */
export const movementParams = (value: MovementFilters): Record<string, string | null> => ({
  hiredfrom: value.hiredFrom || null,
  hiredto: value.hiredTo || null,
  leftfrom: value.leftFrom || null,
  leftto: value.leftTo || null,
  exittype: value.exitTypes.join(',') || null,
  service: value.service.join(',') || null,
});

export const hasMovement = (value: MovementFilters): boolean =>
  Object.values(movementParams(value)).some((one) => one !== null);

/** What the list asks the server. */
export const movementQuery = (value: MovementFilters): Record<string, string | string[]> => ({
  ...(value.hiredFrom === '' ? {} : { joinedFrom: value.hiredFrom }),
  ...(value.hiredTo === '' ? {} : { joinedTo: value.hiredTo }),
  ...(value.leftFrom === '' ? {} : { leftFrom: value.leftFrom }),
  ...(value.leftTo === '' ? {} : { leftTo: value.leftTo }),
  ...(value.exitTypes.length === 0 ? {} : { exitType: value.exitTypes }),
  ...(value.service.length === 0 ? {} : { service: value.service }),
});

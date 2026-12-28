import { describe, expect, it } from 'vitest';
import { ListEmployeesQuerySchema } from '@ecms/contracts';
import {
  NO_MOVEMENT,
  attentionOf,
  hasMovement,
  movementOf,
  movementParams,
  movementQuery,
  type MovementFilters,
} from './follow-up-filters';

const ALL: MovementFilters = {
  hiredFrom: '2026-01-01',
  hiredTo: '2026-01-31',
  leftFrom: '2026-02-01',
  leftTo: '2026-02-28',
  exitTypes: ['resignation', 'death'],
  service: ['under3Months'],
};

const readBack = (params: Record<string, string | null>): MovementFilters =>
  movementOf({
    hiredFrom: params['hiredfrom'] ?? null,
    hiredTo: params['hiredto'] ?? null,
    leftFrom: params['leftfrom'] ?? null,
    leftTo: params['leftto'] ?? null,
    exitTypes: (params['exittype'] ?? '').split(','),
    service: (params['service'] ?? '').split(','),
  });

describe('when somebody came or left, in the address', () => {
  it('is read back as it was written', () => {
    expect(readBack(movementParams(ALL))).toEqual(ALL);
    expect(readBack(movementParams(NO_MOVEMENT))).toEqual(NO_MOVEMENT);
    expect(hasMovement(ALL)).toBe(true);
    expect(hasMovement(NO_MOVEMENT)).toBe(false);
  });

  it('drops what is no day and no choice, so a mistyped link narrows nothing', () => {
    const stray = { hiredfrom: '2026-02-31', leftto: 'soon', exittype: 'fired', service: 'ages' };
    expect(readBack(stray)).toEqual(NO_MOVEMENT);
    expect(attentionOf(['idExpired', 'late'])).toEqual(['idExpired']);
  });

  it('asks the server in the words its list takes', () => {
    expect(ListEmployeesQuerySchema.parse(movementQuery(ALL))).toMatchObject({
      joinedFrom: '2026-01-01',
      joinedTo: '2026-01-31',
      leftFrom: '2026-02-01',
      leftTo: '2026-02-28',
      exitType: ['resignation', 'death'],
      service: ['under3Months'],
    });
    expect(movementQuery(NO_MOVEMENT)).toEqual({});
  });
});

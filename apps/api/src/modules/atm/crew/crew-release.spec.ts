// The pure half of «وقت نزول التشغيلة» (docs/12-planning/atm-crew-board.md §25): whom a save tells, and
// the notices' words as the template screen will take them. The rest — the clock, the stamp, the
// telling — runs over a real database in tests/integration/atm-crew-release.spec.ts.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  AtmCrewTemplates,
  CreateNotificationTemplateSchema,
  templateContentDisagreement,
} from '@ecms/contracts';
import { type AtmCrewAssignmentDoc } from './crew-assignment.model';
import { assignmentsOf, changesOf } from './crew-release.service';
import { ATM_CREW_NOTICE_TEMPLATES } from './crew-release.templates';

const id = (n: number) => new Types.ObjectId(`64f50000000000000000${String(n).padStart(4, '0')}`);
const P = (n: number) => String(id(n));
const row = (over: Partial<AtmCrewAssignmentDoc>): AtmCrewAssignmentDoc =>
  ({
    _id: new Types.ObjectId(),
    shift: 'morning',
    vehicleId: id(900),
    sectorId: null,
    direction: null,
    plannedTime: '07:00',
    shiftTypeId: null,
    rowColour: null,
    leaderEmployeeId: null,
    specialist1EmployeeId: null,
    specialist2EmployeeId: null,
    ...over,
  }) as unknown as AtmCrewAssignmentDoc;
const told = (before: AtmCrewAssignmentDoc[], after: AtmCrewAssignmentDoc[]) =>
  changesOf(assignmentsOf(before), assignmentsOf(after));

describe('whom a save tells of a day that went out (RL-6)', () => {
  const base = { leaderEmployeeId: id(1), specialist1EmployeeId: id(2) };

  it('nobody, when it left the day as it was — nor for a colour, nor for rows made anew', () => {
    expect(told([row(base)], [row({ ...base, rowColour: 'sky' })])).toEqual({
      added: [],
      changed: [],
      removed: [],
    });
  });

  it('whoever came on or off, and not the colleague who stayed', () => {
    expect(told([row(base)], [row({ ...base, leaderEmployeeId: id(3) })])).toEqual({
      added: [P(3)],
      changed: [],
      removed: [P(1)],
    });
  });

  it.each([
    ['the van', { vehicleId: id(901) }],
    ['the shift', { shift: 'both' as const }],
    ['the time', { plannedTime: '08:00' }],
    ['the sector', { sectorId: id(800) }],
    ['the line', { direction: 'خط تجريبي' }],
    ['the type', { shiftTypeId: id(700) }],
  ])('everybody on a row, when %s changed', (_what, over) => {
    expect(told([row(base)], [row({ ...base, ...over })])).toMatchObject({
      added: [],
      changed: [P(1), P(2)],
      removed: [],
    });
  });

  it('two people who exchanged places, and somebody given a second row', () => {
    const swapped = { leaderEmployeeId: id(2), specialist1EmployeeId: id(1) };
    expect(told([row(base)], [row(swapped)]).changed.sort()).toEqual([P(1), P(2)]);
    const second = row({ shift: 'evening', specialist1EmployeeId: id(2) });
    expect(told([row(base)], [row(base), second])).toEqual({
      added: [],
      changed: [P(2)],
      removed: [],
    });
  });
});

describe('the notices’ words', () => {
  it('one template for each notice sent, each as the template screen takes it back', () => {
    expect(ATM_CREW_NOTICE_TEMPLATES.map((one) => one.key).sort()).toEqual(
      Object.values(AtmCrewTemplates).sort(),
    );
    for (const template of ATM_CREW_NOTICE_TEMPLATES) {
      expect(CreateNotificationTemplateSchema.safeParse(template).success, template.key).toBe(true);
      // An administrator may reword it or switch it off: a declared variable is said in each language.
      expect(templateContentDisagreement(template), template.key).toBeNull();
    }
  });

  it('a crew member’s names the day and nothing else (RL-9)', () => {
    for (const template of ATM_CREW_NOTICE_TEMPLATES) {
      if (template.key === AtmCrewTemplates.NotSaved) continue;
      expect(template.variables, template.key).toEqual(['date']);
    }
  });
});

// The slot rule of the two cash-transfer crew saves (`crew-roles.ts`, docs/12-planning/atm-crew-board.md
// §20) — what the code review of §20 found, pinned without a database:
//   · finding 2 — the marks are found whatever the case of an id the client sent (`objectId()` takes
//     A–F; the stored ids, and so the marks' keys, are lower case);
//   · finding 1 — the requirements' own head names the rule the saves ask (`crewMarksFitSlot`).
// Every id is invented.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ErrorCodes } from '@ecms/contracts';
import { refuseWrongSlots, type CrewMarks } from './crew-roles';

const SPEC = '64f9000000000000000000a1';
const CAPT = '64f9000000000000000000a2';
const NONE = '64f9000000000000000000a3';
const marks = new Map<string, CrewMarks>([
  [SPEC, { isCaptain: false, isSpecialist: true }],
  [CAPT, { isCaptain: true, isSpecialist: false }],
  [NONE, { isCaptain: false, isSpecialist: false }],
]);
const nobodyHeld = (): string[] => [];
const caught = (run: () => void): unknown => {
  try {
    run();
  } catch (error) {
    return error;
  }
  return null;
};

describe('refuseWrongSlots — one person whatever the case of his id', () => {
  it('takes the marked sent in capitals, each in his slot', () => {
    expect(() =>
      refuseWrongSlots(
        [
          {
            captainEmployeeIds: [CAPT.toUpperCase()],
            specialist1EmployeeIds: [SPEC.toUpperCase()],
          },
        ],
        marks,
        nobodyHeld,
      ),
    ).not.toThrow();
  });

  it('keeps somebody marked neither on the seat he holds, sent in capitals', () => {
    expect(() =>
      refuseWrongSlots([{ specialist2EmployeeIds: [NONE.toUpperCase()] }], marks, (_, slot) =>
        slot === 'specialist2' ? [NONE] : [],
      ),
    ).not.toThrow();
  });

  it('still refuses somebody marked neither, newly placed in capitals — named as sent', () => {
    const error = caught(() =>
      refuseWrongSlots([{ specialist1EmployeeIds: [NONE.toUpperCase()] }], marks, nobodyHeld),
    );
    expect(error).toMatchObject({
      code: ErrorCodes.OPERATIONS_CREW_MEMBER_WRONG_SLOT,
      httpStatus: 422,
      details: [
        { field: 'employeeId', code: 'NOT_A_SPECIALIST', message: NONE.toUpperCase() },
        { field: 'rows', code: 'ROW_INDEX', message: '0' },
      ],
    });
  });
});

describe('the requirements’ head names the rule the saves ask', () => {
  it('`crewMarksFitSlot` — never `fitsCrewSlot` alone, which seats somebody marked neither', () => {
    const head = readFileSync(
      fileURLToPath(new URL('./crew-requirements.model.ts', import.meta.url)),
      'utf8',
    ).slice(0, 2500);
    expect(head).toContain('`crewMarksFitSlot`');
    expect(head).not.toContain('(`crewRoleOf` / `fitsCrewSlot` in the contracts');
  });
});

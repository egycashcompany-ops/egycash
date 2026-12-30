// «لوحة تشغيلة الصراف الآلي» — the pure rules and the wire (docs/12-planning/atm-crew-board.md §8.1,
// §12.1, App. B.5), pinned:
//   · B1 «القادة واحد بس و أخصائي 1 يبقى 1 بس و أخصائي 2 يبقى 1 بس»: one person per slot, an id on
//     the wire, never an array;
//   · B2 «وممكن احط اخصائى مكان القائد لكن العكس لا»: the leader's slot takes either role, a
//     specialist's slot a specialist only; a person with no role recorded is a specialist (D7);
//   · Q-shifts: morning and evening may repeat a person, «صباحي ومسائي» works both shifts — so it
//     clashes with each — and one van holds at most one main row and one evening row (D6);
//   · A2 «الملاحظات هنشيلها»: no `notes` key anywhere;
//   · A3 / DA-10 (revised 2026-12-08): every row, the evening row too, takes a colour or none — no
//     plan issue for it.
// Every id is invented.
import { describe, expect, it } from 'vitest';
import { ATM_BRANCH_LINKS_MAX } from './atm-settings.js';
import {
  ATM_CREW_NICKNAME_MAX,
  ATM_CREW_PAIR_TOKEN,
  ATM_CREW_ROLES,
  ATM_CREW_ROLE_CHOICES,
  ATM_CREW_SHIFTS,
  ATM_CREW_SHIFT_WINDOWS,
  ATM_CREW_SLOTS,
  ATM_CREW_VAN_SLOTS,
  AtmCrewBoardQuerySchema,
  AtmCrewRolesQuerySchema,
  AtmCrewStandingQuerySchema,
  CrewDate,
  SaveAtmCrewPlanSchema,
  SaveAtmCrewRowSchema,
  SetAtmCrewNicknameSchema,
  SetAtmCrewRoleSchema,
  atmCrewPlanIssues,
  atmCrewRoleOf,
  atmCrewSlotFits,
  atmShiftCovers,
  atmShiftsClash,
  atmVanSlotOf,
  tidyAtmCrewNickname,
  type AtmCrewShift,
  type SaveAtmCrewRow,
} from './atm-crew.js';

const BRANCH = '64e000000000000000000001';
const LINKED = '64e000000000000000000002';
const VAN_1 = '64e0000000000000000000a1';
const VAN_2 = '64e0000000000000000000b2';
const P1 = '64e0000000000000000000c1';
const P2 = '64e0000000000000000000c2';
const P3 = '64e0000000000000000000c3';
const ROW_1 = '64e0000000000000000000d1';
/** Rev 5 — two pair tokens, as the browser mints them. */
const PAIR = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const PAIR_2 = '0f1e2d3c4b5a69788796a5b4c3d2e1f0';

const row = (over: Partial<SaveAtmCrewRow> = {}): SaveAtmCrewRow => ({
  vehicleId: null,
  shift: 'morning',
  sectorId: null,
  direction: null,
  plannedTime: null,
  shiftTypeId: null,
  rowColour: null,
  leaderEmployeeId: null,
  specialist1EmployeeId: null,
  specialist2EmployeeId: null,
  ...over,
});

const plan = (rows: unknown[], over: Record<string, unknown> = {}) => ({
  branchId: BRANCH,
  date: '2026-12-02',
  version: 0,
  filedAs: [BRANCH],
  rows,
  ...over,
});

describe('the vocabularies', () => {
  // §21 (RT-6): the owner, 2026-12-08 — «وانا احدد قائد ولا اخصائى ولا احتياطى».
  it('names three shifts, three roles, three slots and two van slots', () => {
    expect(ATM_CREW_SHIFTS).toEqual(['morning', 'evening', 'both']);
    expect(ATM_CREW_ROLES).toEqual(['leader', 'specialist', 'reserve']);
    expect(ATM_CREW_SLOTS).toEqual(['leader', 'specialist1', 'specialist2']);
    expect(ATM_CREW_VAN_SLOTS).toEqual(['main', 'evening']);
  });

  it('gives the two words the ATM windows 06:00–16:00 and 16:00–06:00 (D10)', () => {
    expect(ATM_CREW_SHIFT_WINDOWS).toEqual({
      morning: ['06:00', '16:00'],
      evening: ['16:00', '06:00'],
    });
  });
});

describe('roles and slots (B2, D7)', () => {
  it('lets the leader’s slot take either role, and a specialist’s slot a specialist only', () => {
    expect(atmCrewSlotFits('leader', 'leader')).toBe(true);
    expect(atmCrewSlotFits('specialist', 'leader')).toBe(true);
    expect(atmCrewSlotFits('specialist', 'specialist1')).toBe(true);
    expect(atmCrewSlotFits('specialist', 'specialist2')).toBe(true);
    expect(atmCrewSlotFits('leader', 'specialist1')).toBe(false);
    expect(atmCrewSlotFits('leader', 'specialist2')).toBe(false);
  });

  // §21 (RT-7): «خانة القائد بس» — a reserve takes the leader's slot only, as a leader does.
  it('lets a reserve take the leader’s slot only', () => {
    expect(atmCrewSlotFits('reserve', 'leader')).toBe(true);
    expect(atmCrewSlotFits('reserve', 'specialist1')).toBe(false);
    expect(atmCrewSlotFits('reserve', 'specialist2')).toBe(false);
  });

  it('reads a person with no role recorded as a specialist', () => {
    expect(atmCrewRoleOf(undefined)).toBe('specialist');
    expect(atmCrewRoleOf(null)).toBe('specialist');
    expect(atmCrewRoleOf('leader')).toBe('leader');
  });
});

describe('shifts (Q-shifts, D6)', () => {
  it('works «صباحي ومسائي» in both shifts', () => {
    expect(atmShiftCovers('morning')).toEqual(['morning']);
    expect(atmShiftCovers('evening')).toEqual(['evening']);
    expect(atmShiftCovers('both')).toEqual(['morning', 'evening']);
  });

  it('clashes two shifts that share a covered one — the 3×3 table', () => {
    const table: [AtmCrewShift, AtmCrewShift, boolean][] = [
      ['morning', 'morning', true],
      ['morning', 'evening', false],
      ['morning', 'both', true],
      ['evening', 'morning', false],
      ['evening', 'evening', true],
      ['evening', 'both', true],
      ['both', 'morning', true],
      ['both', 'evening', true],
      ['both', 'both', true],
    ];
    for (const [a, b, clash] of table) expect(atmShiftsClash(a, b), `${a}×${b}`).toBe(clash);
  });

  it('puts a morning and a «صباحي ومسائي» row in the van’s main slot, an evening row in its own', () => {
    expect(atmVanSlotOf('morning')).toBe('main');
    expect(atmVanSlotOf('both')).toBe('main');
    expect(atmVanSlotOf('evening')).toBe('evening');
  });
});

describe('CrewDate — a day that exists', () => {
  it('takes a real calendar day and refuses one that is not', () => {
    expect(CrewDate.safeParse('2026-12-02').success).toBe(true);
    expect(CrewDate.safeParse('2026-02-30').success).toBe(false);
    expect(CrewDate.safeParse('2026-2-3').success).toBe(false);
    expect(CrewDate.safeParse('2026-12-02T00:00:00Z').success).toBe(false);
  });
});

describe('atmCrewPlanIssues — every issue, the later row named', () => {
  it('names a saved row listed twice', () => {
    expect(atmCrewPlanIssues([row({ id: ROW_1 }), row({ id: ROW_1 })])).toEqual([
      { path: ['rows', 1, 'id'], code: 'DUPLICATE_ROW_ID' },
    ]);
  });

  it('names one person in two slots of a row, at the later slot', () => {
    expect(atmCrewPlanIssues([row({ leaderEmployeeId: P1, specialist2EmployeeId: P1 })])).toEqual([
      { path: ['rows', 0, 'specialist2EmployeeId'], code: 'SAME_PERSON_IN_ROW' },
    ]);
  });

  it('names a van’s second main row, and «صباحي ومسائي» beside its evening row', () => {
    expect(
      atmCrewPlanIssues([row({ vehicleId: VAN_1 }), row({ vehicleId: VAN_1, shift: 'both' })]),
    ).toEqual([{ path: ['rows', 1, 'shift'], code: 'VAN_SHIFT_TAKEN' }]);
    expect(
      atmCrewPlanIssues([
        row({ vehicleId: VAN_1, shift: 'both' }),
        row({ vehicleId: VAN_1, shift: 'evening' }),
      ]),
    ).toEqual([{ path: ['rows', 1, 'shift'], code: 'VAN_SHIFT_TAKEN' }]);
  });

  it('takes a morning and an evening row on one van', () => {
    expect(
      atmCrewPlanIssues([row({ vehicleId: VAN_1 }), row({ vehicleId: VAN_1, shift: 'evening' })]),
    ).toEqual([]);
  });

  it('takes the same person morning and evening, and refuses him morning and «صباحي ومسائي»', () => {
    expect(
      atmCrewPlanIssues([
        row({ vehicleId: VAN_1, leaderEmployeeId: P1 }),
        row({ vehicleId: VAN_2, shift: 'evening', leaderEmployeeId: P1 }),
      ]),
    ).toEqual([]);
    expect(
      atmCrewPlanIssues([
        row({ vehicleId: VAN_1, leaderEmployeeId: P1 }),
        row({ vehicleId: VAN_2, shift: 'both', specialist1EmployeeId: P1 }),
      ]),
    ).toEqual([{ path: ['rows', 1, 'specialist1EmployeeId'], code: 'PERSON_SHIFT_TAKEN' }]);
  });

  it('takes two van-less rows of one person in different shifts', () => {
    expect(
      atmCrewPlanIssues([
        row({ specialist1EmployeeId: P2 }),
        row({ shift: 'evening', specialist1EmployeeId: P2 }),
      ]),
    ).toEqual([]);
  });

  it('takes a colour, or none, on a row of every shift — an evening row’s too (2026-12-08)', () => {
    for (const shift of ['morning', 'evening', 'both'] as const) {
      expect(atmCrewPlanIssues([row({ shift, rowColour: 'sky' })])).toEqual([]);
      expect(atmCrewPlanIssues([row({ shift, rowColour: 'none' })])).toEqual([]);
      expect(atmCrewPlanIssues([row({ shift, rowColour: null })])).toEqual([]);
    }
  });

  it('compares ids as the server stores them, lowercased — one id spelled in two cases is one', () => {
    const upper = (id: string): string => id.toUpperCase();
    expect(atmCrewPlanIssues([row({ id: ROW_1 }), row({ id: upper(ROW_1) })])).toEqual([
      { path: ['rows', 1, 'id'], code: 'DUPLICATE_ROW_ID' },
    ]);
    expect(
      atmCrewPlanIssues([row({ leaderEmployeeId: P1, specialist1EmployeeId: upper(P1) })]),
    ).toEqual([{ path: ['rows', 0, 'specialist1EmployeeId'], code: 'SAME_PERSON_IN_ROW' }]);
    expect(
      atmCrewPlanIssues([
        row({ vehicleId: VAN_1, shift: 'both' }),
        row({ vehicleId: upper(VAN_1), shift: 'evening' }),
      ]),
    ).toEqual([{ path: ['rows', 1, 'shift'], code: 'VAN_SHIFT_TAKEN' }]);
    expect(
      atmCrewPlanIssues([
        row({ vehicleId: VAN_1, leaderEmployeeId: upper(P1) }),
        row({ vehicleId: VAN_2, specialist1EmployeeId: P1 }),
      ]),
    ).toEqual([{ path: ['rows', 1, 'specialist1EmployeeId'], code: 'PERSON_SHIFT_TAKEN' }]);
  });

  // Rev 5 — the owner, 2026-12-08: «لما بتكون صف من غير عربيه … ولما احط العربيه تتحطلهم فيهم الاتنين».
  it('takes a pair: one «صباحي» and one «مسائي» row without a van, sharing a token', () => {
    expect(
      atmCrewPlanIssues([
        row({ pairToken: PAIR, leaderEmployeeId: P1 }),
        row({ leaderEmployeeId: P2 }),
        row({ shift: 'evening', pairToken: PAIR, leaderEmployeeId: P1 }),
        row({ pairToken: PAIR_2 }),
      ]),
    ).toEqual([]);
  });

  it('names a pair token on a row with a van, and on a second row of a pair’s shift — the later row', () => {
    expect(atmCrewPlanIssues([row({ vehicleId: VAN_1, pairToken: PAIR })])).toEqual([
      { path: ['rows', 0, 'pairToken'], code: 'PAIR_TAKEN' },
    ]);
    expect(
      atmCrewPlanIssues([
        row({ pairToken: PAIR }),
        row({ shift: 'evening', pairToken: PAIR }),
        row({ shift: 'evening', pairToken: PAIR }),
        row({ pairToken: PAIR }),
      ]),
    ).toEqual([
      { path: ['rows', 2, 'pairToken'], code: 'PAIR_TAKEN' },
      { path: ['rows', 3, 'pairToken'], code: 'PAIR_TAKEN' },
    ]);
    // «صباحي ومسائي» works both shifts: it clashes with the pair's «مسائي» row.
    expect(
      atmCrewPlanIssues([
        row({ shift: 'both', pairToken: PAIR }),
        row({ shift: 'evening', pairToken: PAIR }),
      ]),
    ).toEqual([{ path: ['rows', 1, 'pairToken'], code: 'PAIR_TAKEN' }]);
  });

  it('reports every issue at once, in the table’s order', () => {
    expect(
      atmCrewPlanIssues([
        row({ id: ROW_1, vehicleId: VAN_1, leaderEmployeeId: P1 }),
        row({
          id: ROW_1,
          vehicleId: VAN_1,
          leaderEmployeeId: P2,
          specialist1EmployeeId: P2,
          specialist2EmployeeId: P1,
        }),
        row({ shift: 'evening', rowColour: 'gold', leaderEmployeeId: P3 }),
      ]),
    ).toEqual([
      { path: ['rows', 1, 'id'], code: 'DUPLICATE_ROW_ID' },
      { path: ['rows', 1, 'specialist1EmployeeId'], code: 'SAME_PERSON_IN_ROW' },
      { path: ['rows', 1, 'shift'], code: 'VAN_SHIFT_TAKEN' },
      { path: ['rows', 1, 'specialist2EmployeeId'], code: 'PERSON_SHIFT_TAKEN' },
    ]);
  });
});

describe('SaveAtmCrewPlanSchema — the wire of a save', () => {
  it('takes a whole day of one branch', () => {
    const parsed = SaveAtmCrewPlanSchema.safeParse(
      plan([
        row({ vehicleId: VAN_1, leaderEmployeeId: P1, direction: '  المعادي   حلوان ' }),
        row({ vehicleId: VAN_1, shift: 'evening', leaderEmployeeId: P1 }),
      ]),
    );
    expect(parsed.success, JSON.stringify(parsed)).toBe(true);
    // The direction is tidied as the CIT board tidies it.
    expect(parsed.data?.rows[0]?.direction).toBe('المعادي حلوان');
  });

  it('takes a pair token of 32 lowercase hex digits, or null, or none at all (rev 5)', () => {
    expect(ATM_CREW_PAIR_TOKEN.test(PAIR)).toBe(true);
    expect(SaveAtmCrewRowSchema.safeParse(row({ pairToken: PAIR })).success).toBe(true);
    expect(SaveAtmCrewRowSchema.safeParse(row({ pairToken: null })).success).toBe(true);
    // Absent: a tab from before rev 5 — the saved row keeps its token (§8.7 step 7).
    const absent = SaveAtmCrewRowSchema.safeParse(row());
    expect(absent.success).toBe(true);
    expect(absent.data).not.toHaveProperty('pairToken');
    for (const bad of [
      '',
      'A1B2C3D4E5F60718293A4B5C6D7E8F90',
      PAIR.slice(1),
      `${PAIR}0`,
      'x'.repeat(32),
    ]) {
      expect(SaveAtmCrewRowSchema.safeParse(row({ pairToken: bad })).success, bad).toBe(false);
    }
  });

  it('is strict: a `notes` key is refused (A2), on the row and on the plan', () => {
    expect(SaveAtmCrewRowSchema.safeParse({ ...row(), notes: 'x' }).success).toBe(false);
    expect(SaveAtmCrewPlanSchema.safeParse(plan([{ ...row(), notes: 'x' }])).success).toBe(false);
    expect(SaveAtmCrewPlanSchema.safeParse({ ...plan([]), notes: 'x' }).success).toBe(false);
  });

  it('takes one id per slot, never a list (B1)', () => {
    expect(SaveAtmCrewRowSchema.safeParse(row({ leaderEmployeeId: P1 })).success).toBe(true);
    expect(SaveAtmCrewRowSchema.safeParse({ ...row(), leaderEmployeeId: [P1] }).success).toBe(
      false,
    );
    expect(SaveAtmCrewRowSchema.safeParse({ ...row(), specialist1EmployeeIds: [P1] }).success).toBe(
      false,
    );
  });

  it('caps the rows at 500 and asks a real day', () => {
    expect(
      SaveAtmCrewPlanSchema.safeParse(plan(Array.from({ length: 500 }, () => row()))).success,
    ).toBe(true);
    expect(
      SaveAtmCrewPlanSchema.safeParse(plan(Array.from({ length: 501 }, () => row()))).success,
    ).toBe(false);
    expect(SaveAtmCrewPlanSchema.safeParse(plan([], { date: '2026-02-30' })).success).toBe(false);
  });

  it('asks the board’s `filedAs` back: one to ATM_BRANCH_LINKS_MAX + 1 ids', () => {
    const withoutFiledAs: Record<string, unknown> = { ...plan([]) };
    delete withoutFiledAs.filedAs;
    expect(SaveAtmCrewPlanSchema.safeParse(withoutFiledAs).success).toBe(false);
    expect(SaveAtmCrewPlanSchema.safeParse(plan([], { filedAs: [] })).success).toBe(false);
    expect(SaveAtmCrewPlanSchema.safeParse(plan([], { filedAs: [BRANCH, LINKED] })).success).toBe(
      true,
    );
    const many = Array.from(
      { length: ATM_BRANCH_LINKS_MAX + 2 },
      (_, i) => `64e0${String(i).padStart(20, '0')}`,
    );
    expect(SaveAtmCrewPlanSchema.safeParse(plan([], { filedAs: many.slice(0, -1) })).success).toBe(
      true,
    );
    expect(SaveAtmCrewPlanSchema.safeParse(plan([], { filedAs: many })).success).toBe(false);
  });

  it('surfaces each plan issue as a zod custom issue whose message is the code', () => {
    const parsed = SaveAtmCrewPlanSchema.safeParse(
      plan([
        row({ vehicleId: VAN_1 }),
        row({ vehicleId: VAN_1, leaderEmployeeId: P1, specialist1EmployeeId: P1 }),
        row({ shift: 'evening', rowColour: 'sky' }),
      ]),
    );
    expect(parsed.success).toBe(false);
    // The evening row's colour is not an issue (2026-12-08): only the two clashes are.
    expect(
      parsed.error?.issues.map((issue) => ({
        code: issue.code,
        path: issue.path,
        message: issue.message,
      })),
    ).toEqual([
      { code: 'custom', path: ['rows', 1, 'specialist1EmployeeId'], message: 'SAME_PERSON_IN_ROW' },
      { code: 'custom', path: ['rows', 1, 'shift'], message: 'VAN_SHIFT_TAKEN' },
    ]);
  });

  it('refuses one person or one van spelled in two cases — `objectId()` takes capitals', () => {
    const issuesOf = (rows: SaveAtmCrewRow[]) =>
      SaveAtmCrewPlanSchema.safeParse(plan(rows)).error?.issues.map((issue) => ({
        path: issue.path,
        message: issue.message,
      }));
    expect(
      issuesOf([
        row({ vehicleId: VAN_1, leaderEmployeeId: P1, specialist1EmployeeId: P1.toUpperCase() }),
      ]),
    ).toEqual([{ path: ['rows', 0, 'specialist1EmployeeId'], message: 'SAME_PERSON_IN_ROW' }]);
    expect(
      issuesOf([
        row({ vehicleId: VAN_1, shift: 'both' }),
        row({ vehicleId: VAN_1.toUpperCase(), shift: 'evening' }),
      ]),
    ).toEqual([{ path: ['rows', 1, 'shift'], message: 'VAN_SHIFT_TAKEN' }]);
  });
});

describe('the reads ask their branch (§8.5)', () => {
  it('refuses a board or a roles read without `branchId`', () => {
    expect(AtmCrewBoardQuerySchema.safeParse({ date: '2026-12-02' }).success).toBe(false);
    expect(AtmCrewBoardQuerySchema.safeParse({ branchId: BRANCH }).success).toBe(true);
    expect(
      AtmCrewBoardQuerySchema.safeParse({ branchId: BRANCH, date: '2026-02-30' }).success,
    ).toBe(false);
    expect(AtmCrewRolesQuerySchema.safeParse({}).success).toBe(false);
    expect(AtmCrewRolesQuerySchema.safeParse({ branchId: BRANCH }).success).toBe(true);
  });

  // §26 — «فى شاشة اليومى يبقى فيه تحميل طقم ثابت واحد او اتنين».
  it('takes the standing crew to load, and reads one unnamed as the first', () => {
    const ask = { date: '2026-12-25', branchId: BRANCH };
    expect(AtmCrewStandingQuerySchema.parse({ ...ask, ordinal: 'second' }).ordinal).toBe('second');
    expect(AtmCrewStandingQuerySchema.parse(ask).ordinal).toBe('first');
    expect(AtmCrewStandingQuerySchema.safeParse({ ...ask, ordinal: 'third' }).success).toBe(false);
    expect(AtmCrewStandingQuerySchema.safeParse({ branchId: BRANCH }).success).toBe(false);
  });

  it('takes a role for a branch — leader, specialist or reserve, or «ليس ضمن التشغيلة» (§26), only', () => {
    expect(SetAtmCrewRoleSchema.safeParse({ branchId: BRANCH, role: 'leader' }).success).toBe(true);
    // §21 (RT-6): «احتياطي» is recorded as any role is.
    expect(SetAtmCrewRoleSchema.safeParse({ branchId: BRANCH, role: 'reserve' }).success).toBe(
      true,
    );
    expect(SetAtmCrewRoleSchema.safeParse({ branchId: BRANCH, role: 'notInCrew' }).success).toBe(
      true,
    );
    // It is no role: nothing that asks one meets it.
    expect(ATM_CREW_ROLE_CHOICES).toEqual([...ATM_CREW_ROLES, 'notInCrew']);
    expect(SetAtmCrewRoleSchema.safeParse({ branchId: BRANCH, role: 'captain' }).success).toBe(
      false,
    );
    expect(SetAtmCrewRoleSchema.safeParse({ role: 'leader' }).success).toBe(false);
  });

  // §27 — «عاوز اضيف بعد الاسم nice name».
  it('takes a nickname tidied: one space between words, none around, blank and null none at all', () => {
    const nickname = (value: unknown): unknown =>
      SetAtmCrewNicknameSchema.parse({ branchId: BRANCH, nickname: value }).nickname;
    expect(nickname('  أبو   تجربة ')).toBe('أبو تجربة');
    expect(nickname('   ')).toBeNull();
    expect(nickname('')).toBeNull();
    expect(nickname(null)).toBeNull();
    expect(tidyAtmCrewNickname('ميدو\u00a0تجريبي')).toBe('ميدو تجريبي');
  });

  it('drops the invisible marks a paste brings: a box that looks empty takes the nickname back', () => {
    expect(tidyAtmCrewNickname('\u202bأبو تجربة\u202c')).toBe('أبو تجربة');
    expect(tidyAtmCrewNickname('\u200f')).toBeNull();
    expect(tidyAtmCrewNickname(' \u200b ')).toBeNull();
  });

  it('refuses a nickname longer than its room, one with a control character, or one unsaid', () => {
    const takes = (value: unknown): boolean =>
      SetAtmCrewNicknameSchema.safeParse({ branchId: BRANCH, nickname: value }).success;
    expect(takes('ن'.repeat(ATM_CREW_NICKNAME_MAX))).toBe(true);
    expect(takes('ن'.repeat(ATM_CREW_NICKNAME_MAX + 1))).toBe(false);
    expect(takes('ميدو\u0000')).toBe(false);
    expect(takes(undefined)).toBe(false);
    expect(SetAtmCrewNicknameSchema.safeParse({ nickname: 'ميدو' }).success).toBe(false);
  });
});

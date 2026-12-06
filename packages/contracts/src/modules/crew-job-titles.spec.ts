// Which job titles are crew titles, and of which board (docs/12-planning/atm-crew-board.md §18). The
// owner, 2026-12-06: «دى انواع القادة وانواع الاخصائيين اللى انا عاوزخم يظهر فى نقل الاموال و الصراف
// الالى انت مدخل عدد اكبر من اللى المفروض يكون موجود ف عدل الجزائيه», with HR's «الوظيفة» filter
// listing exactly seven titles:
//   · «قائد طاقم» — the cash-transfer leader, EXACTLY;
//   · «قائد طاقم صراف الى» — the ATM leader, EXACTLY (any spelling of آلي);
//   · «أخصائي نقل أموال», «اخصائى نقل اموال مندوب خ…» — cash-transfer specialists: every title that
//     STARTS WITH «أخصائي نقل أموال»;
//   · «اخصائى صراف الى», «اخصائى صراف الى ( تحميل )», «اخصائى صراف الى ( موتوسيـ…» — ATM
//     specialists: every title that STARTS WITH «أخصائي صراف آلي».
// Prefixes for the specialists because two of the titles are cut off on the owner's screen: their
// whole names are not known here, and a prefix takes them as HR wrote them. A prefix ends at a word's
// end — «أخصائي صراف آلية» is not «أخصائي صراف آلي». Read with the folding `isAtmDepartmentName`
// uses (hamza forms, final ya / alef maqsura, ta marbuta, diacritics, tatweel, spaces), and the
// brackets' spacing.
//
// Every title below is either one of the owner's seven (as seen, a cut one cut where the screen cut
// it) or an invented spelling or near miss.
import { describe, expect, it } from 'vitest';
import {
  atmCrewRoleOfJobTitle,
  crewJobTitleKind,
  isAtmCrewJobTitle,
  isCitCrewJobTitle,
} from './crew-job-titles.js';

describe('the seven titles of HR’s «الوظيفة», as the owner’s screen shows them', () => {
  it.each([
    ['قائد طاقم', 'citLeader'],
    ['قائد طاقم صراف الى', 'atmLeader'],
    ['أخصائي نقل أموال', 'citSpecialist'],
    ['اخصائى نقل اموال مندوب خ', 'citSpecialist'],
    ['اخصائى صراف الى', 'atmSpecialist'],
    ['اخصائى صراف الى ( تحميل )', 'atmSpecialist'],
    ['اخصائى صراف الى ( موتوسيـ', 'atmSpecialist'],
  ] as const)('«%s» → %s', (name, kind) => {
    expect(crewJobTitleKind(name)).toBe(kind);
  });
});

describe('the leaders — exactly the title, in any spelling', () => {
  it.each(['قائد طاقم', '  قائد   طاقم  ', 'قائـد طاقـم', 'قَائِد طَاقَم', 'قائد\tطاقم'])(
    'cash-transfer leader: «%s»',
    (name) => {
      expect(crewJobTitleKind(name)).toBe('citLeader');
    },
  );

  it.each([
    'قائد طاقم صراف آلي',
    'قائد طاقم صراف الى',
    'قائد طاقم صراف آلى',
    'قائد طاقم صراف الي',
    'قائد طاقم صراف ألي',
    'قائد طاقم صراف إلي',
    'قائد  طاقم  صرّاف  آلـي',
  ])('ATM leader: «%s»', (name) => {
    expect(crewJobTitleKind(name)).toBe('atmLeader');
  });

  it.each([
    'قائد',
    'قائد طاقم نقل',
    'قائد طاقم صراف',
    'قائد طاقم صراف آلي ( تحميل )',
    'قائد طاقم الصراف الآلي',
    'نائب قائد طاقم',
  ])('a near miss is no leader: «%s»', (name) => {
    expect(crewJobTitleKind(name)).toBeNull();
  });
});

describe('the specialists — every title that starts with the owner’s', () => {
  it.each([
    'أخصائي نقل أموال',
    'اخصائى نقل اموال',
    'إخصائي نقل أموال',
    'أخصّائي نقل أمـوال',
    'اخصائي نقل اموال مندوب خ',
    'أخصائي نقل أموال - خزينة',
    'أخصائي نقل أموال(خزينة)',
  ])('cash-transfer specialist: «%s»', (name) => {
    expect(crewJobTitleKind(name)).toBe('citSpecialist');
  });

  it.each([
    'أخصائي صراف آلي',
    'اخصائى صراف الى',
    'اخصائى صراف الى ( تحميل )',
    'اخصائى صراف الى (تحميل)',
    'اخصائى صراف الى(تحميل)',
    'اخصائى صراف الى ( موتوسيـ',
    'إخصائي صراف آلى - تحميل',
  ])('ATM specialist: «%s»', (name) => {
    expect(crewJobTitleKind(name)).toBe('atmSpecialist');
  });

  it.each([
    'أخصائي',
    'أخصائي نقل',
    'أخصائي نقل موظفين',
    'أخصائي نقل الأموال',
    'أخصائي نقل أموالي',
    'أخصائي صراف',
    'أخصائي صراف آلية',
    'أخصائي صرافات آلية',
    'مشرف أخصائي نقل أموال',
    'سائق',
    'سائق نقل أموال',
    'فني صراف آلي',
  ])('a near miss is no specialist: «%s»', (name) => {
    expect(crewJobTitleKind(name)).toBeNull();
  });
});

describe('no title, no crew', () => {
  it('nothing, or only spaces and marks, is no crew title', () => {
    expect(crewJobTitleKind(null)).toBeNull();
    expect(crewJobTitleKind(undefined)).toBeNull();
    expect(crewJobTitleKind('')).toBeNull();
    expect(crewJobTitleKind('   ـ  ')).toBeNull();
  });

  it('an English name is not read as one (HR’s list shows the Arabic name)', () => {
    expect(crewJobTitleKind('Crew leader')).toBeNull();
    expect(crewJobTitleKind('ATM specialist')).toBeNull();
  });
});

describe('the board each title belongs to, and the ATM role it gives', () => {
  it('cash-transfer: the leader and the specialists — never an ATM title', () => {
    expect(isCitCrewJobTitle('قائد طاقم')).toBe(true);
    expect(isCitCrewJobTitle('اخصائى نقل اموال مندوب خ')).toBe(true);
    expect(isCitCrewJobTitle('قائد طاقم صراف الى')).toBe(false);
    expect(isCitCrewJobTitle('اخصائى صراف الى')).toBe(false);
    expect(isCitCrewJobTitle('سائق')).toBe(false);
    expect(isCitCrewJobTitle(null)).toBe(false);
  });

  it('ATM: the leader and the specialists — never a cash-transfer title', () => {
    expect(isAtmCrewJobTitle('قائد طاقم صراف الى')).toBe(true);
    expect(isAtmCrewJobTitle('اخصائى صراف الى ( تحميل )')).toBe(true);
    expect(isAtmCrewJobTitle('قائد طاقم')).toBe(false);
    expect(isAtmCrewJobTitle('أخصائي نقل أموال')).toBe(false);
    expect(isAtmCrewJobTitle(undefined)).toBe(false);
  });

  it('the ATM leader title gives «قائد», an ATM specialist title «أخصائي», anything else none', () => {
    expect(atmCrewRoleOfJobTitle('قائد طاقم صراف الى')).toBe('leader');
    expect(atmCrewRoleOfJobTitle('اخصائى صراف الى ( موتوسيـ')).toBe('specialist');
    expect(atmCrewRoleOfJobTitle('قائد طاقم')).toBeNull();
    expect(atmCrewRoleOfJobTitle('أخصائي نقل أموال')).toBeNull();
    expect(atmCrewRoleOfJobTitle(null)).toBeNull();
  });
});

// Which job titles are crew titles, and of which board (docs/12-planning/atm-crew-board.md §18). The
// owner, 2026-12-06: «دى انواع القادة وانواع الاخصائيين اللى انا عاوزخم يظهر فى نقل الاموال و الصراف
// الالى انت مدخل عدد اكبر من اللى المفروض يكون موجود ف عدل الجزائيه», with HR's «الوظيفة» filter
// listing exactly seven titles:
//   · «قائد طاقم» — the cash-transfer leader, EXACTLY;
//   · «قائد طاقم صراف الى» — the ATM leader, EXACTLY (any spelling of آلي);
//   · «أخصائي نقل أموال» EXACTLY, and «اخصائى نقل اموال مندوب خ…» (cut off) — cash-transfer
//     specialists;
//   · «اخصائى صراف الى» and «اخصائى صراف الى ( تحميل )» EXACTLY, and «اخصائى صراف الى ( موتوسيـ…»
//     (cut off) — ATM specialists.
// The five titles the screen shows in full are matched exactly; only the two it cuts off are
// matched by their start as shown, because their whole names are not known here (JT-1). Anything
// else that starts with a specialist's name — «أخصائي نقل أموال - خزينة», «اخصائى صراف الى
// ( صيانة )» — is not one of the seven, so not crew. Read with the folding `isAtmDepartmentName`
// uses (hamza forms, final ya / alef maqsura, ta marbuta, diacritics, tatweel, spaces), and the
// brackets' spacing.
//
// Every title below is either one of the owner's seven (as seen, a cut one cut where the screen cut
// it), a cut one continued (invented), or an invented spelling or near miss.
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

describe('the specialists — three shown in full exactly, the two cut off by their start', () => {
  it.each([
    'أخصائي نقل أموال',
    'اخصائى نقل اموال',
    'إخصائي نقل أموال',
    'أخصّائي نقل أمـوال',
    '  أخصائي   نقل أموال ',
    'اخصائي نقل اموال مندوب خ',
    // The cut title continued (invented): its whole name is not known, so its start decides.
    'اخصائى نقل اموال مندوب خزينة',
    'اخصائى نقل اموال مندوب خارجي',
  ])('cash-transfer specialist: «%s»', (name) => {
    expect(crewJobTitleKind(name)).toBe('citSpecialist');
  });

  it.each([
    'أخصائي صراف آلي',
    'اخصائى صراف الى',
    'اخصائى صراف الى ( تحميل )',
    'اخصائى صراف الى (تحميل)',
    'اخصائى صراف الى(تحميل)',
    'إخصائي صراف آلى ( تحميل )',
    'اخصائى صراف الى ( موتوسيـ',
    // The cut title continued (invented): its whole name is not known, so its start decides.
    'اخصائى صراف الى ( موتوسيكل )',
    'اخصائى صراف الى (موتوسيكل)',
  ])('ATM specialist: «%s»', (name) => {
    expect(crewJobTitleKind(name)).toBe('atmSpecialist');
  });

  it.each([
    'أخصائي',
    'أخصائي نقل',
    'أخصائي نقل موظفين',
    'أخصائي نقل الأموال',
    'أخصائي نقل أموالي',
    // A title that only starts with a specialist's full name is not one of the seven (JT-1).
    'أخصائي نقل أموال - خزينة',
    'أخصائي نقل أموال(خزينة)',
    'أخصائي نقل أموال متدرب',
    'اخصائى نقل اموال مندوب',
    'اخصائى نقل اموال مندوب حركة',
    'أخصائي صراف',
    'أخصائي صراف آلية',
    'أخصائي صرافات آلية',
    'إخصائي صراف آلى - تحميل',
    'اخصائى صراف الى ( صيانة )',
    'اخصائى صراف الى - مشرف',
    'اخصائى صراف الى ( تحميل ) مسائي',
    'اخصائى صراف الى ( موتو',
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

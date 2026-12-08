// What each custody paper prints before «إعداد المذكرات» is saved — his papers' wording, word for
// word, and NO NAME.
//
// «عاوز زيهم بالظبط»: every office and every review line here is copied from the owner's own
// printed papers, spelling and spacing included («مدير إدارة  الحركة» has two spaces on his tyres
// paper, «اجمالى» is his). That is why this file is in `VERBATIM_PAPERS`
// (scripts/check-formal-arabic.mjs): it is a record of his documents, like a quotation in a
// comment, not prose of ours.
//
// The NAMES are not here. People's names do not belong in the code: they are what «إعداد المذكرات»
// saves, in the database. The names his papers printed until this file stopped carrying them were
// copied there once, by the deploy of the 2026-12 security remediation (a one-off step, removed
// once production had run it), so not one paper changed. A database that never saved a set-up
// prints every block's office over a blank line, ready to be filled in on the screen.
//
// Each memo or letter keeps the set it was made with. Every paper is its own object literal — no
// paper shares a block with another, so a copy of one can never change another.
import type { FleetCustodyPaperSet } from './fleet.js';

export const DEFAULT_FLEET_CUSTODY_PAPER_SIGNATURES: FleetCustodyPaperSet = {
  tyres: {
    blocks: [
      { role: 'preparer', office: 'مشرف الصيانه', name: '', on: true },
      {
        role: 'director',
        office: 'مدير إدارة  الحركة',
        name: '',
        on: true,
      },
      {
        role: 'endorser',
        office: '',
        name: '',
        on: true,
      },
    ],
    note: 'يرجى المراجعة والتصديق على اجمالى المصروفات',
  },
  fuel: {
    blocks: [
      { role: 'preparer', office: 'محاسب الحركه', name: '', on: true },
      // His fuel paper breaks the office over two lines: «مدير إدارة» / «الحركة».
      { role: 'director', office: 'مدير إدارة الحركة', name: '', on: true },
      {
        role: 'endorser',
        office: 'السيد مدير عام الشركه',
        name: '',
        on: true,
      },
    ],
    note: '',
  },
  maintenance: {
    blocks: [
      { role: 'preparer', office: 'رئيس قسم الصيانه', name: '', on: true },
      {
        role: 'director',
        office: 'مدير اداره الحركة',
        name: '',
        on: true,
      },
      {
        role: 'endorser',
        office: '',
        name: '',
        on: true,
      },
    ],
    note: 'يرجى المراجعة والتصديق على اجمالى المصروفات',
  },
  // The washing memo is his tyres paper with another title — its blocks too.
  wash: {
    blocks: [
      { role: 'preparer', office: 'مشرف الصيانه', name: '', on: true },
      {
        role: 'director',
        office: 'مدير إدارة  الحركة',
        name: '',
        on: true,
      },
      {
        role: 'endorser',
        office: '',
        name: '',
        on: true,
      },
    ],
    note: 'يرجى المراجعة والتصديق على اجمالى المصروفات',
  },
  replenish: {
    blocks: [
      {
        role: 'director',
        office: 'مدير اداره الحركه',
        name: '',
        on: true,
      },
      {
        role: 'finance',
        office: 'مدير الادارة المالية',
        name: '',
        on: true,
      },
      {
        role: 'endorser',
        office: 'مدير عام الشركة',
        name: '',
        on: true,
      },
    ],
    note: '',
  },
  // His settle letter leaves the general manager off.
  settle: {
    blocks: [
      {
        role: 'director',
        office: 'مدير اداره الحركه',
        name: '',
        on: true,
      },
      {
        role: 'finance',
        office: 'مدير الادارة المالية',
        name: '',
        on: true,
      },
      {
        role: 'endorser',
        office: 'مدير عام الشركة',
        name: '',
        on: false,
      },
    ],
    note: '',
  },
  charge: {
    blocks: [
      {
        role: 'director',
        office: 'مدير اداره الحركه',
        name: '',
        on: true,
      },
      {
        role: 'finance',
        office: 'مدير الادارة المالية',
        name: '',
        on: true,
      },
      {
        role: 'endorser',
        office: 'مدير عام الشركة',
        name: '',
        on: true,
      },
    ],
    note: '',
  },
};

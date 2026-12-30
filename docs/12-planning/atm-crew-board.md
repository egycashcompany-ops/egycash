# Crew boards per branch: the cash-only CIT board, the ATM crew board, Sectors, and Leaders and Specialists — implementation spec

**Status:** design for implementation, revision 6 (2026-12-14). Revision 1 joined two sections written
side by side, one for the cash-in-transit board (CIT, decisions D1–D4) and one for the ATM board
(D5–D12). Revision 2 applied the review of stages A–C; revision 3 applies the review of stages D–E
and its one re-run, which changed five and then five more of the implementing session's decisions
(§3.2); revision 4 follows the owner's report on the built ATM board, revision 5 his next one, revision
6 his report on the standing page (the three notes after this one). The review is complete. The **Review log** at the end records what changed and why. **Every
slice is built:** S0 to S7 (§15), as written here — S1 with the kind cards' layout for six (§6.3), S2
with the build notes of §7.14 (what the text left open, filled in), S3 with those of §10.2.1 (among
them one departure: «المعروض N من M» leaves the bar below 1536px, K-6), S4 with those of §8.10 (what
the text left open, filled in; no rule changed), S5 with those of §10.4.1 (one file and one dialog
prop the text did not name, `lib/crew-swap-window.ts` and `fieldWords`; no rule changed), S6 with
those of §10.16 (what the text left open, filled in; where the shared pieces had no place for a mark,
what was drawn instead; the ATM module's steady-column rule on its table), S7 with those of §10.17
(what the text left open, filled in — among them one key A.4 did not list, «م»'s; no rule changed).
**S8 is built too** (§16): after S7 the owner asked that no cash-transfer crew screen show anything
of ATM and the reverse — every CIT crew screen («لوحة التشغيلة», «الطاقم الثابت», «كشف الأطقم») now
lists, offers and accepts no ATM van and nobody of ATM's staff list, on every install; it changes
DC-17, R-4 and the statements §16.7 lists, each of which points there. **A code review of the whole
work (2026-12-02)** fixed thirteen findings and recorded one as a gap (G-24); on two findings marked
not a defect, every pool now leaves ATM's staff out (the dialogs, «توزيع المحصنات», «حضور الطاقم»)
and the unbranched reads stayed G-4. The Review log lists each with the text it changed. **§17 is
built too (S9):** on 2026-12-02 the owner answered G-4 — the three cash-transfer screens that pick a
crew («تعيين طاقم التسليم», the shipment form, «توزيع المحصنات») are split by branch like the board,
in this same work. Each now shows one branch's crews in a «الفرع» chosen as the board chooses it,
their saves refuse a crew row outside the caller's crew reach (a captain is checked as one of the
row's), and the crew board's read that names no branch answers the whole company only to an
organization-wide holder; G-4 and K-12 are closed for the board and stay open for the unbranched
pool and «حضور الطاقم», which no screen the owner named reads (CP-11, §14.3 question 15), and two
gaps are new (G-25, G-26). The code review of §17 (2026-12-02, Review log) changed CP-8, CP-10 and
CP-11. **§18 was built too (S10, after the merge of PR #859), and is superseded by §20 except JT-9:**
on 2026-12-06 the owner asked to take «يوم التشغيلة» off the boards' bar — that stays (JT-9) — and named
the seven HR job titles that are crew; the job-title rule built for that (one pure rule on the
title's name, the saves' refusal of anybody else, the ATM role from the title) was replaced the same
day and is gone from the code (§20).
**§19 is built too (S11):** on 2026-12-06 the owner asked that the crew pages open with data at once —
«مش عاوز انا لما اختار الفرع يجيب الداتا انا عاوز يجيب على طول على حسب الفرع بتاعه» — and, asked,
«أيوه اعمل نفس الكلام في نقل الأموال»: both boards, «القادة والأخصائيون» and the three crew-picking
screens open on the top bar's branch when it is offered, else the user's own HR branch when it is
offered, else the first branch «الفرع» lists, and «الفرع» stays to switch; it supersedes re-run Z3. The
same work rewords the two System settings descriptions §18 had left (§18.5). The code review of §19
(2026-12-06, Review log) fixed three leftovers in text, comments and descriptions: D1's row of §3.2,
the header of «تعيين طاقم التسليم», and the server's own registry descriptions of the same two
settings.
**§20 is built too (S12):** on 2026-12-06 the owner replaced §18's job titles with roles set by hand —
«احنا عاملين ان الاداره اللى يعلم عليها الناس اللى فيها تظهر فى التشغيله … انت بقى المفروض تروح تشوف
القادة والاخصائيين وتعلم عليهم فى الشاشة», and for ATM «هيعلم على الناس بس اللى عنده ان يكون قائد او
اخصائى». No job title decides anything on either side: on cash transfer the ticked departments' people
are listed on «كشف الأطقم» as before §18, and the board and «الطاقم الثابت» offer only those marked
«قائد» or «أخصائي» there; on ATM the people are ATM's staff as before §18, and the board offers only
those whose role is set on «القادة والأخصائيون». On both boards an unmarked person is in neither pool
until marked, and the saves refuse him newly placed. It supersedes §18 except JT-9, D7 for the pools,
and makes K-8 intended; G-27 and G-28 are closed as moot. The code review of §20 (2026-12-06, Review
log) made every gesture of the boards refuse such a person a new seat, as the saves do; gave his held
seat its own words; let the CIT saves find a marked person sent by an id in capitals; and corrected
the contracts' and the ATM files' comments.
**§21 is built (S13, 2026-12-08; as built: §21.13):** on 2026-12-08 the owner asked that «القادة والأخصائيون» list
everybody holding one of the ATM job titles he ticks — «عاوز ا ى حد الوظيفة بتاعته فى الوظايف دى ما عدا
مدير القطاع يظهر فى شاشة» — and for a third role, «احتياطي», shown at the very end of the ATM board's
leaders in a colour of its own; asked, a reserve sits in the leader's slot only («خانة القائد بس»), and
the titles are a setting he ticks («أعلّم عليها في الإعدادات»). §21 adds one ATM setting,
`atm.crewJobTitleIds` (empty: today's people) and the role `reserve` with B2 extended to it; cash
transfer is unchanged, S8 included — the owner, later that day: «نقل الاموال ليه قادة واخصائيين تانيين
ملكش دعوة به دلوقتى» (RT-cit), so the code review of §21 reverted the subtraction by job title S13 had
built (RT-15) — and G-29 stays open. It changes §20's ATM people source (RM-4) while a title is
ticked, and B2 (RM-5) on every install; six gaps are new (G-30…G-35). Its Plan check and its code
review are in the Review log.
**§22 is built (S14, seven commits, 2026-12-09 to 2026-12-13; designed 2026-12-08, revised and reviewed
2026-12-09; as built: §22.17):** on 2026-12-08 the
owner asked for a standing crew on the ATM board — «/atm/crew-board عاوز اعمل منها الطاقم الثابت برضو» —
and, asked, wanted it like Fleet's («لا عاوزها زى الحركه كدا»), for a van's morning row and its evening
row («صباحي ومسائي»), with everything in the row («كل حاجة في الصف»), shown by itself on every day
(«يظهر لوحده زي الحركة»); on 2026-12-09 he answered three of its questions: a past day nobody saved
shows the standing crew with a mark («الطاقم الثابت بعلامة»), a van with a standing crew that Fleet did
not roster is brought on with its crew («تظهر بطاقمها»), and the row's colour is kept too («يحفظ اللون
كمان»). §22 adds a page of its own, «الطاقم الثابت للصراف الآلي» (`/atm/standing-crew`), drawn with the
board's pieces, and two ATM collections; on a day the branch never saved, the board's read answers the
standing crew projected onto that day by the save's own checks — computed on each read, never written
— and a saved day speaks as stored, even emptied. It reopens G-13 and supersedes D11's "not carried"
for «الطاقم الثابت» (DA-11, §1.4); cash transfer is unchanged (SC-22). Its design review (Full
preset, stages A–E and one re-run) is in the Review log; K-13, K-14 and G-36…G-40 are new. Everything
of §22.1–§22.16 was built as written but for the points §22.17 records, which the design left to the
build or the code asked for; none changes what the owner asked. Its code review (2026-12-09, the Review
log) fixed three points in the code — a van that joined the page since the read keeps its standing
rows (409 stale instead), a changed row on a van Fleet took away is refused on its row, the standing
page's empty words — corrected the as-built anchors, and recorded G-41. Its second code review
(2026-12-13, the Review log) fixed three more: a van the page drew that Fleet moved away and back
while another branch changed its standing rows (409 stale, by the stamp of the rows drawn, which also
closes G-41 on the standing page), the bin on a row of a van Fleet took away (it leaves the page), and
a refused van whose Fleet code names nothing (named by its plate). Its third code review
(2026-12-13, the Review log) fixed one, on the board: a van another branch's row holds is named so
too.
What is left is the release work of §13.1–§13.2: the data checks (§21.10's three counts among
them), the deploy — then the owner ticks the titles and sets the reserves — and the by-hand check of
§10.15 in a browser; and S14's release (§22.13, §13.2 item 10): the indexes, open board tabs
reloaded, and the standing crew filled per branch.
**Sources:** this document is the record of the owner's words and answers (§3.1) and of the decisions
D1–D12 (§3.2), both quoted in full. Every other claim cites code.
**Targets:** module `operations` (the CIT board, the new «القطاعات» list), module `atm` (the new board
and its roles screen; this manifest grows and no second one is added,
`apps/api/src/modules/atm/atm.module.ts:1-10`), one Fleet read file, two new pure contract files and
one shared function (`branchChoices`). No setting is added — *since §21 (RT-1), one ATM setting:
`atm.crewJobTitleIds`*. *Since §22 (S14), module `atm` also holds the standing crew: the page
`/atm/standing-crew`, its folder `apps/api/src/modules/atm/standing-crew/`, two collections and one
contracts file (`atm-standing-crew.ts`); no setting, key or page is added.*
**Code anchors:** every claim about existing code cites `file:line` or a symbol on branch
`claude/atm-operations-ecms-442l5r` at `20418203` (= main; the next commit adds only this document).
No value from real data appears here. Names, codes and ids in tests and fixtures are invented
(`ATM-T01`, `CIT-T01` …).

**Revision 4 (2026-12-08), after the owner's report on the built ATM board.** The owner's words:
«دلوقتى فيه اسكرول بيظهر وانا مش عاوز كدا — بيحصل bug فى موضوع المسائى والصباحى دا سواء كنت بختار
صباخى بس او مسائى بس او لمسائى والصباحى — لما بختار عربيه مسائى بيشيل اللون اللى احدد وانا مش عاوز
كدا — عاوز انا اللى احدد اللون بتاع مسائى او الصباحى او المسائى والصباحى كل صف فى العربيه لما يكونه
مع بعض او محطش الوان خالص». What changed:

- **The bug was a crash.** Changing a row's shift changed its column's width, and the shared
  `useSteadyColumns` (`shared/ui/useSteadyColumns.tsx`) set its kept widths through an updater that
  React replayed on a stale base (the resize observer's update in a lower lane, the layout effect's
  synchronous): each replay a new map, each map another layout effect — «Maximum update depth
  exceeded». The hook now decides against the widths it last set and sets the state only on a
  change. Every ATM table that keeps its columns steady (`DataTable steadyColumns`, and the three
  page-level callers) runs this hook; the CIT board's table does not turn it on, so it never crashed.
- **No sideways scroll** with the menu in its narrow strip, measured at 1366–1920px: the shift chip
  shows its icons only (☀ · ☾ · ☀☾, the word in its label and tip), the cells' sides are 2px, the
  «القطاع» box is 7rem below 1750px and «الاتجاه» 7rem below 1440px, the actions' gap 2px. With the
  menu pinned open the board still scrolls, as the CIT board does: the pools' column is the shared
  grid's. *(Revision 6 corrects "1366–1920": both pages still scrolled at 1750–1799 and 1360–1374,
  at a laptop's height, and with a row short of crew — measured and fixed there.)*
- **Every row's colour is picked by hand, or none** — DA-10 reversed, and the type's colour no
  longer paints an ATM row. Any row, morning, evening or «صباحي ومسائي», takes a colour of the whole
  palette or none; a shift switch never touches it; an evening row wears no tone of its own and is
  told by its ☾ chip and its place under its van's main row. The contract's `EVENING_ROW_COLOUR` is
  gone; the shared `RowColourPicker` takes `byHand` (no «لون النوع», «بدون لون» is null; P7 in §10.4),
  the CIT board unchanged. A row saved earlier as `'none'` reads as no colour, and «بدون لون» on it
  changes nothing (`isColourChange`). A tab still open on the page from before this revision sends
  no colour for an evening row, so it clears one when it saves — reload open board tabs after the
  release.

**Revision 5 (2026-12-08), after the owner's next report.** The owner's words: «عاوز كمان رقم العربيه
لو فيه حاجه صباحى فى صف ونفس العربيه مسائى فى صف العربيه تكون اكنها كارد على بعضه وشيل موضوع تغير
لون الصف لو مسائى دا — لما بتكون صف من غير عربيه مبيكونش فيه + لا خليه عادى يبقى فيه ولما احط العربيه
تتحطلهم فيهم الاتنين». The crash he showed (#185 on a shift change) was the build before revision 4,
and the evening tone went with DA-10's revision. What changed:

- **A van's two rows are one card.** When a van's main row is drawn directly above its evening row,
  the «السيارة» cell of the two is one card: one frame over the two cells (`rounded-lg`, the border
  colours of the shared `CELL_BOX`, no fill so each row's own colour shows), the line between them
  hidden in that column only, the van's code and marks drawn once on the top half; the bottom half
  names the van to a screen reader only. The table (`DataTable`) is unchanged: it has no row span, so
  the card is the two cells' halves (`atmCardHalves`, `data-van-pair`, `data-van-card`).
- **«+» on a van-less row too** (DA-9 revised). It adds the row's evening row under it and ties the
  two by a **pair token** (`pairToken`, 32 hex characters the browser mints), so they are drawn, kept
  and moved as one card, as a van's two rows are. A van put on either row goes to both: the morning
  row becomes the van's main row (merged into the van's blank main row when the van has one), the
  evening row its evening row, and the token is dropped — the van ties them from then on. Releasing
  the van ties them by a token again.
- **The pairing is saved.** `pairToken` is stored on the row (null on a row with a van, and on every
  row saved before this revision). On the wire it is optional: a row that does not carry it keeps its
  stored token while its shift is unchanged, a new row gets none, so a tab still open from before this
  revision sends no pair, and one that switches a pair's row unties it rather than storing a pair the
  rule below refuses. Such a tab does still leave out a pair's blank «صباحي» row, which it does not
  count as content, and the whole-day save deletes that row: reload open board tabs after the
  release. The save refuses a van row that carries a token, and a third row on a pair whose shift
  clashes with one already on it (`PAIR_TAKEN`). A blank evening row of a pair is content, so «+»
  then save keeps the pair. On screen a pair is a «صباحي» row and a «مسائي» row only: a «صباحي ومسائي»
  row is tied by no token, and a token no pair answers is sent back as none.
- **«إزالة السيارة»** on a van given here to a pair (or to a row and the evening row «+» added for it)
  takes it off both and ties them again. The rows keep their token on screen while they hold the van
  (never sent), so two rows that each took the van on their own are not tied by it. A rebase under
  another desk's save keeps that desk's pair on a row the planner changed but did not tie or untie.
- What did not change: the cash (CIT) board, the shift rules (D6), the van rules, the export, and a
  van's own «+» (DA-9's van half).

**Revision 6 (2026-12-14), after the owner's report on the standing page.** The owner's words, on
«الطاقم الثابت للصراف الآلي» (`/atm/standing-crew`): «مش عاوز الاسكرول اللى تحت دا». What was measured,
in Chromium over the real stack (api, MongoDB, Redis, Vite) with synthetic data, the menu in its narrow
strip and 15px scrollbars as Chrome draws them on Windows:

- **His screen.** At 1920px, with two vans in the workshop, the table ran 21px past its frame. The tag
  «في الصيانة اليوم» on a workshop van's card (SC-20) was 96px and could not shrink, so the van's column
  needed 103.6px where its header needs 47.2px.
- **Revision 4's "no sideways scroll … at 1366–1920px" was not so**, the tag aside:
  - both pages scrolled at 1750–1799, by up to 50px: every ATM box steps up at 1750 («القطاع»,
    «الاتجاه», «النوع», and the slot box, `CrewPlanSlot.tsx:137`);
  - they scrolled at 1360–1374 with Windows' scrollbars, by up to 14px;
  - at a laptop's height (750px or less on the standing page, 657px on the board) the page frame
    (`BOARD_FRAME`) takes a 15px scrollbar of its own, and the table loses those 15px: the board
    already scrolled at 1366×657 (20px) and 1440×657 (10px);
  - DA-16's ⚠, drawn beside the van's code, added 20px to the column whenever a row holds part of its
    crew, which is normal while planning (the standing page then scrolled at 1440 and 1800 too).

What changed, on the two ATM pages (they draw one body, `AtmCrewPlanBody`):

- **The workshop tag is the wrench alone** (16px, as the not-ATM tag). Its words are its label, its
  tip and a screen reader's (`data-van-workshop`, `AtmCrewPlanBody.tsx:1711-1730`): the shift chip's
  pattern of revision 4. A tip shows to a mouse alone, so the standing page's strip says the words
  too, beside a wrench, while a van of the page is in the workshop (`workshopKey`, `:1934-1936`;
  `data-workshop-legend`, `:2075-2092`): a key to the card's wrench, taking the focus as every chip
  of the strip does, and no count (SC-20 keeps the workshop's count off the standing page).
- **A van's ⚠ sits beside its code, on a line that wraps** (`warn`, `:1618-1636`; `besideCode`,
  `:1649-1650`; `data-van-first-line`, `:1677-1690`). A three-digit code and the ⚠ need 43px and
  the van's column gives 46px or more, so it widens nothing and makes no row taller. Where no code
  stands first it stays on the card's second line, which wraps (`data-van-second-line`, `:1695`, the
  ⚠ at `:1732`; the van-less row's line, `:1780-1785`): an evening half (two lines fit its box), an
  uncoded van (its plate fills the first line), a van-less row (its «بدون سيارة» does). Its role,
  words, tip and two tints (`ON_TINT.short`) are unchanged.
- **Each box takes its larger width only where the table fits it** beside the narrow menu with both
  15px scrollbars, the table's and the frame's, at any height:
  - «القطاع», «الاتجاه» and «النوع» from 1830px, not 1750 (`:1803`, `:1820`, `:1849`);
  - «الاتجاه» 8rem from 1460, not 1440; «النوع» 7rem at 1360–1399;
  - the slot box through `PLAN_TABLE` (`:261-264`): 8.25rem at 1360–1399, 8.75rem at 1440–1459,
    9.75rem at 1750–1829, 10.5rem at 1900–1909. `CrewPlanSlot.tsx` is unchanged, so the CIT pages
    («لوحة التشغيلة», «الطاقم الثابت») keep every width; no file of `modules/operations` or `shared`
    changed.
- **The menu strip fits its icons beside its own scrollbar.** With 15px scrollbars the strip's icon
  column (`Sidebar.tsx:797`, 56px) takes a vertical scrollbar on any screen too short for its icons,
  and its 36px icons, between sides of 8px, ran 6px past the 24px left them: a sideways bar at the
  strip's foot, on the page's bottom edge, at every width — there before this revision, and after
  the table's fix the last thing on these pages that scrolled sideways. The body's frame asks
  (`data-nav-strip-fit`, `AtmCrewPlanBody.tsx:2006-2015`) and the strip's sides become 0
  (`[body:has([data-nav-strip-fit])_&]:px-0`); centred, the icons stand where they stood, with a
  scrollbar or without. An opt-in, as the design's rule asks of a shared piece: every other page
  keeps the strip as it was, the CIT pages among them.

*Revision 6's review (2026-12-14)* changed three of these. The ⚠ first sat on the card's second line
on every row, and made a van's row short of crew a line taller wherever the column held the shift
chip and «⇄» but not the ⚠ too (18 rows of the matrix, by 15.5–18px); the wrench had no words a
keyboard or a finger could reach; and the strip's bar was left. It also re-pointed the anchors into
the body that the fix had moved (S14.4's note, §10.12, §22.17, the review log), and
`standing-doc-anchors.spec.ts` now checks that those of S14.4's note and of §22.17's row for the
body land on the code they name.

**The matrix.** Widths 1280, 1300 and every 10px from 1340 to 1920; heights 900, 750 and 657; the
standing page, the board on a day never saved (the standing crew projected) and on a saved day; every
slot filled, rows short of crew, two workshop vans, the uncoded van, evening rows, off-roster,
not-ATM and van-less rows, three-digit codes (549 cells). Before: the standing page scrolled at
1360–1520, 1700–1870 and 1900–1920, by up to 125px; the board at 1360–1400, 1440–1460 and
1750–1810, by up to 65px. After, measured again with the review's changes: no cell scrolls, and the
tightest room left is 7.4px (1360px and 1460px at a laptop's height); nothing else on the page
scrolls sideways, the menu strip's bar gone from every cell; with scrollbars that take no room (84
cells) the tightest room is 37.5px. In no cell does the ⚠ make a row of a van with a code taller.
Where it stays on the second line it still costs a line: on the uncoded van (+16–18px, on the
standing page and the projected board, at 26–28 of the 61 widths, where the column holds the plate
and the second line's three marks but not the ⚠ too) and on the saved board's van-less rows (+18px
at 1360, 1460 and 1700, and at four more widths at a laptop's height). Against the fix before its review, on the same stack (13 widths, heights
900 and 657, the three views: 78 cells), 45 cells are 4–65.5px shorter, 27 the same and 6 taller:
on the saved board at 1440, 1520 and 1880, two fully crewed vans off the day's roster («إضافية»)
take a second line of tags (+18px each). There the table has room to spare and keeps the column
shares of its first draw (`steadyColumns`), which leave the van's column 2px short of those two
cards; before the review a third such van, short of crew, held its ⚠ on its second line and so
made the column that much wider (and took the second line itself).

**Not covered.** A van code with letters (Fleet takes up to 20 characters) does not wrap, and the
table still scrolls sideways: with one van renamed «FLT-210» the column grew 25px, and the table
scrolled 3px at 1360, 1460 and 1700, and 12–18px at 1360, 1366 and 1460 at a laptop's height (14 of
32 cells, the same before and after the review). Beside such a code the ⚠ of a van short of crew
wraps under it. The owner's codes are three digits. With the menu pinned open the table still scrolls
(22–156px), as revision 4 recorded and as the CIT board does. Every other page keeps the menu strip's
bar: its fit is these two pages' opt-in.

**On a phone and a tablet, 2026-12-23 (S15, §23).** Below 1280px the board and the standing crew are cards
for a finger, a design the owner approved on a sample; from 1280px they are the table this document
describes. What it says of the table under that width no longer applies. The menu strip's fit above is
asked for by the cards too.

**The lists and the branch, 2026-12-22.** The owner asked for sectors with lines inside them per branch,
types of ATM's own, and October on a board of its own. That design and what it changes here are in
[atm-crew-lists.md](atm-crew-lists.md); the sections it touches carry a dated note (§5.5, §6, §8.3,
§8.5, §22.3, X-9, G-11).

**2026-12-23, §24 (S16).** The owner, on the desktop board: «لما اجدد العربيه بيجيب توقيتتين بس ف انا
عاوز اجيب ال3 توقيتات عادى», and «عاوز زرار ادوس عليه يحمل الطاقم الثابت تلققائى فى اليومى». A van's row
takes any of the three shifts, so a van may be planned for the evening alone (it revises DA-3, DA-7,
DA-8 and DA-9); and «تحميل الطاقم الثابت» puts the standing crew onto a day already saved (it closes
G-38). The sections they touch carry a dated note (§1.4, §8.7, §10.7, §10.9, §10.16, §22.2, §22.3.2,
SC-1, SC-8, §22.8.2, §22.13).

**2026-12-23, §25 (S17).** «عاوز لما اعمل التشغيله يبقى فيه زرار فوق بحدد الوقت اللى المفروض التشغيلة
تروح فيه للقادة والاخصائيين عشان هتظهر عندهم فى الموبايل». A branch chooses one time; from then each
saved day goes out at it, and every leader and specialist on it sees their own row on their home page
and is told. The plan has its first reader downstream (G-14 carries a dated note).

**2026-12-24, §26 (S18).** «يبقى فى اتنين طقم ثابت مش واحد و برضو فى شاشة اليومى يبقى فيه تحميل طقم ثابت واحد
او اتنين / عاوز يبقى فيه اوبشن رابع انه ليس ضمن التشغيله». A branch has two standing crews, the board loads
either, and «القادة والأخصائيون» can say that somebody is not in the crew. The sections it touches carry
a dated note (§8.2, §9.1, §10.8, §10.10, §10.13, §11.4, §22.5, §22.8, §22.10.5, §22.11, §24.2, SC-1, SC-2, SC-6, SC-8, RT-6,
RT-13).

**2026-12-30, §27 (S19).** «عاوز اضيف بعد الاسم nice name اقدر اعمل سيرش به فى التشغيلة او الصيانات او
التغذية يعتبر فى الatm كله». «القادة والأخصائيون» gains a column, «اسم الشهرة», right after the name, and every
search of a person on the ATM screens finds them by it. §8.2, §9.1, §10.4, §10.13, §11.3, §11.4 and App. A.3
and A.4 carry a dated note.

Implementers follow §15: one pull request, eight slices (S0–S7) as commits in order, each with its own
tests.

> **Governing rules (every slice).**
> - «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية». The server decides which branches a
>   caller may read and plan (`apps/api/src/shared/base/branch-scope.ts:1-21`). A branch the browser
>   sends only selects inside that reach. One outside it is refused (400 `OUT_OF_REACH`), never
>   silently widened, and never answered with an empty board. **The one named exception is closed
>   for the board (§17, the owner's answer of 2026-12-02):** the CIT board read sent **without**
>   `branchId` (`GET /operations/crew-board`) answers the company-wide day only to an
>   organization-wide holder of `operationsCrew.view`; anyone else reads only his readable branches
>   (CP-10). `/directory` and `/attendance` without `branchId` still answer the company-wide pool to
>   every reader: the screens that read them were not in the owner's question (CP-11; K-12, G-4,
>   §14.3 question 15). Since the code review of 2026-12-02 every pool, the unbranched one included,
>   leaves ATM's staff out (§16.3).
> - **The CIT board changes only where the owner asked:** C1 (cash vans and cash people only) and the
>   split per branch. Every reader of `operations_crew_assignments` after the board keeps reading every
>   row of the day as today (secured distribution, secured handover, the day board, leg assignment,
>   the captain's app; §7.9) — **since §17** but «توزيع المحصنات»'s read for a reader of the crew
>   board, which the server answers with one branch's vans (CP-3). Q11 (one person, one row per day)
>   stays company-wide.
> - **The ATM changes stay on ATM.** Every shared web piece the ATM page **changes** gains an opt-in
>   prop whose default is today's behaviour (§10.4); the other shared pieces it reuses are not edited.
> - No behaviour nobody asked for, no legacy feature removed, no invented data. Where the code has no
>   answer, the gap is written down (§14.2), not guessed.
> - **Concurrency.** A guard that an index or a version can hold is checked by the write that depends
>   on it, inside the same transaction (the settlements rule,
>   `docs/12-planning/atm-settlements-phase1.md:36-39`): `ux_day_vehicle` and Q11's end-state read on
>   CIT; `ux_date_vehicle_slot` and the per-(branch, date) version on ATM. The facts Fleet and HR own
>   are read **before** the transaction, as today's CIT save reads them (T2–T4, §7.6): a van's branch,
>   kind, activity and workshop; a person's existence, HR branch, department and absence. Those checks
>   are hints for the refusal's wording, not guards. ATM's check that another branch has not seated the
>   same person in the same shift (DA-18) is best-effort (G-20).
> - UI strings are ar + en, in formal Arabic (`scripts/check-formal-arabic.mjs:50-58`). `PageHeader`
>   has no subtitle. The owner's word «شفت» is written «وردية» on screen, the word ATM already uses for
>   its two windows («الوردية», `packages/contracts/src/modules/atm.ts:1008-1021`).
> - `/home/user/ATM` and `/home/user/Automation` are read-only and are not touched.

---

## Contents

1. Scope and non-goals
2. Architecture
3. Binding sources — the owner's words and D1–D12
4. Decisions of this spec — corrections (X), resolutions (R), CIT (DC) and ATM (DA) designer decisions
5. Classification — vans by Fleet «التشغيل», people by HR departments
6. «القطاعات» — the Sectors list
7. The CIT board per branch, cash only
8. The ATM board — data model and API
9. «القادة والأخصائيون» — the roles screen
10. Web
11. Permissions, navigation, realtime, audit, indexes
12. Tests
13. Rollout, CHANGELOG and documentation
14. Risks, gaps and owner questions
15. Implementation slices, in order
16. S8 — CIT/ATM separation
17. The crew-picking screens per branch
18. The crew job titles, and the day box without its words (S10) — superseded by §20 except JT-9
19. The crew pages open on a branch (S11)
20. The crew roles set by hand (S12)
21. The ATM crew by job title, and the reserve (S13)
22. The ATM standing crew («الطاقم الثابت»), shown by itself on every unsaved day (S14) — built (as built: §22.17)
23. The board and the standing crew on a phone and a tablet (S15) — built
24. Every shift on a van's row, and the standing crew loaded onto a saved day (S16) — built
25. When the plan goes out to its crew: «وقت نزول التشغيلة» (S17) — built
26. Two standing crews, and who is not in the crew (S18) — built
27. «اسم الشهرة»: what the desk calls a person (S19) — built
- Appendix A. i18n keys (ar + en)
- Appendix B. Code bodies
- Appendix C. Existing specs each slice edits
- Review log

## ID legend

| ID | Family | Defined in |
|---|---|---|
| A1–A5, B1–B3, C1 | the owner's numbered requests | §3.1 |
| Q-scope, Q-sector, Q-shifts, Q-when, Q-class | the owner's answers (2026-12-01) | §3.1 |
| Q-pickers | the owner's answer on the crew-picking screens (2026-12-02) | §3.1, §17.1 |
| JT-words, JT-titles | the owner's request on the day box's words and the crew job titles (2026-12-06); JT-titles superseded by §20 | §3.1, §18.1 |
| OB-open, OB-cit | the owner's request that the crew pages open with data at once, and his answer for cash transfer (2026-12-06) | §3.1, §19.1 |
| RH-cit, RH-cit-read, RH-told, RH-atm | the owner's words replacing the crew job titles with roles set by hand, as asked and told back (2026-12-06) | §3.1, §20.1 |
| RT-req, RT-slot, RT-set, RT-cit | the owner's request for the ATM crew by job title and the reserve, his two answers, and his word that cash transfer is not changed now (2026-12-08) | §3.1, §21.1 |
| ST-req, ST-shape, ST-shifts, ST-fields, ST-alone, ST-past, ST-off, ST-colour | the owner's request for the ATM standing crew and his answers (2026-12-08; ST-past, ST-off and ST-colour 2026-12-09) | §3.1, §22.1 |
| D1–D12 | the binding decisions | §3.2 |
| X-1…X-14 | where the code disagrees with a decision, and the smallest correction | §4.1 |
| R-1…R-13 | resolutions between the two joined sections | §4.2 |
| DC-1…DC-17 | CIT designer decisions | §4.3 |
| DA-1…DA-24 | ATM designer decisions | §4.4 |
| T1–T20 | today's steps of the CIT save, `plan()` | §7.6 |
| T-1…T-7 | the stage D–E triage's items (not save steps): T-1…T-5 change the implementing session's decisions, T-6 and T-7 are declined Nits | Review log; §3.2's table |
| items 47–50; #1…#46 | the review's merged findings (stages A–C; stages D–E) | Review log |
| A1…A10, B1…B11, D1…D5, IR n, CB n, EY n, RI n, RC n, G1…G11 (in that entry only) | the reviewer items and the re-run's groups of §22's design review — never the owner's A1–A5 and B1–B3, the decisions D1–D12 or the gaps G-n | Review log, "Design review of §22" |
| re-run Z1…Z6, re-run R1…R10 | the re-run's verified findings (zoom-out; implementation readiness), always written with «re-run» — not the resolutions R-1…R-13, nor stage D–E's reviewer items («zoom-out Z6», «readiness R8») | Review log; §3.2's second table |
| P1–P9 | opt-in props on the shared web pieces (P7 `byHand`, 2026-12-08; P8 and P9 from §21, RT-16); P10 is only named, by §22's G-40, and not built | §10.4, §21.2, §22.14 |
| S0–S19 | implementation slices (commits of one pull request; S8 after the owner's request of §16.1, S9 after his answer of §17.1; S10, after the merge of PR #859, after his request of §18.1; S11 after his request of §19.1; S12 after his words of §20.1, replacing S10 but its day box; S13, after the merge of PR #869, after his request of §21.1 — built; S14, seven commits S14.1–S14.7, after the merge of PR #883, after his request of §22.1 — built, as built in §22.17) | §15, §16, §17, §18, §19, §20, §21, §22.12 |
| S8-1…S8-10 | S8's decisions | §16.2 |
| CP-1…CP-12 | the crew-picking screens' decisions (S9) | §17.2 |
| JT-1…JT-10 | the crew job titles' decisions (S10) — superseded by §20 but JT-9 | §18.2 |
| OB-1…OB-7 | where the crew pages open (S11) | §19.2 |
| RM-1…RM-9 | the crew roles set by hand (S12) | §20.2 |
| RT-1…RT-17 | the ATM crew by job title, and the reserve (S13) | §21.2 |
| SC-1…SC-28 | the ATM standing crew (S14) | §22.4 |
| RL-1…RL-9 | when the plan goes out to its crew (S17) | §25.1 |
| TW-1…TW-9 | the two standing crews, and who is not in the crew (S18) | §26.1, §26.3 |
| NN-1…NN-8 | the nickname (S19) | §27.1 |
| save step 1…10; standing step 1…8 | the ATM board's save steps (`POST /atm/crew-board`) as §22 numbers them; the steps of §22's standing save (`POST /atm/standing-crew`) — not T1–T20 | §22.3.3, §22.7.3 |
| K-1…K-14 | risks (K-13, K-14 from §22) | §14.1, §22.6.4 |
| G-1…G-43 | gaps: questions the code and the owner have not answered (G-19 retired in revision 3; G-22, G-23 from S8, G-22 closed by the code review of 2026-12-02; G-24 from that review; G-4 closed by §17; G-25, G-26 from §17; G-27, G-28 from §18, closed as moot by §20; G-29 from §20; G-30…G-34 from §21; G-35 from the code review of §21, which folded G-32 into it; G-13 reopened and decided by the owner, designed in §22; G-36…G-40 from §22, G-36 decided by the owner; G-41 from the code review of §22, closed on the standing page by its second) | §14.2, §16.8, §17.7, §18.8, §20.8, §21.12, §22.14 |
| F-1…F-6 | follow-ups, not in this work | §14.4 |
| questions 1–22 | the owner questions of §14.3's batch (19–22 from §22: 19, 21 and 22 answered by the owner on 2026-12-09, 20 with its default) | §14.3, §21.12, §22.15 |
| D-M1…D-M8, DM-n | decisions of the ATM map spec | `docs/12-planning/atm-map-zones.md` §2 |
| PC-12 | the decision that wrote the branch-scope rule once in `shared/base` | `docs/12-planning/administration-module-decisions-and-phases.md:97` |
| ADR-n | an architecture decision record | `docs/03-decisions/ADR-n-*.md` |
| Q11 | CIT rule: one person, one row per operating day | `packages/contracts/src/modules/operations.ts:2706-2725` |
| Round N | a numbered batch of owner requests on the CIT board, as the code comments cite it («ROUND 24», `crew.service.ts:510`) | code comments |

## Glossary

Arabic terms appear in «» everywhere in this document. A route is given where the term is a screen.

| Arabic | English (this document) | Route or code |
|---|---|---|
| «لوحة التشغيلة» | the CIT board (cash-in-transit crew board) | `/operations/crew-board`, `CrewBoardPage.tsx` |
| «لوحة تشغيلة الصراف الآلي» | the ATM board (ATM crew board) | `/atm/crew-board` (new) |
| «القادة والأخصائيون» | the roles screen | `/atm/crew-roles` (new) |
| «موظفو الصراف الآلي — قائمة القائد» | the ATM staff card (exists): the departments the maintenance leader pickers and, from this work, the ATM board and the roles screen draw from | `/atm/settings`; setting `atm.maintenanceLeaderDepartmentIds` |
| «البيانات المرجعية» | reference data | `/operations/catalogs` |
| «المناطق» | areas; the CIT direction list | `operations_areas` |
| «القطاعات» / «القطاع» | sectors / sector (the new list; not the ATM map's zones, R-13) | `operations_sectors` (new) |
| «أنواع التشغيل» / «النوع» | shift types / a row's type | `operations_shift_types` |
| «الاتجاه» · «التوقيت» · «اللون» | a row's direction (free text or an area) · planned time (free text) · hand-picked row colour | crew row fields |
| «الحركة» | Fleet | module `fleet` |
| «التشغيل» | a Fleet vehicle's operation (cash, ATM, other) | `vehicle.operationId` → Fleet `operation` catalog |
| «تعيين السيارات» | the Fleet roster: Fleet's duty rows of the day | `fleet_duty_assignments` |
| «الفرع» | branch; the in-page branch selector | `?branch=` |
| «بدون سيارة» | (1) a **van-less row** («بدون سيارة (n)»: `vehicleId: null`); (2) the **free-car list** a van-less row picks from | `vehiclelessRows`; `freeVehicles` / `freeVans` |
| «صيانة» | in Fleet's workshop that day | `fleetVehiclesInWorkshop` |
| «متطلبات الطاقم» | crew requirement flags (captain, specialist, weapon, licences …) | `operations_crew_requirements` |
| «كشف الأطقم» | the crew roster screen, where the flags are set | `/operations/requirements` |
| «إدارات العمليات» | the CIT crew-departments screen | `/operations/crew-departments`; setting `operations.crewDepartmentIds` |
| «الطاقم الثابت» | standing crew: a van's usual crew, loaded onto a day; on ATM (§22, built), shown by itself on every day not yet saved | `/operations/standing-crew`; ATM: `/atm/standing-crew` (§22) |
| «محصنة» / «محصنات» | a secured shipment / secured shipments, carried by a crew row as legs | `/operations/secured` |
| «توزيع المحصنات» | secured distribution: the day's secured shipments onto the day's vans | `/operations/secured/distribution` |
| «تسليم المحصنات» | secured handover: each van's load handed over | `/operations/vault/handover` |
| «تعيين طاقم التسليم» | the assign-delivery-crew dialog | `AssignDeliveryCrewDialog.tsx` |
| «ألوان الأنواع» | the types' colours dialog on the CIT board | `CrewBoardPage.tsx:2362-2372` |
| «وردية» · «صباحي» · «مسائي» · «صباحي ومسائي» | shift · morning · evening · both (one row, the same crew both shifts) | `AtmCrewShift` |
| «قائد» · «أخصائي» | leader · specialist (ATM board); on the CIT board «قائد» is the captain | §5.6 |

| Term | Meaning |
|---|---|
| van, car, vehicle | One Fleet vehicle. "Van" is one a crew row holds or may hold; "car" is any vehicle on the free-car list; the code says `vehicle`. |
| Fleet roster | Fleet's duty rows of the day («تعيين السيارات»). A **roster van** has one; an **off-roster van** was given to a row from the free-car list (Round 24). |
| crew list | The people a board's pools offer. CIT: the CIT crew departments, or (none ticked) whoever holds a requirements row (`rosterIsDerived`, `crew-requirements.service.ts:246-256`). ATM: §5.5. |
| CIT row and slots | One row per van per day (or a van-less row): three slots, «القائد» (captain) and «أخصائي 1»/«أخصائي 2», each up to `CREW_SLOT_CAPACITY` = 2 people (`operations.ts:2094`); a person's role is captain, specialist or dual (`crewRoleOf`, `operations.ts:2115-2122`). Fields: direction, planned time, type, row colour, notes. |
| blank row | A saved CIT row with nobody in any slot and no direction, time, notes, type or colour (`isBlankRow`, `crew.service.ts:212-218`). |
| leg | One shipment assignment carried by a crew row (`operationsShipmentAssignmentRepository.countLiveByCrew`); a row that carries a live leg is not removed (T8). |
| row R takes van V | A saved row given a van it did not hold: the row keeps its id and its legs take the van (`crew.service.ts:958-981`, «ROUND 24 — X TAKES V»). |
| released holder | A roster van's blank row with no leg, soft-deleted in the same save so another row can take its van (T11). |
| newly placed | A van or person a row did not hold before this save (`takesVan`, `seatedOf`; T10, T12). Only newly placed vans and people are asked the new branch, kind and department rules. |
| desk | The people planning one branch's board together; "another desk" = another browser tab or person saving the same board. |
| organization-wide holder | A caller whose granted scope for the key is `organization`, read from `ctx.permissions` before the top bar narrows it. |
| top bar | The command bar's branch switcher; it can only narrow an organization-wide grant (`shared/types/index.ts:219-231`, `BranchSwitcher.tsx:20-41`). |
| branch copy, widening | ADR-031: one company department is one record per branch. Two units are copies of one department when they share a catalog entry or, never linked, the same folded name (`orgUnitGroupKeys`; `crew-departments.ts:9-11`). **Widening** a saved list of unit ids adds every active copy of the same departments (`expandOrgUnitSelection`, `packages/contracts/src/platform/org-unit-groups.ts:110`). **Raw** ids are the units as saved, one branch each. |
| ATM branch link | An ATM-only setting (`atm.branchLinks`): a linked **source** branch works as its **target** — on `/atm` routes a caller placed in the source is read as placed in the target, and rows filed under either are the target's (`atm/branch-links/link-context.ts:1-22`; `branchesFiledAs`, `linkedBranchOf`, `atm/shared/atm-context.ts:125-138`). The owner asked for it so two branches that work as one see each other's work. CIT has no links. |
| work branch | The one branch an ATM page works in when the request names none (`resolveWorkBranch`, `shared/base/branch-scope.ts:107-125`); blocked → 422 `ATM_WORK_BRANCH_REQUIRED` (`CHOOSE_BRANCH` / `NO_BRANCH`). The crew board and the roles screen do not use it: their reads require `branchId` (§8.5). |
| uncoded / unidentified car | Uncoded: its Fleet code names nothing («0», «00»), so it is named by plate and type (`uncodedOf`). Unidentified: code and plate both name nothing; left off the free-car list and counted (`isUnidentified`; Round 32). |
| free-car groups | The free-car list's groups, in order: `roster`, `cashTransfer` (the cash setting's operations), `standing`, `other`, `uncoded` (`OPERATIONS_CREW_FREE_VEHICLE_GROUPS`, `operations.ts:2342-2361`). |
| Layer 3 | `shared/`, the layer below platform and modules (`docs/02-architecture/module-structure.md:13, 122`). |

---

## 1. Scope and non-goals

### 1.1 The problem and what v1 is for

- **CIT.** The CIT board shows one company-wide day, offers every car and every crew department's
  staff, ATM staff included (§1.3). The owner asked for cash vans and cash people only (C1) and one
  branch per board (Q-scope, Q-when).
- **ATM.** ATM has no crew planning screen. v1's output is the plan itself: the board on screen, and
  its Excel file, for the desks to read and hand on. Nothing downstream reads the ATM plan yet (G-14) —
  *since §25 (2026-12-23) its own crew does*.

### 1.2 What this builds

1. **The CIT board per branch, cash only** (`/operations/crew-board`, D1–D4): one branch at a time,
   chosen in a «الفرع» selector; only cash vans (Fleet «التشغيل», X-1) on its rows, on its free-car
   list and in the save; only the branch's staff of the CIT crew departments in its pools, and, on an
   install that ticks none, ATM-named departments left out (DC-17). The save asks a new seat its HR
   branch and, on an install that ticks none, whether its department is named for ATM; it checks no
   CIT department (DC-9). **Since S8 (§16):** never an ATM van (Fleet's ATM «التشغيل», even named by
   the cash setting) and nobody of ATM's staff list, on every install — on the board, «الطاقم الثابت»
   and «كشف الأطقم».
2. **«القطاعات»** (D5): a new tab of «البيانات المرجعية» (`/operations/catalogs`), the last one
   (X-14), built as «أنواع التشغيل»: name, English name, dragged order, archive/restore, no delete,
   no seed.
3. **«لوحة تشغيلة الصراف الآلي»** (`/atm/crew-board`, D6–D12): one branch, one day. Each ATM van of
   the branch opens as a morning row; «+» beside its bin adds the evening row under it, its ☾
   chip on it; a row may instead be «صباحي ومسائي». Columns «السيارة · القائد · أخصائي 1 · أخصائي 2 ·
   القطاع · الاتجاه · التوقيت · النوع · اللون/الحذف/+». One person per slot; a specialist may lead, a
   leader never takes a specialist's slot. Pools with their search only. No notes.
4. **«القادة والأخصائيون»** (`/atm/crew-roles`, D9): every ATM person of the branch with «قائد» /
   «أخصائي», a search, the branch selector.
5. **The ATM crew list** (D8, R-5): the ATM board and the roles screen offer the people the
   maintenance leader pickers already offer — the existing setting
   `atm.maintenanceLeaderDepartmentIds`, ticked on `/atm/settings` «موظفو الصراف الآلي — قائمة القائد»,
   read as the leader list reads it — each in their branch. No setting, card or endpoint is added.

### 1.3 The CIT board today (what changes against)

| Part | What the code does | Evidence |
|---|---|---|
| Row and slots | One row per van per day, or a van-less row. Three slots: captain, specialist 1, specialist 2, each up to 2 people. Roles captain / specialist / dual; captain slot ← captain or dual, specialist slots ← specialist or dual. Direction (free text or an area), planned time (free text), type («النوع»), row colour, notes. | `crew/crew-assignment.model.ts:40-84`; `CREW_SLOT_CAPACITY`, `crewRoleOf`, `fitsCrewSlot` (`packages/contracts/src/modules/operations.ts:2094, 2115-2133`) |
| Grants | `authorize(key)` checks only that the key is held; the grant's scope is never read on the crew routes. | `apps/api/src/platform/rbac/rbac.middleware.ts:25-44`; `hasPermission` = `Object.hasOwn` (`apps/api/src/shared/types/index.ts:103-104`); `operations/crew/crew.routes.ts:30-53` |
| Repository | Organization-wide: no scope fields. | `crew/crew-assignment.repository.ts:12-14` |
| Board read | `board(date)` takes no caller. Rows: every Fleet roster row of the day, whatever its operation; the off-roster vans a crew row holds; the van-less rows. | `crew/crew.controller.ts:19-22`; `crew/crew.service.ts:276-417` |
| Free-car list | Every active car with no crew that day. The cash setting only groups the list; it removes no car. | `crew.service.ts:293-307, 327-332, 436-472`; contract `operations.ts:2342-2361` |
| Pool | `directory(date)` takes no caller: the HR employees of `operations.crewDepartmentIds`, widened to every branch copy; none ticked → whoever holds a requirements row. Nothing leaves ATM staff out of that fallback. | `crew/crew-requirements.service.ts:213-336` (`:240-256`); `crew/crew-departments.ts:22-29` |
| Save | `plan(input, by)`, steps T1–T20 (§7.6): no branch or department is checked ("no department or other flag is checked", `crew.service.ts:532-534`); an off-roster van must be active and not in the workshop. | `crew.service.ts:496-1035` |
| Realtime | Crew audits carry no branch and the chokepoint forwards none, so only organization-wide holders of `operationsCrew.view` get a live signal. | `crew.service.ts:1007-1014`; `platform/audit/audit.service.ts:180-186`; `platform/realtime/realtime-publisher.ts:27-37, 62-66`; `realtime-rooms.ts:29-34` |

C1 in the code: a roster row is listed whatever its van's operation (`crew.service.ts:382-398`); the
free-car list offers every active car (`fleetActiveVehicles`, `operations/fleet-boundary.ts:35-59`);
the save takes any active off-roster van (T2, T11); the pool takes every employee of a ticked
department, and, with none ticked, anyone who ever got a requirements row, ATM staff included
(`crew-requirements.service.ts:246-256`).

### 1.4 Non-goals (v1) — the one list

- **Not carried onto the ATM board** (D11, DA-11), and told to the owner (§14.5): «ألوان الأنواع» (it
  writes `operationsCatalog.manage`); the direction box's «إضافة إلى القائمة» (it writes
  `/operations/areas`); the «محصنات» counts (ATM carries no secured shipments). Every other mention of
  this list points here. *«الطاقم الثابت» (ATM had none, G-13) was on this list until S14: reopened by
  the owner on 2026-12-08 («/atm/crew-board عاوز اعمل منها الطاقم الثابت برضو»), designed and built in
  §22 — like Fleet's, a page of its own, `/atm/standing-crew`, that the board shows by itself on every
  day not yet saved (SC-1, G-13); since §24.2 a button loads it onto a saved day too.*
- **«الطاقم الثابت» and «كشف الأطقم» on CIT are not split by branch** (D2; F-1). The board only loads
  the branch's standing crews (DC-12). The standing crew screen, its save and its «إضافة سيارة» list
  were unchanged by S0–S7 (F-2); `PUT /operations/crew-board/requirements/:employeeId` («كشف
  الأطقم»'s flag write) stays company-wide (D2). **S8 changes both screens** (§16.3): no ATM van in
  the standing crew's rows or «إضافة سيارة» (still not cash only, F-2), nobody of ATM's staff list in
  either screen's people, and both saves and the flag write refuse them; neither is split by branch.
- **Downstream CIT readers are not narrowed** (D2): secured handover, the day board, leg assignment,
  the captain's app — not by branch. **Since §17 (the owner, 2026-12-02)** the three screens that
  pick a crew («تعيين طاقم التسليم», the shipment form, «توزيع المحصنات») show one branch's crews
  and their saves check the caller's reach, and the unbranched board answers a caller who is not
  organization-wide only his branches (CP-1–CP-10, CP-12; G-4 closed for it); the unbranched pool
  and «حضور الطاقم» are unchanged (CP-11); every pool leaves ATM's staff out (S8 as the code review
  of 2026-12-02 applies it, §16.3).
- **CIT realtime for branch-scoped desks** (R-7, F-5), **the attendance page per branch** (F-3).
- **ATM extras not asked:** a sector → areas link (G-11); a sector filter or a required sector (G-17);
  any reader of the ATM plan downstream (G-14); the crew collections in the branch move «نقل
  البيانات» (G-21; the board reads a linked source's rows without moving them, §8.6).
- **Cross-board double booking** (R-12, G-18).
- `/home/user/ATM` and `/home/user/Automation` are not touched.

---

## 2. Architecture

### 2.1 Components, collections and module crossings

```mermaid
flowchart TB
  subgraph WEB["apps/web"]
    CITW["CIT board page<br/>/operations/crew-board"]
    ATMW["ATM board page<br/>/atm/crew-board"]
    ROLW["Roles screen<br/>/atm/crew-roles"]
    STW["Standing page (§22)<br/>/atm/standing-crew"]
    BODY["AtmCrewPlanBody (§22, SC-26)<br/>the board's body, both pages"]
    CATW["«القطاعات» tab<br/>/operations/catalogs"]
    PIECES["CIT board pieces<br/>opt-in props P1–P6"]
    CITW --> PIECES
    ATMW -.->|"documented web exception, §10.3"| PIECES
    ATMW --> BODY
    STW --> BODY
    BODY -.-> PIECES
  end
  subgraph CON["@ecms/contracts — pure"]
    ATMDEP["atm-departments.ts<br/>isAtmDepartmentName"]
    AVAIL["crewAvailabilityFrom · attendanceBucket"]
    ATMRULES["atm-crew.ts<br/>slot, shift and plan rules"]
  end
  subgraph OPS["module operations"]
    CITAPI["crew/ — board, pool, save<br/>operations_crew_assignments (+ branchId)<br/>crew-branch.ts: cashCrewPlansInBranch"]
    SEC["sectors/<br/>operations_sectors (new)"]
    OCAT["areas · shift types"]
    OFB["fleet-boundary.ts"]
  end
  subgraph ATMM["module atm"]
    ATMAPI["crew/ — board, save<br/>atm_crew_assignments · atm_crew_days"]
    ROLAPI["crew-roles/<br/>atm_crew_roles"]
    STAPI["standing-crew/ (§22) — page, save, projection<br/>atm_standing_crews · atm_standing_crew_heads"]
    LEAD["leaders/ — the leader list's department source, reused"]
    AFB["fleet-boundary.ts"]
    AOB["operations-boundary.ts<br/>catalogs, read-only"]
  end
  subgraph FLT["module fleet"]
    VK["vehicles/vehicle-kinds.ts<br/>the one walker · facts · kinds"]
  end
  subgraph PLAT["platform and shared"]
    SET["platform/settings"]
    DIR["platform/directory — HR"]
    RT["platform/audit + realtime"]
    BS["shared/base/branch-scope.ts<br/>keyReachesBranch (shared/types) · branchChoices"]
  end
  CITW --> CITAPI
  CATW --> SEC
  ATMW --> ATMAPI
  ROLW --> ROLAPI
  STW --> STAPI
  ATMAPI -->|"an unsaved day's projection, §22.6"| STAPI
  STAPI -->|"the save's own checks"| ATMAPI
  STAPI --> AFB
  STAPI --> AOB
  STAPI --> BS
  STAPI --> RT
  CITAPI --> OFB --> VK
  ATMAPI --> AFB --> VK
  ATMAPI --> AOB
  AOB --> SEC
  AOB --> OCAT
  CITAPI -->|"Operations' own keys only"| SET
  ATMAPI --> LEAD
  ROLAPI --> LEAD
  LEAD --> SET
  LEAD --> ATMDEP
  CITAPI --> ATMDEP
  CITAPI --> AVAIL
  ATMAPI --> AVAIL
  ATMAPI --> ATMRULES
  CITAPI --> DIR
  ATMAPI --> DIR
  CITAPI --> BS
  ATMAPI --> BS
  ROLAPI --> BS
  CITAPI --> RT
  ATMAPI --> RT
  ROLAPI --> RT
```

- **Module crossings (§2.3):** Operations → Fleet and ATM → Fleet go through one Fleet file,
  `vehicle-kinds.ts`, each by its own boundary file. ATM → Operations is one read-only boundary over
  the catalogs (areas, sectors, shift types). **Operations imports nothing of ATM.** Until S8 it read
  no ATM setting either: its one ATM fact, whether an HR department is named for ATM, was a pure
  function in contracts, asked only of the unconfigured fallback (R-4, DC-17). **Since S8 (§16,
  S8-4)** it reads one ATM setting, `atm.maintenanceLeaderDepartmentIds`, through `platform/settings`
  by its contracts key (`isSettingDeclared` first), and resolves ATM's staff list with the same pure
  function ATM uses (`atmStaffDepartments`, contracts).
- **One "who is ATM in HR":** the ATM board and the roles screen read the leader list's own
  department source (`atm/leaders/leaders.service.ts:40-56`) over the existing setting (R-5).
- **New collections:** `operations_sectors`; `atm_crew_assignments`, `atm_crew_days` (the plan's
  version head), `atm_crew_roles`. `operations_crew_assignments` gains `branchId`, back-filled at boot
  (DC-6). *Since §22 (S14): `atm_standing_crews` (one standing row per van and van slot, no branch)
  and `atm_standing_crew_heads` (the standing page's per-branch version), in
  `apps/api/src/modules/atm/standing-crew/` (§22.5); the board's read imports its pure projection
  and its repository, and the standing save the board's own checks (`crew-plan-checks.ts`). On the
  web both ATM crew pages render one body, `AtmCrewPlanBody` (§22.8.1).*

### 2.2 The save and realtime paths

```mermaid
sequenceDiagram
  participant W as Board page (CIT or ATM)
  participant S as POST save
  participant H as Fleet · HR · settings
  participant D as Collections
  participant R as Audit + realtime
  W->>S: branchId, date, rows (ATM also sends version and filedAs)
  S->>S: branch rule: 400 OUT_OF_REACH, then 403 (CIT cashCrewPlansInBranch, ATM keyReachesBranch). ATM: filedAs as the board answered it, else 409 stale
  S->>H: van facts and kinds, people (HR branch, department, absence), crew departments — read before the transaction, hints
  S->>D: one transaction. CIT: T6–T19 over this branch's rows, ux_day_vehicle. ATM: the board branch's day-head CAS on version (409 stale), rows of every branch filed as it, other branches' rows (best-effort), deletes → updates → creates, ux_date_vehicle_slot
  S->>R: after commit — audit per row (CIT operations.crewAssignment, ATM atm.crewAssignment), and ATM signals atm.crewBoard with branchId
  S-->>W: the branch's board and changedCount
  R-->>W: CIT: organization-wide desks refetch. ATM: every desk of the branch refetches ['atm','crewBoard']
```

### 2.3 The module crossings and their lint block

| Edge | File | Takes | Fence |
|---|---|---|---|
| Operations → Fleet | `operations/fleet-boundary.ts` (exists) | re-exports Fleet's `vehicle-kinds.ts` (§5.1); its two vehicle reads become wrappers over it | unchanged |
| ATM → Fleet | `atm/fleet-boundary.ts` (new) | §5.3, read functions only | the new ATM lint block |
| ATM → Operations | `atm/operations-boundary.ts` (new) | areas (names and the direction store rule), sectors, shift types (§8.3) | the new ATM lint block |
| Operations → ATM | none | nothing of ATM's code: the pure `isAtmDepartmentName` and, since S8, `atmStaffDepartments` come from contracts; since S8 one ATM setting is read through `platform/settings` by its contracts key (§16, S8-4; `cross-module-dependency-audit.md` §1.1) — before S8 none was (R-4) | — |

**The new ATM lint block** — `eslint.config.js`, after the IT block (`:184-214`), one block: `files:
['apps/api/src/modules/atm/**/*.ts']`, ignoring the two ATM boundary files, patterns `**/fleet`,
`**/fleet/**`, `**/operations`, `**/operations/**`, and the platform-automation barrel group, both
patterns, `['**/platform/automation/*', '**/platform/automation/*/**']` with its ADR-018 message,
copied verbatim from the IT block (`:199-203`; the base block's own, `:97-102`), because flat config
replaces a rule's options (the IT block's own warning, `:194-197`). No file under `modules/atm`
imports Fleet or Operations today (grep). The comment at `atm/atm-indexes.ts:1-3` ("ATM imports no
other module") is updated to name the two boundaries. The cross-module audit's edge table
(`docs/12-planning/cross-module-dependency-audit.md` §1.1) gains the rows above (S0, S4).

### 2.4 Alternatives considered

| Question | Options | Chosen, and why |
|---|---|---|
| How the CIT board leaves ATM staff out (D4) | (a) An `operations/atm-boundary.ts` re-exporting an ATM function — a two-way module edge, a lint block, a cycle pin; deleting ATM breaks Operations' compile (`docs/02-architecture/module-structure.md:15`). (b) A query contract ATM registers with the platform (`module-structure.md:84-89`) — a new platform seam for one list of ids. (c) ATM's setting read by its contract key through `platform/settings`, ATM-not-loaded detected by catching `SETTING_UNKNOWN_KEY` (`platform/settings/settings.service.ts:117-121`) — revision 2's choice, the first module reading another module's setting. (d) No ATM read: the configured CIT crew departments already name the cash staff; only the unconfigured fallback, which can hold anyone who ever got a requirements row, drops ATM-named departments by a pure name test in `@ecms/contracts`. | **(d)** (R-4, DC-17). The owner's «القادة والاخصائيين نقل اموال بس» (C1) is met by the ticked «نقل الأموال» departments on the configured path; the fallback is where a leak is possible. No cross-module setting read, no exception used as a probe. **Superseded by S8 (§16, S8-3, S8-4):** the owner asked for no ATM person on any CIT screen («ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm والعكس»), so CIT subtracts ATM's own list on both paths — option (c), with the non-throwing `isSettingDeclared` in place of the exception probe and the list's resolution one pure function in contracts. |
| Who is ATM in HR (D8) | (a) A second setting `atm.crewDepartmentIds` with a card variant, read widened (revision 2). (b) The existing `atm.maintenanceLeaderDepartmentIds`, read as the leader list reads it. | **(b)** (R-5). The setting's own comment: "who staffs the ATM department is one fact about the company" (`atm/atm.settings.ts:41-42`); the owner names one population (A4). One setting, one reading, no card, no widened save cap. Owner question 13 (§14.3). |
| Who may plan a branch (D1) | (a) A crew-only rule `crewActsInBranch` in `shared/base`, an exception to that file's write rule, used by both boards (revision 2). (b) CIT's compatibility rule in Operations (`cashCrewPlansInBranch`), ATM on the shared write rule `keyReachesBranch`. | **(b)** (R-2). Only CIT needs compatibility: today every `operationsCrew.plan` holder plans the whole company (X-3). `atmCrew.*` are new keys with no grants, and ATM settlements write with `keyReachesBranch` alone (`docs/12-planning/atm-settlements-phase1.md:1027-1031`). Layer 3 takes no business rule (`module-structure.md:120-122`). |
| ATM rows under branch links (D8) | (a) Add the crew collections to «نقل البيانات» (`ATM_BRANCH_MOVE_COLLECTIONS`, `packages/contracts/src/modules/atm-settings.ts:313-331`), with clash blockers on (date, van, slot) and on the day head. (b) Read rows through `branchesFiledAs`, as the register does (`atm/register/register.service.ts:240-247`). | **(b)** (X-9, §8.6). The read path exists; the move stays as it is in v1 (G-21). |
| How ATM reads «المناطق», «القطاعات», «أنواع التشغيل» (D5) | (a) A read-only boundary file, lint-fenced — the repo's accepted form (`cross-module-dependency-audit.md:35-51`). (b) A platform query contract per catalog. (c) Copying the lists into ATM — two copies of the owner's data. | **(a).** Three small reads; (b) adds a platform seam the docs sanction but no module uses for a catalog yet; (c) invents data. The boundary takes catalogs only: absence/leave and the uncoded-car helpers come from `platform/directory` and contracts (§8.3). |
| How ATM reads Fleet (D8) | A boundary file over Fleet's `vehicle-kinds.ts` (the IT shape, `apps/api/src/modules/it/fleet-boundary.ts:1-17`), or a platform seam. | The boundary file, as IT, Operations and Gold do (`cross-module-dependency-audit.md` §1.1). |
| Legacy CIT rows without a branch (D2) | (a) Attribute every read (van's branch, else first member's). (b) An idempotent boot back-fill with the same rule. | **(b)** (DC-6). D2's "attributed at read time" is a designer decision, not the owner's (§3.2); the boot back-fill is the module's own pattern (`migrateCrewSlotsToArrays`, `operations.migration.ts:64-152`) and leaves one rule on every read. |
| The ATM web page (D12) | (a) One engine with a board adapter. (b) An ATM page assembled from the CIT pieces. | **(b)** (§10.3). |
| How the work merges (§13.2) | (a) One pull request, S0–S7 as its commits. (b) Two pull requests merged back to back, S0–S3 then S4–S7, so CIT and ATM roll back apart. | **(a).** The owner asked for both boards now and to merge when CI is green (§3.1); a revert of the squash commit is the rollback; a CIT-only rollback, if ever needed, is a targeted revert pull request of the CIT hunks — not a revert of the S2–S3 files, which share files with S0, S1 and S4–S7 (§15, "Files more than one slice edits"). |

---

## 3. Binding sources — the owner's words and D1–D12

### 3.1 The owner's words (verbatim, binding)

**Requests, 2026-12-01.** The English column says what each decides.

| # | Words | What it decides |
|---|---|---|
| — | «operations/crew-board — الشاشة دى عاوز زيها بس للATM بس مع بعض التغيرات» | An ATM board built like the CIT board, with the changes below. |
| A1 | «قبل الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه برضو» | A «القطاع» column before «الاتجاه», read from reference data. |
| A2 | «الملاحظات هنشيلها» | No notes on the ATM board. |
| A3 | «العربية اللى هتظهر الافتراضى انها شفت صباحى ولما ادوس على + اللى جمب اللى بيمسح العربيه يبقى يعتبر فيها صفين الاول الصباحى والتانى المسائى بلون مختلف» | A van opens as its morning row. «+» beside the bin adds its evening row under it, in another colour. Revised 2026-12-08: the colour is the one picked on the row, or none (DA-10). |
| A4 | «العربيات اللى تظهر اللى هى متعينه ATM فقط والقادة والاخصائيين اللى متعينين من الhr انهم ATM» | ATM vans only; leaders and specialists HR places in ATM only. |
| A5 | «الجزء بتاع الفلاتر اللى فوق الاخصائيين والقادة اللى تحت السيرش شيله بس سيب السيرش» | The pools keep their search; the filter row under it is not shown (ATM only). |
| C1 | «وراجع كدا برضو شاشة نقل الاموال تاكد من حاجتين ان العربيات اللى ظاهره هناك نقل اموال بس والقادة والاخصائيين نقل اموال بس» | The CIT board shows cash vans only, and cash leaders and specialists only. |
| B1 | «شاشة ATM عاوز اعدل بس ان القادة واحد بس و أخصائي 1 يبقى 1 بس و أخصائي 2 يبقى 1 بس» | ATM only: one person in each of the three slots. |
| B2 | «وممكن احط اخصائى مكان القائد لكن العكس لا --- التعديلات دى فى ATM بس» | ATM only: a specialist may sit in the leader's slot; a leader may not sit in a specialist's slot. |
| B3 | «وعاوز شاشة اقدر احدد برضو هو اخصائى ولا قائد» | A screen to set whether a person is a leader or a specialist. |

**Answers to the session's questions, 2026-12-01.**

| # | Words | What it decides |
|---|---|---|
| Q-scope | «نقل الاموال و ATM كل فرع لوحده» | Both boards show one branch. |
| Q-sector | «قايمة في البيانات المرجعية» | «القطاعات» is a new list on «البيانات المرجعية» (`/operations/catalogs`), and not the ATM map's zones. Where its tab sits is D5's wording, not the owner's (X-14). |
| Q-shifts | «ممكن نعمل اوبشن لو هو هو الطاقم اللى هيكون صباحى ومسائى نعمل حاجه يبقى ان دا صباحى ومسائى لاكن لو هو عاوز يعمل صفين ل صباحى ومسائى وممكن حد يتكرر الصبح وبليل عادى خليه يتكرر ف صفيين» | Morning row by default; «+» adds the evening row (its colour the one picked on it, or none — DA-10, revised 2026-12-08); the same person may be on both; a row may instead be «صباحي ومسائي». |
| Q-when | «الاتنين مع بعض دلوقتي» | The CIT split ships now, in this same work. |
| Q-class | «مش الحركة فى داتا بتاعت العربيات كلها واقدر افلتر نقل اموال ولا ATM هى دى الداتا اللى انت تعرف منها» | A van is cash or ATM by Fleet's «التشغيل» field, read with Fleet's own classification (`operationKind`, `apps/api/src/modules/fleet/dashboard/dashboard-kinds.ts:22-34`). |

**Request after S7, 2026-12-01** (S8, §16).

| # | Words | What it decides |
|---|---|---|
| S8 | «كشف الطاقم والطاقم الثابت متغيروش ليه ؟ انا اصلا عاوز ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm والعكس فهمت» | No CIT crew screen («لوحة التشغيلة», «الطاقم الثابت», «كشف الأطقم») lists, offers or accepts an ATM van or an ATM person, and the reverse (§16.1). |
| S8-data | «مفيش لسه حاجه اتعملت اصلا» (asked about existing CIT rows or standing crews holding an ATM van or person) | Nothing has been entered: no old data to handle, no migration, no leftover display. |

**Question and answer, 2026-12-02** (§17; G-4).

| # | Words | What it decides |
|---|---|---|
| Q-pickers | «تلات شاشات في نقل الأموال بتختار من الطواقم («تعيين طاقم التسليم»، شاشة الشحنة، «توزيع المحصنات»). النهارده أي حد معاه صلاحية الطواقم بيشوف فيهم طواقم كل الفروع. تحبهم يتقسموا بالفرع زي اللوحة؟» (the question put to the owner) | — |
| Q-pickers (answer) | «يتقسموا بالفرع في نفس الشغل ده» | The three screens show one branch's crews, chosen like the board's, in this same work; their saves follow the caller's reach, and so does the crew board's read that names no branch; the screens the question did not name are unchanged (§17, CP-11). |

**Request, 2026-12-06** (§18), with two screenshots: the bar of «لوحة التشغيلة» («يوم التشغيلة» beside
the date), and HR's «الوظيفة» filter listing «قائد طاقم», «قائد طاقم صراف الى», «أخصائي نقل أموال»,
«اخصائى نقل اموال مندوب خ…», «اخصائى صراف الى», «اخصائى صراف الى ( تحميل )» and «اخصائى صراف الى (
موتوسيـ…» (the two «…» cut off by the screen).

| # | Words | What it decides |
|---|---|---|
| JT-words | «شيل كلمة يوم التشغيلة دى» | The day box of both crew boards draws no «يوم التشغيلة»; the date keeps its accessible name (§18, JT-9). |
| JT-titles | «دى انواع القادة وانواع الاخصائيين اللى انا عاوزخم يظهر فى نقل الاموال و الصراف الالى انت مدخل عدد اكبر من اللى المفروض يكون موجود ف عدل الجزائيه» | Both boards offer only the seven titles' holders, each on his board — the five titles shown in full exactly, the two cut off by their start (JT-1, as narrowed by the code review of §18); the saves refuse anybody else newly placed; the ATM role is the title's unless one is recorded (§18, JT-1…JT-8). **Superseded the same day by RH-cit…RH-atm below (§20).** |

**Request and answer, 2026-12-06** (§19).

| # | Words | What it decides |
|---|---|---|
| OB-open | «atm/crew-board?branch=… atm/crew-roles?branch=… مش عاوز انا لما اختار الفرع يجيب الداتا انا عاوز يجيب على طول على حسب الفرع بتاعه مش لما يختار فاهم على حسب اللى مسموح يجيب الداتا لو اكتر من فرع يقدر يفلتر» | The ATM board and «القادة والأخصائيون» open with data at once, within what the user's grants allow: on the top bar's branch when offered, else his own HR branch when offered, else the first branch «الفرع» lists; «الفرع» stays so that a user of several branches can switch (§19, OB-1…OB-4). It supersedes re-run Z3. |
| OB-cit (question) | whether the cash-transfer side should do the same (the question put to the owner) | — |
| OB-cit (answer) | «أيوه اعمل نفس الكلام في نقل الأموال» | «لوحة التشغيلة» and the three crew-picking screens of §17 open the same way (§19). |

**Words, 2026-12-06** (§20), replacing JT-titles — each as asked or told, in this order.

| # | Words | What it decides |
|---|---|---|
| RH-cit (question) | whether the cash-transfer role should come from the job title like ATM's (the question put to the owner) | — |
| RH-cit (answer) | «احنا عاملين ان الاداره اللى يعلم عليها الناس اللى فيها تظهر فى التشغيله عمتا ايا كان الاداره ايه / طب دلوقتى المفروض هو محدد نقل اموال ك اداره انت بقى المفروض تروح تشوف القادة والاخصائيين وتعلم عليهم فى الشاشة عشان يظهر سواء اى ايا كان بقى المسمى اخصائى اول او تانى او اوا او المهم انه اخصائى و لو قائد علم عليها ائ فهمت ؟» | Cash transfer: the department ticked decides who is listed; the owner marks the leaders and specialists on the screen; the job title decides nothing (§20, RM-1, RM-2). |
| RH-cit-read (question) | whether a title-prefix reading was what he meant (the question put to the owner) | — |
| RH-cit-read (answer) | «وممكن الادراه مفيهاش قائد ولا اخصاشى بس يظهر بقى operations/requirements / وانا اللى احدد مين قائد ومين اخصائى / فى نقل الاموال بس / قولى انت فهمت ايه» | Everybody of the department shows on «كشف الأطقم» (`/operations/requirements`), whatever his title; the owner sets who leads and who is a specialist — on cash transfer (§20, RM-1, RM-2). |
| RH-told (what he was told) | cash transfer — every person of the department ticked on «إدارات العمليات» shows on «كشف الأطقم» whatever his job title; the owner marks «قائد» / «أخصائي» / «قائد أخصائي» by hand; on the board the leaders' column holds those marked leader and the specialists' column those marked specialist; an UNMARKED person does not show on the board until marked (a change: before, he showed under «الأخصائيين») | — |
| RH-told (answer) | «الصراف الالى برضو عاز شاشة يحدد القائد والاخصائى» | ATM too: a screen where he sets the leader and the specialist (§20, RM-4). |
| RH-atm (what he was told) | ATM the same, with departments | — |
| RH-atm (answer) | «لا بس الصراف الالى مش هيختار ادارات هيعلم على الناس بس اللى عنده ان يكون قائد او اخصائى» | ATM picks no departments: its people stay ATM's own staff as resolved before §18 (the leader list's source, «موظفو الصراف الآلي — قائمة القائد», unchanged); he only marks each as leader or specialist on «القادة والأخصائيون» (§20, RM-4…RM-6). |

**What he was told would be built** (the final message, 2026-12-06): no job title anywhere on either
side; cash transfer — the ticked department decides who is in «كشف الأطقم», and he marks the roles
there; ATM — its people as they are, and he marks the roles on «القادة والأخصائيون»; on both boards an
unmarked person does not show until marked; the removal of «يوم التشغيلة» (§18 JT-9) and the default
branch (§19) stay.

**Request and answers, 2026-12-08** (§21), with HR's «الوظيفة» multi-select pasted: fifteen ATM job
titles ticked, «مدير قطاع الصراف الالى» not (the list is in §21.1).

| # | Words | What it decides |
|---|---|---|
| RT-req | «atm/crew-roles عاوز ا ى حد الوظيفة بتاعته فى الوظايف دى ما عدا مدير القطاع يظهر فى شاشة / وانا احدد قائد ولا اخصائى ولا احتياطى / /atm/crew-board دى الاحتياطى يظهر مكان القائد بس فى الاخر خالص لون مختلف عن القادة» | «القادة والأخصائيون» lists everybody holding one of the ticked job titles (every ATM title but the sector manager's), whatever his department; the owner sets each «قائد», «أخصائي» or «احتياطي»; on the ATM board the reserves show in the leaders' pool, at its very end, in a colour of their own (§21, RT-1…RT-13). |
| RT-slot (question) | where a reserve may sit (the question put to the owner) | — |
| RT-slot (answer) | «خانة القائد بس» | A reserve sits in «القائد» only, never «أخصائي 1» or «أخصائي 2» (§21, RT-7). |
| RT-set (question) | how the job titles are chosen (the question put to the owner) | — |
| RT-set (answer) | «أعلّم عليها في الإعدادات» | The titles are a setting he ticks on «إعدادات الصراف الآلي»; a title added later needs no code change (§21, RT-1). |
| RT-cit (later the same day) | «الصراف الالى له قادة واخصائيين لوحدهم اللى انا بعتهم / نقل الاموال ليه قادة واخصائيين تانيين ملكش دعوة به دلوقتى هبقى ابعتهملك» | ATM's leaders and specialists are the titles he sent; cash transfer has other titles, which he will send. Nothing of cash transfer changes now: S8 stays by department (§21, RT-15); until he sends them, G-35. |

**Request and answers, 2026-12-08, and three answers, 2026-12-09** (§22) — the ATM standing crew;
G-13 reopened by the owner. Each as asked or told, in this order.

| # | Words | What it decides |
|---|---|---|
| ST-req (2026-12-08) | «/atm/crew-board عاوز اعمل منها الطاقم الثابت برضو» | A standing crew «الطاقم الثابت» for the ATM board, made from the board (§22, SC-1). It reopens G-13 and supersedes D11's "not carried" for this item. |
| ST-shape (question) | whether it should be cash transfer's «الطاقم الثابت» (a load button on the board) or Fleet's (the question put to the owner) | — |
| ST-shape (answer) | «لا عاوزها زى الحركه كدا» | Like Fleet's «الطقم الثابت» (`/fleet/fixed-roster`; «الحركة» is the Fleet module): a page of its own, and no load button (SC-1). |
| ST-shifts (answer) | «صباحي ومسائي» | Each van has a standing crew for its morning row and, when it has one, its evening row; the day gets both (SC-2). |
| ST-fields (answer) | «كل حاجة في الصف» | The crew, «القطاع», «الاتجاه», «التوقيت», «النوع» and the shift («صباحي ومسائي» included) are kept with the standing crew; recorded at the time as all of these but the row's colour — the colour by ST-colour below (SC-3). |
| ST-alone (answer, on how a day gets it) | «يظهر لوحده زي الحركة» | Read with the request (§22.1): a page shaped like «لوحة تشغيلة الصراف الآلي» (drag and drop) where each van's morning and evening rows are set; every day not yet saved, the board opens with the standing crew by itself, with no load button — computed on each read and never written, Fleet's overlay (`apps/api/src/modules/fleet/roster/roster.service.ts:107-123`); a saved day speaks as stored, even emptied; a day changed and saved changes that day only, and the standing crew stays (SC-8, SC-9, SC-16). |
| ST-past (2026-12-09, question 19) | «الطاقم الثابت بعلامة» | A past day nobody saved shows the standing crew as it is now, marked as not a record of that day, read-only (SC-10, G-36). |
| ST-off (2026-12-09, question 21) | «تظهر بطاقمها» | A van with a standing crew that Fleet did not roster that day is brought onto the board with its crew, unless the workshop holds it that day (SC-11). |
| ST-colour (2026-12-09, question 22, asked again after revision 4 made a row's colour hand-picked only) | «يحفظ اللون كمان» | The standing crew keeps the row's colour too, an evening row's included; a day changed and saved changes that day only. It supersedes the earlier record «ما عدا اللون» (SC-3). |

**Approvals, 2026-12-01.** «انطلق» (after the first requests: go). «كمّل، ولما الـ CI يخضر أدمجه»
(continue, and merge once CI is green): the approval to build this scope and merge the pull request
when its checks pass. Implementation starts after this review's fixes (§15).

**Standing rules recorded with the requests** (English in the record): "CIT board behaviour unchanged
except C1 fixes (if leaks found). No changes in ATM legacy repo or Automation. No invented data; GAP
when unclear. Formal Arabic UI."

### 3.2 The decisions D1–D12 (verbatim)

D1–D12 were decided by the implementing session from the owner's words above, inside the scope the
owner approved. They are not the owner's words. Where this spec departs from one, §4.1 says why;
DC-6 replaces D2's read-time attribution with a boot back-fill (§2.4; Review log).

**Decisions changed by the review of stages D–E (2026-12-01).** Each was the implementing session's
own decision (revision 2), and each is changed by the implementing session, for the reason given.
No owner word is changed.

| Decision | Revision 2 | Revision 3 | Why | Where |
|---|---|---|---|---|
| D1 — who may plan a branch (R-2) | One crew-only rule `crewActsInBranch` in `shared/base/branch-scope.ts`, an exception to that file's "finer grants read, and never write" (`:4-8`), used by both boards and the ATM role PUT. | No new rule in `shared/base`. CIT keeps its compatibility rule as `cashCrewPlansInBranch(ctx, branchId)` in `operations/crew/crew-branch.ts`, built from `keyReachesBranch` and `reachOfKey` (`shared/types/index.ts:145, 205-209`). ATM's save, context and role PUT use `keyReachesBranch(ctx, 'atmCrew.plan', b)`. `branchChoices` takes a `canPlan(branchId)` predicate. | Only CIT needs compatibility (today every holder plans the company, X-3). `atmCrew.*` are new keys with no grants, so no planner loses anything; ATM settlements already write this way (`docs/12-planning/atm-settlements-phase1.md:1027-1031`); Layer 3 takes no business rule (`docs/02-architecture/module-structure.md:120-122`). | §7.1, §8.5, App. B.1 |
| D8 — who is ATM in HR (R-5) | A second setting `atm.crewDepartmentIds`, its card variant and endpoints, read widened to every branch copy. | One setting: the existing `atm.maintenanceLeaderDepartmentIds`, read exactly as the leader list reads it (none ticked → every active department named for ATM; ticked → exactly those units). The ATM crew pool is the people the leader pickers already offer, each in their branch. | `atm.settings.ts:41-42`: "who staffs the ATM department is one fact about the company"; the owner names one population («القادة والاخصائيين اللى متعينين من الhr انهم ATM», A4). It removes a setting, a card variant, two endpoints and the widened save's cap. Owner question 13 (§14.3), default applied. | §5.5, §8.4 |
| D4 — CIT people (DC-17) | The CIT pool and save exclude ATM's crew set, read from ATM's setting by its contract key, `SETTING_UNKNOWN_KEY` caught as the ATM-not-loaded probe. | No cross-module setting read. The configured path is not narrowed: the ticked «إدارات العمليات» departments already name the cash staff. The unconfigured fallback (anyone who ever got a requirements row) drops employees whose HR department is named for ATM, by the pure `isAtmDepartmentName` from contracts. | The owner's «القادة والاخصائيين نقل اموال بس» (C1) and the standing rule "C1 fixes (if leaks found)": the fallback is where a leak is possible; an admin's explicit tick rules the configured path, and §13.1 item 3 checks it. | §5.4, §7.11 |
| D8 — branch links on the board's rows (X-9) | `filedAs` applied to people and vans only; rows and the day head read by the board's `branchId` alone. | The rows are read through `branchesFiledAs(links, branchId)`, as the register reads its rows (`atm/register/register.service.ts:240-247`). A save replaces the day's rows of every branch filed as the board's and writes them under the board's branch (the re-run withdrew the re-filing and added a `filedAs` check: next table). The version is the board branch's own day head; a head filed under a linked source is ignored. The branch move «نقل البيانات» does not carry the crew collections in v1 (G-21). | ATM's own rule: rows filed under a source before its link "are the target's until they are moved" (`atm/shared/atm-context.ts:129-138`). Without it, a link saved after a branch planned would hide that branch's plans and make the target's saves refuse rows nobody can see. | §8.2, §8.6, §8.7 |
| D1 — ATM reads (§8.5) | `GET /atm/crew-board` and `GET /atm/crew-roles` without `branchId` fell back to the work branch (`readBranch`), a second default rule beside the context's. | Both require `branchId` (400 when missing), as the writes do. The page sends the context's `defaultBranchId` or the address's branch. | One default rule (`branchChoices`, which since the re-run opens as `resolveWorkBranch` does: next table — and since §19 on the top bar's branch, else the caller's own, else the first listed, OB-1); the endpoints are new and have no caller that omits it. | §8.5, §12.4 case 3 |

**Decisions changed by the re-run (2026-12-01).** The one re-run of the zoom-out and readiness
reviewers (Review log) changed five more of the implementing session's own decisions, each for the
reason given. No owner word is changed.

| Decision | Before the re-run | Now | Why | Where |
|---|---|---|---|---|
| D8 — what an ATM save replaces under branch links (re-run Z1) | A save replaced the live rows of every branch in `filedAs`, guarded only by the board branch's day head. | The board answers its `filedAs`, and the save sends it back. If it differs, as a set, from the current `branchesFiledAs(links, b)`, the save answers 409 `ATM_CREW_PLAN_STALE` and writes nothing (§8.7 step 1). | A link save is a settings write (`atm/branch-links/branch-links.service.ts:56-60`). It moves no day head and sends no crew signal: `platform.setting` invalidates only `['platform','settings']` (`apps/web/src/platform/realtime/invalidation-registry.ts:764`). So a draft read before a link change would still pass the CAS and soft-delete linked rows it never saw. A tab still open on a source that has since been linked, with a version that happens to match, would delete the target's rows. | §8.2, §8.5, §8.6, §8.7, §8.8, §10.7, §10.12, §12.4 case 4, App. A.3 |
| D8 — where a kept ATM row is filed (re-run Z2) | Every row a save wrote was filed under the board's branch, so a kept row filed under a linked source was re-filed under the target and audited. | A kept row keeps its `branchId`. Only a new row is filed under the board's branch. A row filed under a linked source stays there, and the board reads it through `filedAs` (§8.6). | ATM moves filed rows only through «نقل البيانات»: "MOVED, once, by an administrator after a preview" (`atm/branch-links/link-context.ts:10-21`). The register keeps an edited entry where it is filed: "The entry stays where it is filed" (`atm/register/register.service.ts:985-988`). Re-filing was a second, implicit move, and it wrote and audited every source row of the day on any save. | §8.2, §8.7, G-21, §12.4 case 4 |
| D1 — where a one-branch page opens (re-run Z3) | `branchChoices`: the top bar's branch, else the home branch, else the only one, else none. | No home step: the top bar's branch when offered, else the only one, else none. **Superseded by §19 (2026-12-06, OB-1)** — the owner: «مش عاوز انا لما اختار الفرع يجيب الداتا انا عاوز يجيب على طول على حسب الفرع بتاعه مش لما يختار … لو اكتر من فرع يقدر يفلتر», and for cash transfer «أيوه اعمل نفس الكلام في نقل الأموال»: the top bar's branch when offered, else the caller's own HR branch when offered, else the first offered (the first «الفرع» lists), none only when nothing is offered. | `resolveWorkBranch` (`shared/base/branch-scope.ts:101-124`) and the map's `resolveZoneEditBranch` (`atm/map/map-scope.ts:47-61`) have no home step, and the file's header promises "the ONE branch a page works in — written once here" (`:1-2`). An organization-wide caller placed in a branch is asked to choose on settlements and the map, so the crew pages ask too. | §7.1, App. B.2, §12.2, §12.4 case 3; §19 |
| D1 — the remembered branch on the web (re-run R1) | One shared constant, `BOARD_REMEMBERED`, in `operations/lib/crew-branch.ts`. | Each page declares its own literal: `const REMEMBERED_FILTERS = ['branch'] as const;` on both boards and `['branch', 'q']` on the roles screen. In the census, COVERED names the params a page excludes: `['date']` for the two boards and `[]` for the roles screen. | The census reads that literal from each page's own source and fails a page that declares none (`apps/web/src/shared/lib/remembered-filters-coverage.spec.ts:541-547, 575-582`). It checks `read ⊆ remembered ∪ excluded ∪ {page}`. The per-page literal is the established form (`RequirementsPage.tsx:123`, pinned at `requirements-page.spec.tsx:509-510`). | §10.1, §10.2, §10.5, App. C.2, App. C.5 |
| D3 — a van id Fleet does not know (re-run R3) | Unstated. The new check 7e asked for the Fleet branch first, so such an id would have answered `OTHER_BRANCH`. | An id absent from `vanFacts` skips 7e and falls through to today's `NOT_ACTIVE` (`crew.service.ts:682-695`). ATM's step 4 answers the same. | Today's answer is kept, and Round 24 pins it (`apps/api/tests/integration/operations-crew-plan.spec.ts:2385-2394`, a fresh `Types.ObjectId()`). | §7.6, §8.7, §12.3 case 13, App. C.1 |

```text
D1 Per-branch boards (owner). Both /operations/crew-board (CIT) and the new ATM board show ONE branch.
   A user whose grant is branch-scoped sees only branches in reach; an organization-scoped user picks the
   branch (selector in the header, remembered). The branch is resolved and checked SERVER-SIDE (never trust
   a client branchId): ATM via its branch-scope helpers (atm/shared/branch-scope.ts, keyReachesBranch);
   CIT must gain the same server-side reach check for operationsCrew.view/plan (operations has no
   scopeSelector today — design how, reusing the platform's scope tools, without changing other operations
   screens).
D2 CIT rows get `branchId`. Legacy rows (no branchId) are attributed at READ time: the vehicle's branch,
   else the branch of its first crew member; nothing is migrated in bulk. A save writes branchId. Downstream
   readers of operations_crew_assignments (secured distribution, dispatch, day board, assignments, captain
   mobile app) keep reading every row of the day exactly as today — no behaviour change there. One person,
   one row per day (Q11) stays company-wide. Standing crew and «كشف الأطقم» are not split in this work
   (record as follow-up) except that the board only loads/offers the selected branch's vans and people.
D3 CIT vehicles = cash vans only (owner C1). A van is cash when Fleet says so: its «التشغيل» operation is
   in `operations.cashTransferOperationIds` when that setting is non-empty, else Fleet's own name rule
   (dashboard-kinds.ts operationKind → 'cash'). Expose this through Fleet's boundary (Fleet owns the rule;
   do not copy it). Applies to: roster rows offered on the board, the «بدون سيارة» list, and the save
   (a NEWLY placed non-cash van is refused). A row ALREADY SAVED on a non-cash van still shows (nothing
   silently disappears) with a notice so the desk can clear it. If the branch has zero cash vans, the board
   says so and points to the Fleet «التشغيل» field.
D4 CIT people = cash staff only (owner C1): the crew departments setting (operations.crewDepartmentIds),
   restricted to the selected branch, EXCLUDING anyone in the ATM crew departments (D8). Unconfigured
   fallback unchanged.
D5 «القطاعات» reference list (owner): a new catalog kind on /operations/catalogs «البيانات المرجعية» beside
   «المناطق», modelled exactly on «أنواع التشغيل» (shiftTypes): name/nameEn, order (drag), active/archive,
   no delete, no seed, writes operationsCatalog.manage. Used ONLY by the ATM board (the CIT board is
   unchanged apart from D1–D4). The ATM board receives sectors + directions (operations areas) + «النوع»
   (operations shift types) inside its own GET payload through an ATM→Operations read boundary, so ATM
   readers need only the ATM key.
D6 ATM crew board — data: its own collection `atm_crew_assignments` in the ATM module (never the operations
   collection: downstream would leak). Row: branchId, day, vehicleId|null, shift 'morning'|'evening'|'both',
   sectorId|null, direction (string, same rules as CIT), plannedTime, shiftTypeId|null («النوع»), rowColour,
   leaderEmployeeId|null, specialist1EmployeeId|null, specialist2EmployeeId|null (ONE each — owner B1).
   NO notes (owner A2). Uniqueness for live rows with a van: per (day, vehicle) either one 'both' row, or at
   most one 'morning' and one 'evening'. A person may not be in two rows of the SAME shift ('both' counts
   for both); morning and evening may repeat the same person (owner).
D7 ATM slots (owner B1/B2): leader slot accepts a leader OR a specialist; specialist slots accept
   specialists only (a leader may not be placed there). Role comes from D9. A person with no role recorded
   counts as a specialist (the CIT convention).
D8 ATM people: HR employees of the ATM crew departments of the selected branch — a new setting
   `atm.crewDepartmentIds` with a picker card on /atm/settings (pattern: LeaderDepartmentsCard), falling back
   to the departments named «الصراف الآلي»/ATM exactly as atm/leaders/leader-list.ts does. ATM vehicles:
   Fleet operationKind 'atm' (same boundary as D3), active vans of the selected branch. Board rows = Fleet
   duty rows of the day for ATM vans of the branch + saved rows; «بدون سيارة» = the branch's other active
   ATM vans.
D9 ATM roles screen (owner B3): «القادة والأخصائيون» — every ATM person of the branch (D8) with a choice
   قائد / أخصائي, search, branch selector; stored in `atm_crew_roles` (employeeId, role, branchId);
   audited; edit needs atmCrew.plan (CIT precedent: «كشف الأطقم» edits need operationsCrew.plan).
D10 ATM shifts (owner, confirmed): every van shows a MORNING row by default. A «+» button beside the row's
   delete button adds the EVENING row of the same van directly under it, starting empty, drawn in a
   distinct evening tint with an «مسائي» chip. A row's shift can be switched to «صباحي ومسائي» (one row,
   same crew both shifts) when the van has no evening row. Deleting the evening row removes it; the morning
   row stays. Evening tint wins over type/hand-picked colour on evening rows; morning and 'both' rows keep
   the existing colour rules. Legacy ATM shift windows 06:00–16:00 / 16:00–06:00 (contracts atm.ts) are the
   shift meaning.
D11 ATM board — columns: السيارة · القائد · أخصائي 1 · أخصائي 2 · القطاع · الاتجاه · التوقيت · النوع ·
   اللون/الحذف/+ . Pools: leaders/specialists with the SEARCH ONLY — the requirement-flag filter row under
   the search is not shown (owner A5); CIT pools unchanged. Carried over from CIT: day picker + past day
   read-only, counts, add row without a van, Excel export, undo, save with version/rebase, realtime,
   absent/leave warnings, swap. NOT carried in v1 (say so to the owner): standing crew «الطاقم الثابت»
   (ATM has none yet). Permissions: atmCrew.view, atmCrew.plan (new ATM keys, ATM page `atm.crew-board`,
   route /atm/crew-board, roles page /atm/crew-roles, nav under ATM after /atm/control), seeded to
   super-admin only, branch/org scope.
D12 Web strategy: no copy of the 2,400-line CIT page. Either (a) one board engine with a board adapter
   used by both pages, or (b) an ATM page assembled from the CIT pieces with its own row model — the design
   doc must pick one with reasons and a test plan that keeps every CIT spec green. Cross-module web imports
   are a documented exception, stated once in the design.
```

**How this spec applies them** (rule + pointer):

| D | Applied as | Where |
|---|---|---|
| D1 | An in-page «الفرع» selector on both boards and the roles screen, options from the server, narrowed by the top bar (R-1). Operations gains a server-side reach check from shared tools; CIT plans with `cashCrewPlansInBranch`, ATM with `keyReachesBranch` (R-2, changed above). A page opens on the top bar's branch, else the only one (re-run Z3), and each page declares the branch it remembers (both changed by the re-run, above); **since §19 (OB-1)** a page opens on the top bar's branch when offered, else the caller's own HR branch when offered, else the first «الفرع» lists — none only when nothing is offered. | §7.1, §8.5, §10.1, §19 |
| D2 | `branchId` on CIT rows, back-filled at boot (DC-6); opt-in `branchId` on the reads (X-2). | §7.4–§7.9, §7.12 |
| D3 | As written (X-1 for the contract comment). | §5.1–§5.2, §7.10 |
| D4 | Changed above: the ATM exclusion applies to the unconfigured fallback only, by department name (DC-17); with X-4 and X-5. **Changed again by S8:** ATM's own staff list, on every install (§16, S8-2). | §5.4, §7.11, §16 |
| D5 | `operations_sectors`, `/operations/sectors`; the tab is the last one (X-14). | §6, §8.3 |
| D6 | Plus a day head `atm_crew_days` (X-6) and a derived `vanSlot` (X-7). | §8.1–§8.2 |
| D7 | `atmCrewSlotFits`. "No role recorded counts as a specialist": **since §20 only for somebody already seated** — the board's pools offer nobody unrecorded and the save refuses him newly placed (RM-5, RM-6). | §8.1, §20 |
| D8 | Changed above: the existing `atm.maintenanceLeaderDepartmentIds`, read as the leader list reads it, instead of a new setting and card (R-5); ATM branch links for people, vans and the board's rows (X-9), the board's `filedAs` sent back by the save, and a kept row left where it is filed (changed by the re-run). | §5.3, §5.5, §8.4, §8.6, §8.7 |
| D9 | One row per person (X-10). | §9 |
| D10 | As written, except its tint and colour sentences («drawn in a distinct evening tint», «Evening tint wins …»), reversed by the owner on 2026-12-08: DA-10. | §10.9 |
| D11 | As written. Not carried: the one list of §1.4 — but «الطاقم الثابت», which the owner reopened on 2026-12-08 (ST-req): **superseded for that item by §22** (SC-1; S14, built). | §10.8, §11, §22 |
| D12 | **(b)**, with six opt-in props; a seventh, `byHand` (P7), added 2026-12-08. | §10.3–§10.4 |

---

## 4. Decisions of this spec

Each row is the rule and where it is built; the evidence is in the section it points to.

### 4.1 Where the code disagrees with a decision (X-n) — the smallest correction

| # | Decision | What the code says | Correction | Where |
|---|---|---|---|---|
| X-1 | D3 "else Fleet's own name rule" | The contract calls a name match on this setting "legacy bug H5" and empty "NO FILTER" (`packages/contracts/src/modules/operations.ts:2738-2749`). | D3 stands **for the board only**: Q-class chose Fleet's rule. The contract comment is rewritten; the standing crew's «إضافة سيارة» keeps "empty = no filter" (F-2). | §5.2 |
| X-2 | D2 "downstream readers keep reading every row of the day" | Two downstream dialogs read the board endpoint and six screens read the pool endpoint. | `branchId` is opt-in on both reads; without it the answer is company-wide (the pool, like every pool, less ATM's staff: §16.3). **Since §17:** the board's is company-wide only to an organization-wide holder of `operationsCrew.view`, anyone else his readable branches (CP-10); the pool's stays company-wide to every reader (CP-11); the two dialogs and «توزيع المحصنات» read the branched reads (CP-3). | §7.2, §17 |
| X-3 | D1 names only branch- and organization-scoped grants | Scopes are also `own`, `section`, `department` (`packages/contracts/src/common/index.ts:111`); today every holder plans the whole company (`rbac.middleware.ts:25-44`). | CIT plans with `cashCrewPlansInBranch` (Operations) and reads `own` → home; ATM plans with the shared write rule `keyReachesBranch`. | §7.1, R-2 |
| X-4 | D4 "unconfigured fallback unchanged" | The fallback is company-wide and can hold anyone who ever got a requirements row (`crew-requirements.service.ts:249-256`). | The fallback's source is unchanged; the branch filter applies to it, and so does the ATM-name exclusion, which applies to the fallback only (DC-17). | §7.11 |
| X-5 | D4 "restricted to the selected branch" | The save reads a person through the directory seam, which answers `branchId` and `departmentId` (`apps/api/src/platform/directory/index.ts:24-31`). | Pool and save both filter on the employee's HR branch. | §5.4 |
| X-6 | D6/D11 "save with version" over `atm_crew_assignments` alone | D6's person rule spans rows, so no unique index holds it (write skew). | A day head `atm_crew_days` whose `version` every save moves by compare-and-set. | §8.2 |
| X-7 | D6 "either one 'both' row, or at most one 'morning' and one 'evening'" | A unique index on (date, vehicle, shift) lets `morning` and `both` coexist. | A derived `vanSlot` (`main` / `evening`) under a unique partial index. | §8.2 |
| X-8 | D5/D8/D12 "ATM reads Fleet and Operations" | "ATM imports no other module" (`apps/api/src/modules/atm/atm-indexes.ts:1-3`), true today. | Two boundary files of read functions and one lint block. | §2.3 |
| X-9 (**no longer so**: [atm-crew-lists.md](atm-crew-lists.md) CL-1) | D8 "people of the selected branch" | ATM branch links make a source work as its target, and rows filed under the source before its link are the target's until moved (`atm/branch-links/link-context.ts:1-22`; `branchesFiledAs`, `atm/shared/atm-context.ts:129-138`). | "Of the branch" = filed as the branch (`branchesFiledAs`), for people, vans and the board's rows; the day head is the board branch's own (§8.2); the board answers its `filedAs` and the save sends it back (§8.7 step 1); a kept row stays filed where it is. | §5.5, §8.6, §8.7 |
| X-10 | D9 `atm_crew_roles (employeeId, role, branchId)` | A role is a fact about the person, and HR may move the person. | One row per employee; `branchId` records where it was set. | §8.2 |
| X-11 | D11 "swap" carried | `crew-swap.ts` hard-codes CIT's capacity, slot rule and fields (`apps/web/src/modules/operations/lib/crew-swap.ts:45, 60-66, 265, 303`). | A `SwapModel` parameter (P6); ATM swaps only within one shift. | §10.4, §10.12 |
| X-12 | D5 "ATM readers need only the ATM key" + realtime | Catalog topics are joined only by `operationsCatalog.manage` holders (`platform/realtime/realtime-registry.ts:72-78`). | Accepted: catalog edits reach an ATM board live only for holders of both keys. | §11.3 |
| X-13 | D11 "realtime" on a branch-scoped board | Audit signals carry no branch (`platform/audit/audit.service.ts:35-41, 180-186`). | A branch signal topic `atm.crewBoard`. | §11.3 |
| X-14 | D5 "beside «المناطق»" | A new catalog kind goes LAST, "so every bookmarked tab keeps its place" (`apps/web/src/modules/operations/pages/catalogs-page.spec.ts:30-32`, «أنواع التشغيل»'s own precedent). | «القطاعات» is the last tab, after «أنواع التشغيل». | §6.3, App. C.3 |

### 4.2 Resolutions (R-n)

| # | Point | Resolution | Where |
|---|---|---|---|
| R-1 | Where the branch is chosen (D1, D9) | One rule for the three screens: the in-page «الفرع» selector, `?branch=`, remembered, its options from the server and narrowed by the top bar. The ATM map keeps `branch` among its remembered filters (`apps/web/src/modules/atm/pages/MachineMapPage.tsx:164-165, 224-236, 270-281`). The map's zone save is filed under the top-bar branch (DM-12) to stop a tab saving one branch's draft over another; here the branch is in the address and the body, and the ATM version is per (branch, date), so a draft lands only on the branch and version it read. | §7.3, §8.5, §10.1 |
| R-2 | Who may plan a branch | **CIT** plans with `cashCrewPlansInBranch(ctx, branchId)` (`operations/crew/crew-branch.ts`, new; App. B.1): `operationsCrew.plan` reaches the whole branch (`keyReachesBranch`); **or** one of its delegated department copies sits in that branch (`reachOfKey(ctx, key).departments`; a delegate keeps planning the branches the copies sit in); **or** a finer grant with no reach list (department, section, own) acts at home (ATM's `manageActsInBranch` clause, `atm/shared/atm-context.ts:157-169`). It is CIT's compatibility with today, where every holder plans the whole company (X-3, K-3), and only CIT's save and context use it. **ATM** plans with the shared write rule, `keyReachesBranch(ctx, 'atmCrew.plan', b)`, as ATM settlements write (`docs/12-planning/atm-settlements-phase1.md:1027-1031`): `atmCrew.*` are new keys with no grants, so no planner loses anything. The shared rule that finer grants "read, and never write" (`shared/base/branch-scope.ts:4-8`; ATM's header, `atm/shared/branch-scope.ts:7-9`) is unchanged. **Read:** different on purpose for `own` only — CIT reads `own` → home (X-3), because today's `own` holders plan the whole company; ATM reads `own` → nothing (as the map's DM-10). The context's shape and default are one pure shared function, `branchChoices(ctx, readable, canPlan)`, which takes each board's plan rule as a predicate. | §7.1, §8.5 |
| R-3 | The Fleet export | One Fleet file, `apps/api/src/modules/fleet/vehicles/vehicle-kinds.ts`: the operation ids of a kind, the **one** active-vehicle walker (optional operation and branch filters) and the **one** facts reader. Operations' `fleetActiveVehicles` and `fleetActiveVehiclesByIds` become wrappers over them. The cash setting's interplay with Fleet's rule stays in Operations (`crew/cash-vans.ts`). | §5.1–§5.3 |
| R-4 | How the CIT board leaves ATM staff out (D4) | **No module import and no ATM setting read.** On the configured path the departments ticked on «إدارات العمليات» already name the cash staff, so nothing is excluded there. The unconfigured fallback drops employees whose HR department is named for ATM, by the pure `isAtmDepartmentName`, moved to `packages/contracts/src/modules/atm-departments.ts` (DC-17). ATM's only Operations crossing is the catalogs boundary. **Replaced by S8 (§16, S8-2 to S8-4):** still no module import, but ATM's setting is read through `platform/settings` by its contracts key and ATM's staff list (one pure resolution in contracts) is subtracted on every CIT screen, configured or not. | §2.3, §2.4, §5.4, §16 |
| R-5 | Which HR departments are ATM staff (D8) | **One setting, one reading.** The ATM board and the roles screen read the existing `atm.maintenanceLeaderDepartmentIds` exactly as the leader list reads it (`AtmLeadersService.source()`, `atm/leaders/leaders.service.ts:40-56`): none ticked → every active department named for ATM, in every branch; ticked → exactly the ticked units, raw. So the ATM crew pool is the people the leader pickers already offer, filed per branch (§5.5). No second setting and no card. Owner question 13 (§14.3). | §5.5, §8.4 |
| R-6 | Which existing specs change | Per slice, listed in Appendix C. The ATM slices (S4, S6, S7) edit none of the CIT web specs; the catalog-tab case of `operations-i18n.spec.ts` belongs to S1. | App. C |
| R-7 | Live updates for branch-scoped desks | CIT is unchanged (a branch-scoped CIT holder gets no live signal today either, G-5); ATM's board is new and carries a branch signal. The same pattern on CIT is F-5, for the owner. | §7.8, §11.3 |
| R-8 | Operations manifest version, navigation counts | One bump, `0.15.0 → 0.16.0`, by S1; S2 adds a route inside an existing prefix. Only ATM adds navigation rows (161 → 163). | §6.2, §11.1 |
| R-9 | D2 lists the standing crew as "not split" | Consistent with D2's own exception: the board loads only the branch's standing crews (DC-12); the standing crew screen is unchanged (F-1). | §7.12 |
| R-10 | «بدون سيارة (n)» numbering | CIT: day-wide (DC-11). ATM: within its own (branch, date) board (DA-24). | §7.5, §10.7 |
| R-11 | The Excel file name | One gap for both boards (G-6). | §14.2 |
| R-12 | The same person on a CIT row and an ATM row the same day | New seats are disjoint while the two boards' departments do not overlap: on an install with no CIT crew department ticked, the CIT save refuses ATM-named departments (DC-9) and ATM offers only the leader list's departments; on a configured install the two cards' ticks decide, and §13.1 item 3 checks the overlap. A CIT seat held from before can double-book (G-18). **Since S8 (§16):** new seats are disjoint by construction on every install — CIT refuses ATM's own staff list, which is the list the ATM board offers; a seat held from before is left as it is (S8-7; the owner: none exists). | §14.2, §16 |
| R-13 | The word «القطاع» | The ATM map names its zones «قطاع / القطاعات» (D-M1, `docs/12-planning/atm-map-zones.md:83`); the owner chose a separate list (Q-sector). English keeps them apart ("Zones" on the map, "Sectors" here), and the catalog's order hint names the ATM board as its reader. | App. A.4 |

### 4.3 CIT designer decisions (DC-n) — the narrowest choice that keeps D1–D4 true

| # | Decision | Owner source | Why |
|---|---|---|---|
| DC-1 | `branchId` is an optional query parameter on `GET /operations/crew-board` and `GET /operations/crew-board/directory`; absent means today's answer — the governing rule's named exception (K-12), **closed by §17 for the board**: absent, an organization-wide holder of `operationsCrew.view` reads today's board and anyone else his readable branches (CP-10); the pool without it is today's answer to every reader (CP-11, K-12 open for it). The board page always sends it on the POST; a POST without it (a tab opened before the deploy) is filed under the caller's one plannable branch, else 400 `OPERATIONS_CREW_BRANCH_REQUIRED`. A new `GET /operations/crew-board/context` lists the branches. The board's save is branch-checked; `PUT /requirements/:employeeId` («كشف الأطقم») stays company-wide (D2). | Q-scope, Rule | X-2; §7.2. |
| DC-2 | «الفرع» is the first control of the board's filter bar, kept as `?branch=` and remembered with `useRememberedFilters`; its options come from the server's context, which follows the top bar's narrowing. | Q-scope, D1 | The ATM map and register do the same (R-1). |
| DC-3 | Read reach is `crewReadableBranches(ctx)`: `organization` → every active branch, or the top bar's only; `branch` / `department` → the key's reach lists, else home; `section` → home; `own` → home (X-3). | D1 | Built from `scopeSelector` + `branchScopeBranches` (§7.1). |
| DC-4 | Plan reach is `cashCrewPlansInBranch(ctx, X)` (R-2). A save needs read and plan reach. | D1 | §7.1. |
| DC-5 | A branch outside read reach (query or body) → 400 `{ field: 'query.branchId' \| 'body.branchId', code: 'OUT_OF_REACH' }`. Readable but not plannable → 403. | D1 | The shared `narrowToBranch` answer (`shared/base/branch-scope.ts:65-80`; the map's DM-11). |
| DC-6 | A row's branch is its stored `branchId`. An idempotent boot back-fill sets it where the field is absent: the van's Fleet branch (deleted and inactive vans included), else the HR branch of the first crew member in `crewMembers` order (`crew/crew-slots.ts:32-41`), else `null` — **unattributed**. An unattributed row is shown only to an organization-wide holder of `operationsCrew.view`, on whichever branch board they open, tagged «بلا فرع»; their save files it under that branch. | D2 | Nothing silently disappears: an unattributed row can still carry «محصنات», which downstream shows (G-2). One rule on every read (§2.4); history is attributed at back-fill time (K-11). |
| DC-7 | One van, one live row a day stays company-wide (`ux_day_vehicle`, `crew/crew-assignment.model.ts:142-149`). A van held by another branch's row is never offered and never released by this branch's save, even when that row is blank: 409 `OPERATIONS_CREW_VEHICLE_TAKEN`. | D2 | A branch never writes another branch's row. |
| DC-8 | A newly placed van (`takesVan`, T10), on the Fleet roster or not, must have Fleet branch = X (422 `OPERATIONS_CREW_VEHICLE_OTHER_BRANCH`) and be cash (422 `OPERATIONS_CREW_VEHICLE_NOT_CASH`). A van a row already holds is not asked again. **S8 (§16):** an ATM van newly placed is refused first, with its own code (422 `OPERATIONS_CREW_VEHICLE_ATM`), before its branch and its cash. | C1, D1, D3 | Round 24's "a van already held stays" shape. |
| DC-9 | A newly placed person must have HR branch = X (`OTHER_BRANCH`) and, on an install with no CIT crew department ticked, an HR department not named for ATM (`ATM_CREW`, DC-17): 422 `OPERATIONS_CREW_MEMBER_NOT_OFFERED`, detail `code` `OTHER_BRANCH` or `ATM_CREW`. Someone already on that row stays (`seatedOf`, T12). There is still no check that a person sits in the CIT crew departments; the comment at `crew.service.ts:532-534` is amended, not reversed. **S8 (§16) replaces the ATM half:** a newly placed person of ATM's staff list (the list the ATM board offers) is refused on every install, ticked on «إدارات العمليات» or not, first and with its own code (422 `OPERATIONS_CREW_MEMBER_ATM`, detail `ATM_CREW`); `NOT_OFFERED` answers `OTHER_BRANCH` only. | C1, D4 | It enforces the facts the pool applies (DC-10), so the pool and the save agree. A general department gate was never asked and would refuse every specialist without a requirements row on an unconfigured install (`packages/contracts/src/modules/operations-crew-plan.spec.ts:207-211`). |
| DC-10 | The branch pool = (the configured crew list, or the fallback minus the ATM-named departments, DC-17) ∩ HR branch X. Leave out anyone holding a row of another branch's board that day (Q11 would refuse them). A new `seated` list names the people on X's rows who are not in the pool, so their chips have names; they are never offered. **S8 (§16):** the pool is the crew list less ATM's staff list, on the configured path and the fallback alike. | C1, D4 | Without `seated` their chips would read «شخص غير معروف» (`apps/web/src/modules/operations/pages/CrewBoardPage.tsx:502-503`). |
| DC-11 | «بدون سيارة (n)» uses the day-wide number (all branches, in creation order), the number secured distribution and the day board print (`looseNumbersOf`, `operations/shipments/shipment.service.ts:838-853`). The answer carries `looseNumbers` and `looseTotal`. | Rule | Today the number is the row's place among the day's rows (`apps/web/src/modules/operations/lib/crew-plan.ts:1161-1164`), which equals downstream only while the board shows the whole day (G-3). |
| DC-12 | On the board, «الطاقم الثابت» loads only standing crews whose van's Fleet branch is X (`standingVehicleIds`). Standing members not in X's pool are left off, counted and shown in a toast. The standing crew screen is unchanged. **S8 (§16):** never an ATM van's standing crew. | D2 | Otherwise every other branch's standing crew would count as «ظلّ في القائمة» (`apps/web/src/platform/localization/i18n.ts:30978-30979`). |
| DC-13 | A row already saved on a non-cash van is listed with `notCash: true`, an amber tag under the van code, and one notice. Such a row that is blank and carries no leg is not listed: there is nothing to clear. **S8 (§16):** not for an ATM van — a row held on one is never listed, whatever it holds (the owner: none has been entered); any other non-cash van keeps this rule. | C1, D3 | "Nothing silently disappears." |
| DC-14 | When X has no active cash van, the board shows a notice pointing at the «التشغيل» field (a link to `/fleet/vehicles` for a holder of `fleetVehicle.view`). | D3 | Covers an unset setting and a Fleet catalog in which Fleet's rule finds no cash item. |
| DC-15 | The audit of a created row includes `branchId`; an update that files an unattributed row records `branchId: null → X`. Realtime is unchanged (R-7). | — | An audited field change is audited. |
| DC-16 | Changing the branch with unsaved work goes through the leave dialog, as changing the day does (`CrewBoardPage.tsx:1324-1330`). A draft starts again on a new (day, branch) and is never rebased across branches. | D1 | A draft of A must never land on B's rows. |
| DC-17 | The ATM test on CIT is by department name, on the unconfigured fallback only: `atmNamedDepartmentIds()` (new, `operations/crew/crew-departments.ts` beside `resolveCrewDepartmentIds`) = every unit, inactive ones included, whose name `isAtmDepartmentName` (`packages/contracts/src/modules/atm-departments.ts`) reads as ATM; the names come from its own read of `departmentService.options({ includeInactive: true })`, made only on the fallback — `resolveCrewDepartmentIds` makes that call only when a crew department is ticked, and answers `[]` before any read when none is (`crew/crew-departments.ts:22-29`). A configured CIT crew list is not narrowed: the admin's tick on «إدارات العمليات» rules, and §13.1 item 3 checks what is ticked. **Replaced by S8 (§16, S8-2 to S8-5):** the ATM test is ATM's own staff list (`atm.maintenanceLeaderDepartmentIds` as saved, or every ACTIVE department named for ATM), on every install and every CIT screen, resolved by `atmStaffDepartments` (contracts) in `atmStaffDepartmentIds()`; `atmNamedDepartmentIds()` is gone, and inactive units are no longer included (S8-5). | C1, D4 | R-4. The owner's «القادة والاخصائيين نقل اموال بس» is met by the ticked departments when they are ticked; the fallback is where ATM staff can leak. No ATM setting is read. |

### 4.4 ATM designer decisions (DA-n) — the owner and D5–D12 did not fix these

| # | Decision | Owner source | Why |
|---|---|---|---|
| DA-1 | The day is a Cairo calendar string `date: 'YYYY-MM-DD'`; default tomorrow on the Cairo calendar; past = `date < today(Cairo)`. | — | ATM keys days as strings (`atm/settlements/plans/plan.model.ts:27, 51`); the CIT board defaults to tomorrow (`operations/crew/crew.service.ts:179-182`) and locks a past day (T1). |
| DA-2 | The board read, the roles read, the save body and the role PUT all carry `branchId` (a read without one → 400). The branch is resolved through the links, then 400 `OUT_OF_REACH` outside `atmCrew.view` reach; a write then needs `keyReachesBranch(ctx, 'atmCrew.plan', b)` for the resolved branch `b` (403 otherwise, R-2). The module's refiner has already moved every reach a caller holds in a linked source to its target (`actAsLinkedBranch`, `atm/branch-links/link-context.ts:42-67`). | Q-scope | CIT's DC-5, so both boards answer alike. `BRANCH_MISMATCH` (`atm/settlements/shared/settlement-context.ts:99-106`) is not used: no second source of the branch exists to mismatch. |
| DA-3 | Row keys `van:<id>` (the van's main row), `van:<id>:evening`, `loose:<id>`, `new:<n>`. Every van of the board draws a main row: its saved main row, else a blank «صباحي» row — also an off-roster van whose only saved row is its evening row. The evening row is always drawn directly under its van's main row. (Revision 5) Two van-less rows tied by one `pairToken` (a «صباحي» row and its «مسائي» row) are drawn the same way, the evening row directly under its morning row; a van's two rows, and a pair, are drawn as one card in «السيارة» (`atmCardHalves`). A token held by one row alone ties nothing. **Since §24.1 (2026-12-23)** a van draws the blank «صباحي» row only while it has no saved row: a van whose evening row alone is saved draws that row alone. | A3 | CIT's key scheme (`lib/crew-plan.ts:99-104`) plus one form; "directly under". |
| DA-4 | A chip dragged from a seat moves (it leaves that seat). A chip taken from a pool or a slot's list is placed, and leaves only a seat that would clash with the target's shift. | Q-shifts | The only reading under which «ممكن حد يتكرر الصبح وبليل» is reachable by hand and a move is still a move. |
| DA-5 | A drop on a filled slot is refused («الخانة ممتلئة»), never displaces. | B1 | CIT's rule (`crew-plan.ts:220-236`); with one per slot it is the common case. |
| DA-6 | A drop on the row: a leader → the leader's slot; a specialist → «أخصائي 1», then «أخصائي 2». The leader's slot takes a specialist only when aimed at. | B2 | B2 allows it; a drop on the row does not put a specialist in charge unasked. |
| DA-7 | Shift switch: a van's main row toggles «صباحي» ⇄ «صباحي ومسائي» («صباحي ومسائي» refused while the van has an evening row); a van-less row takes any of the three — but a van-less row tied to its evening row (revision 5) keeps «صباحي» («صباحي ومسائي» refused, as on a van with an evening row), and the tied evening row has none; an evening row has none. A switch that would seat a person twice in one shift is refused, naming the person. **Since §24.1 (2026-12-23)** a van's row takes any of the three, as a van-less one; while its evening row is there, «مسائي» and «صباحي ومسائي» are held on its main row. | Q-shifts | D6's two rules, shown on screen before the save refuses them. |
| DA-8 | The bin: a roster van's main row is emptied (its evening row stays); an off-roster van's main row is deleted with its evening row (one step); an evening row and a van-less row are deleted — a van-less row tied to its evening row (revision 5) with that row, in one step, and the tied evening row alone, which unties its morning row. An off-roster van's evening row takes with it the unsaved blank «صباحي» row drawn above it (DA-3, or added when an evening row took the van): alone, that row would be saved as a new row (code review 2026-12-02). **Since §24.1 (2026-12-23)** a roster van's *only* row is emptied, whatever its shift, and one of its two is deleted, so the van keeps the other; no blank row is added for an evening row, so none goes with it. | A3 | CIT's bin (`crew-plan.ts:322-345`); *until §24.1* an evening row never stood without its main row on screen (DA-3). |
| DA-9 | «+» shows on a main row with a van, shift «صباحي», no evening row, while planning — and only on a van the save takes for a new seat (§8.7 step 4): an ATM van of the branch (`isAtmVan`, DA-14), off the roster not in the workshop (code review 2026-12-02). (Revised 2026-12-08, revision 5, the owner: «لما بتكون صف من غير عربيه مبيكونش فيه + لا خليه عادى يبقى فيه».) It also shows on a van-less «صباحي» row not yet tied to an evening row: it adds that row's evening row, tied by a new `pairToken`; a van later put on either row goes to both (`giveAtmVan`). **Since §24.1 (2026-12-23)** it also shows on a van's lone «مسائي» row, and adds its «صباحي» row above it. | A3 | A «صباحي ومسائي» row has no second row to add. |
| DA-10 | (Revised 2026-12-08, the owner: «عاوز انا اللى احدد اللون … او محطش الوان خالص».) Every row — «صباحي», «مسائي» or «صباحي ومسائي», with a van or without — takes the colour picked on it from the whole palette, or none; a shift switch never changes it; the type's colour never paints an ATM row. An evening row wears no tone of its own: its ☾ chip and its place directly under its van's main row tell it. Was: a hatched night tone on evening rows, no picker, `rowColour` null. | A3, D10 | The owner's own words; the chip says the shift without relying on colour. |
| DA-11 | Not carried in v1: the list of §1.4. *«الطاقم الثابت» excepted since §22 (SC-1): the owner asked for it on 2026-12-08.* | D11 | Each writes or reads an Operations surface ATM readers do not hold; the owner is told (§14.5). |
| DA-12 | «تبديل بين سيارتين» only between two rows of the same shift. | — | X-11. |
| DA-13 | Roles: a toggle saves at once (one `PUT` per person, audited), as «متطلبات الطاقم» does (`operations/crew/crew.routes.ts:66-86`). A person with no role recorded shows «أخصائي» with «لم يُحدَّد بعد». (§18 showed his job title's role with «حسب الوظيفة»; **§20 restored this**, and the screen adds that whoever is not set yet is not on the board, RM-7.) | B3 | The rollout must see who is not set yet. |
| DA-14 | A person seated on the day who is no longer of the branch's crew, and a van saved on the day that is no longer an active ATM van of the branch, are still shown on their row, marked, and kept by the save; neither is offered for a new seat. | A4 | D3's "nothing silently disappears", on ATM. |
| DA-15 | Excel adds «الوردية» after «السيارة». | A3 | On paper the two rows of one van are otherwise indistinguishable (a row's colour does not export). |
| DA-16 | A row holding anybody but missing its leader or a specialist shows ⚠; the save never refuses a short crew. | B1 | CIT's mark (`crew-plan.ts:146-149, 436-444`) with one-per-slot counts. |
| DA-17 | Absent / on leave: the pool fades the person, a drop refuses them, the save refuses them only where newly placed; a seat held before the absence stays. | — | CIT's rule (T14; `crew-requirements.service.ts:81-125`), through the same pure decision (`crewAvailabilityFrom`, §8.3). |
| DA-18 | The person-per-shift rule and the van-per-slot rule hold company-wide for the date across ATM boards. The van half is guarded by `ux_date_vehicle_slot` (step 10's E11000 → 409); step 9's van read only words the refusal. The person half is a read inside the save's transaction that another branch's concurrent save does not serialize with, so it is best-effort (G-20). | D6 | One person, one van, whatever ATM board planned them. A new seat is offered only to the board's own people (HR branch filed as the board's), and rows filed under a linked source are read on the target's board (§8.6), so two boards meet on one person only through a seat kept from before: a seat kept across an HR move (DA-14), or a row filed under a branch while a link pointed elsewhere (a link removed or re-pointed since). Across the two boards: R-12. |
| DA-19 | The ATM crew departments are `atm.maintenanceLeaderDepartmentIds`, read raw as the leader list reads it (R-5): a ticked unit is one branch's copy, so a branch whose copy is not ticked has no ATM crew, and its board and roles screen say so (`atm.crew.roster.emptyBranch`, K-10). None ticked → every active department named for ATM, which covers every branch. | D8 | One setting and one reading for "who is ATM in HR" (`atm/atm.settings.ts:41-42`). |
| DA-20 | Audit topics `atm.crewAssignment`, `atm.crewRole`; branch signal `atm.crewBoard`. | — | X-13. |
| DA-21 | No new realtime topic for catalogs; three web rows add `['atm','crewBoard']`. | — | X-12. |
| DA-22 | «الفرع» is the first control of the ATM board's filter bar and of the roles screen's toolbar, `?branch=`, remembered, options from `GET /atm/crew-board/context` (R-1). | Q-scope, D1, D9 | One rule on the two boards. |
| DA-23 | `canPlan` on the board, the context and the roles screen = `!past` (board only) `&& keyReachesBranch(ctx, 'atmCrew.plan', branch)` (R-2). | D1 | The rule the save applies, so a screen never offers a plan the save refuses. |
| DA-24 | The ATM board numbers its van-less rows «بدون سيارة (n)» within its own (branch, date) board, in creation order, then the rows added on screen. (Revision 5) A pair's evening row takes no number of its own: it is named by its morning row's. | — | Nothing downstream reads the ATM plan (R-10, G-14). |

---

## 5. Classification — vans by Fleet «التشغيل», people by HR departments

### 5.1 Vans: one Fleet export — `apps/api/src/modules/fleet/vehicles/vehicle-kinds.ts` (new, Fleet-owned, R-3)

Fleet owns the classification: «التشغيل» is `vehicle.operationId` (`fleet/vehicles/vehicle.model.ts:34,
71`, nullable; index `ix_operation`, `:107`), and its name rule is `operationKind`
(`fleet/dashboard/dashboard-kinds.ts:22-34`; `idsOfKind`, `:63-67`). A van's branch is
`vehicle.branchId` (`vehicle.model.ts:41, 75`: required on create, but rows predating the rule may
still hold `null`). This file is the **only** Fleet vehicle walker and the **only** facts reader both
boards use; neither copies the rule.

```ts
export type { FleetKind } from '../dashboard/dashboard-kinds';            // 'cash' | 'atm'
export interface FleetKindVehicle {
  vehicleId: string; code: string; plateNumber: string; typeId: string;
  branchId: string | null; operationId: string | null; active: boolean;  // active = status 'active' && !isDeleted
}
/** The «التشغيل» items Fleet counts as `kind`: `operationKind` over every live item of kind
 *  'operation' (`fleetCatalogItemRepository.listKind`), archived items included. */
export const fleetOperationIdsOfKind: (kind: FleetKind) => Promise<string[]>;
/** THE walker: every active, non-deleted car, in code order, a full page at a time
 *  (`fleetVehicleRepository.listVehicles`); `operationIds` / `branchIds` narrow it in the query
 *  (`ix_operation`); an empty `operationIds` (or `branchIds`, which `$in: []` answers alike)
 *  answers [] without a read. */
export const fleetKindActiveVehicles: (filter?: {
  operationIds?: readonly string[]; branchIds?: readonly string[];
}) => Promise<FleetKindVehicle[]>;
/** These cars' facts in one read (`findByIdsSystem`), deleted and inactive ones included
 *  (`active: false`). A missing id is absent from the map. */
export const fleetVehicleFactsByIds: (ids: readonly string[]) => Promise<Map<string, FleetKindVehicle>>;
```

`operations/fleet-boundary.ts` (read-only by contract, `:6-8`) re-exports the three (and the types
`FleetKind`, `FleetKindVehicle`), and its own two vehicle reads become wrappers over them, with their
answers unchanged:
- `fleetActiveVehicles()` (`:35-59`) = `fleetKindActiveVehicles()` mapped to `FleetVehicleOption`
  (`:21-26`), which gains `branchId` and `operationId`;
- `fleetActiveVehiclesByIds(ids)` (`:76-85`) = `fleetVehicleFactsByIds(ids)` kept where `active`,
  mapped to id → code.

IT's own walk of the same list (`apps/api/src/modules/it/fleet-boundary.ts`) is not changed by this
work.

Spec `vehicle-kinds.spec.ts`: «نقل أموال», «نقل اموال» and "Cash transit" → cash; «ATM» → atm;
«ملاكى» → neither; **over-inclusion, pinned as Fleet's substring rule** (`dashboard-kinds.ts:29-31`):
«نقل موظفين» → cash, «نقل ATM» → cash (G-10), English "Treatment" → atm; archived items included;
inactive and deleted cars absent from the walk and present (`active: false`) in the facts; a branch
filter; `[]` operation ids → `[]`. The over-inclusion cases are why §13.1 item 1 is a deploy gate.

`docs/12-planning/fleet-module-design.md` §9.4 (the OPS boundary) gains one line naming this file as
Fleet's export for both boards.

### 5.2 The cash rule with the Operations setting — `apps/api/src/modules/operations/crew/cash-vans.ts` (new)

- `cashOperationIds(): Promise<ReadonlySet<string>>` — D3: the setting
  `OperationsSettingKeys.CashTransferOperationIds` when it names anything, else
  `fleetOperationIdsOfKind('cash')` (body: Appendix B.3). `isCashVan(ids, operationId)` — a van with no
  «التشغيل» (`operationId: null`) is never cash (G-1). **S8 (§16, S8-1)** replaces it with
  `cashVanRule(): Promise<{ cash; atm }>`: the same ids less Fleet's ATM ids (`fleetOperationIdsOfKind
  ('atm')`, also answered), even when the setting names an ATM operation, and `isAtmVan(atm,
  operationId)`.
- Read **once per request**: the board, the pool and the save each call it once and pass the set down.
- The setting is Operations' own (`operations/operations.settings.ts:7-18`), so its interplay with
  Fleet's rule lives here, not in Fleet (R-3).
- **X-1.** The contract comment calls a name match "legacy bug H5" and empty "NO FILTER — every vehicle
  is offered" (`packages/contracts/src/modules/operations.ts:2738-2749`; the same stance at
  `apps/api/src/modules/operations/standing-crew/standing-crew.service.ts:193-209`). H5 was an exact
  match on a misspelled word that "never matches real data" (`docs/12-planning/fleet-module-design.md:646`).
  Fleet's rule is a substring test (`dashboard-kinds.ts:29-31`), and Fleet's dashboard already counts
  cash vans with it (`fleet/dashboard/now.service.ts:756-775`). The comment is rewritten (§7.13); the
  setting's description in the settings UI stays true for the standing crew
  (`operations.settings.ts:10-11`).
- The unbranched board keeps its own `designated` grouping exactly as today (`crew.service.ts:303-307`).

### 5.3 ATM vans — `apps/api/src/modules/atm/fleet-boundary.ts` (new, read functions only)

```ts
// The ONE place ATM touches Fleet (this spec §5.3). READ functions only — no repository is exported,
// so ATM holds no Fleet write method (the IT shape, it/fleet-boundary.ts:1-17).
export const atmOperationIds: () => Promise<string[]>;                       // fleetOperationIdsOfKind('atm') — D8
export const atmVans: (branchIds: readonly string[], operationIds: readonly string[]) =>
  Promise<FleetKindVehicle[]>;                                                // fleetKindActiveVehicles({ operationIds, branchIds })
export const vanFacts: (ids: readonly string[]) => Promise<Map<string, FleetKindVehicle>>; // fleetVehicleFactsByIds
/** Fleet's roster («تعيين السيارات») for one day — plain values, never the documents. */
export const dutyRowsOn: (day: Date) => Promise<{ vehicleId: string; dutyAssignmentId: string;
  driverEmployeeIds: string[] }[]>;   // fleetDutyAssignmentRepository.findForDate (roster/duty-assignment.repository.ts:41-47)
export const vansInWorkshop: (ids: readonly string[], day: Date) => Promise<ReadonlySet<string>>;
  // fleetVehicleService.openVisitVehicleIds — Fleet's own seam (operations/fleet-boundary.ts:86-99)
export const vehicleTypeNames: () => Promise<Map<string, LocalizedString>>;  // vehicle-types listAll
```

`day` for Fleet is the Cairo date at UTC midnight (``new Date(`${date}T00:00:00.000Z`)``), the stamp
the roster writes (`fleet/roster/duty-assignment.model.ts:10-11`). G-10: Fleet's rule tests «نقل»
before «ATM» (`dashboard-kinds.ts:30-31`), so an item named «نقل ATM» counts as cash and lands on the
CIT board, never on ATM's.

### 5.4 CIT people — the branch's cash staff

```
pool(X) = ( configured crew list                         crew-requirements.service.ts:249-251
          | fallback − { departmentId ∈ atmNamedDepartmentIds() } )   :252-256 (X-4); DC-17
        ∩ { HR branchId === X }                                      X-5
        − { holds a live row another branch owns today }             DC-10
```

Since S8 (§16): `pool(X) = (configured crew list | fallback) − { departmentId ∈ atmStaffDepartmentIds() }
∩ { HR branchId === X } − { holds a live row another branch owns today }`.

§18 (JT-4) added `… ∩ { a cash-transfer crew job title }`; **§20 removed it** (RM-1): the pool is S8's
again, whatever the job title. What §20 adds is on the board's pools only, not the pool: they list
those marked «قائد» or «أخصائي» on «كشف الأطقم» (RM-2), and the saves refuse a person marked neither
newly placed (RM-3).

- **X-5.** Pool and save filter on the employee's HR branch (`DirectoryEmployee.branchId`). HR keeps
  branch and department in one placement
  (`apps/api/src/modules/hr/employee-management/employees/employee.model.ts:255-258`), so this equals
  "the branch's copies of the crew departments" whenever the placement is consistent, and the pool and
  the save agree even when it is not.
- **Branch copies and widening.** ADR-031
  (`docs/03-decisions/ADR-031-org-units-defined-once-declared-per-branch.md`): one company department
  is one record per branch, its **branch copies**. Two units are copies of one department when they
  share a catalog entry or, never linked, the same folded name (`orgUnitGroupKeys`;
  `crew-departments.ts:9-11`). **Widening** a saved list adds every active copy of its departments —
  today's branches and a branch that adds the department later (`expandOrgUnitSelection`); **raw** ids
  are the units as saved. Operations widens its own setting this way since the owner's report quoted at
  `crew-departments.ts:3-13`. The ATM crew list does not widen (R-5).
- **The ATM test — on the fallback only** (DC-17, R-4; **replaced by S8, §16: ATM's own staff list,
  on both paths, see S8-2 to S8-5**). The configured path (`:249-251`) is not
  narrowed: the departments ticked on «إدارات العمليات» are the cash staff the owner asked for, and an
  admin's tick rules. The unconfigured fallback (`:252-256`, whoever already holds a requirements row)
  drops every employee whose `DirectoryEmployee.departmentId` (`platform/directory/index.ts:24-31`; the
  seam carries the id, not the name) is in `atmNamedDepartmentIds()`, new in
  `operations/crew/crew-departments.ts` beside `resolveCrewDepartmentIds`:
  `(await departmentService.options({ includeInactive: true })).filter((u) => isAtmDepartmentName(u.name)).map((u) => u.id)`
  — `OrgUnitOptionDto.name` is `{ ar, en }` (`packages/contracts/src/platform/organization.ts:402-405`),
  the shape `isAtmDepartmentName` takes. Inactive units are included, so a person left in a retired ATM
  department is still dropped. Its own read (on the fallback `resolveCrewDepartmentIds` reads
  nothing, `crew-departments.ts:22-23`), once per request, only on the fallback, when the pool is
  branched or the save names a new seat. Operations imports nothing from ATM and reads no ATM setting.
- The save asks the same facts of a new seat (DC-9). Nothing else about people changes: absence
  and leave (T14), the role-slot rule (`crew/crew-roles.ts:63-94`), the requirement flags, the CIT
  pools' flag filters (`components/CrewPlanPools.tsx:188-205`; A5 is ATM only), «إدارات العمليات» and
  its card.

### 5.5 ATM people — the leader list's departments, per branch (R-5)

> **Changed 2026-12-22** ([atm-crew-lists.md](atm-crew-lists.md) CL-1, «أكتوبر لوحده»): the crew
> screens do not read `atm.branchLinks`. "Filed as the branch" below is the branch alone.

- **The departments: the leader list's own source.** `AtmLeadersService.source()`
  (`atm/leaders/leaders.service.ts:40-56`) reads `atm.maintenanceLeaderDepartmentIds` at the
  organization subject: ticked → those unit ids as saved, `source: 'configured'`; none ticked → every
  active department `isAtmDepartmentName` reads as ATM, in every branch, `'byName'`; none named →
  `'none'`. S4 removes its `private` and changes nothing else, so the leader pickers, the card and
  `GET/PUT /atm/leaders/departments` answer exactly as before. The ATM board's people are the leader
  pickers' people (`options()`, `:59-62`), filed per branch; once per request.
- **The name test, pure — `packages/contracts/src/modules/atm-departments.ts` (new)**, exported from
  `packages/contracts/src/index.ts` beside the other ATM files (`:79-84`): `isAtmDepartmentName(name)`,
  moved from `atm/leaders/leader-list.ts:31-35` with its folding (`foldArabic`, `ARABIC_ATM`,
  `ENGLISH_ATM`, `:15-28`); `leader-list.ts` re-exports it, so the import at `leaders.service.ts:25`
  and `leader-list.spec.ts` need no change. It moves because Operations' fallback needs it (DC-17); nothing
  else moves. **S8 (§16, S8-3)** adds the list's whole resolution beside it, `atmStaffDepartments`,
  which `source()` and Operations both call.
- **ATM branch links.** The setting `atm.branchLinks` pairs a source branch with a target: the owner
  asked that «فرع أكتوبر» work with «المهندسين» as one (`atm/branch-links/link-context.ts:3-5`). On `/atm`
  routes a caller placed in the source is read as placed in the target, and rows filed under either are
  the target's until moved (`link-context.ts:10-21`), so the target's ATM board offers the source's
  people and vans, and shows the crew rows filed under the source (§8.6). CIT has no links.
- **People of the branch** (X-9): `filedAs = branchesFiledAs(await loadAtmBranchLinks(), branch)`; the
  HR employees of the leader list's `effectiveIds` whose `branchId ∈ filedAs` and who have not exited
  (`listDirectoryEmployeesByDepartment`, `platform/directory/index.ts:473-478`). With ticked units,
  which are raw, a branch whose ATM department copy is not ticked has nobody (DA-19, K-10). The
  derivation lives once in `atm/crew/crew-people.ts`; the board and the roles screen both call it
  (§8.6 step 8). §18 (JT-6) kept only an ATM crew job title; **§20 removed it** (RM-4): the people are
  the leader list's people of the branch again, whatever their title. The board's pools list only
  those whose role is recorded on «القادة والأخصائيون» (RM-5). **Since §21 (RT-4):** while
  `atm.crewJobTitleIds` holds titles, the people are the branch's employed holders of those titles,
  whatever their department; while it is empty, as above.

### 5.6 Leader or specialist — the two boards decide differently

| | CIT (unchanged) | ATM (new, B3/D9) |
|---|---|---|
| Fact | Operations' requirement flags `isCaptain` / `isSpecialist` on «متطلبات الطاقم» (`crew.routes.ts:66-86`; `crew-requirements.service.ts:155-195`) | `atm_crew_roles.role`, set on «القادة والأخصائيون» (§9) |
| Roles | captain, specialist, dual (`crewRoleOf`, `operations.ts:2115-2122`) | leader, specialist; **since §21 (RT-6)** reserve too |
| No row | specialist; **since §20 (RM-2, RM-3)** in neither of the board's pools, and no slot takes him newly — the role is only the one marked | specialist (D7) where he already sits; **since §20 (RM-5, RM-6)** in neither of the board's pools, and the save refuses him newly placed (`NO_ROLE`) — §18's job-title role is gone |
| Slot rule | `fitsCrewSlot`: captain slot ← captain or dual; specialist slots ← specialist or dual (`operations.ts:2132-2133`) | `atmCrewSlotFits`: leader slot ← either; specialist slots ← specialist only (B2); **since §21 (RT-7)** the leader slot also ← a reserve, the specialist slots never |

**Four things called "leader".** (1) The ATM board's «قائد»: role `leader` in `atm_crew_roles`, the
person in the leader slot. (2) The **maintenance leader list**: the names the leader pickers offer when
maintenance is closed and when a replenishment or maintenance is edited (`AtmLeadersService`,
`GET /atm/leaders/options`; drawn from `atm.maintenanceLeaderDepartmentIds`, `atm/atm.settings.ts:31-44`).
(3) ATM Control's route leader: a free-text name on a control route (`AtmControlRouteDto.leaderName`,
`packages/contracts/src/modules/atm-settlements.ts:1453-1464`). (4) CIT's captain, «قائد» on the CIT
board (`isCaptain`). Populations: (1) and (2) are drawn from one setting, so they are the same people
(R-5); (3) is free text; (4) is Operations' crew list. The board writes nothing (2) or (3) reads
(G-14).

---

## 6. «القطاعات» — the Sectors list (D5, A1, Q-sector)

> **Superseded 2026-12-22** by [atm-crew-lists.md](atm-crew-lists.md): each branch has its own sectors,
> with lines inside them, on ATM's page «القطاعات والخطوط» (CL-2, CL-4). The tab, routes, contracts
> and code below are gone (CL-9); the collection `operations_sectors` stays, and ATM's lists were
> copied from it. This section is the record of what was built first.

Built as «أنواع التشغيل» is, file for file (`apps/api/src/modules/operations/shift-types/`), without the
colour, the seed and the «محصنة» lookup.

### 6.1 Contracts — `packages/contracts/src/modules/operations.ts`, after the shift types (`:472-587`)

```ts
// ── Sectors «القطاعات» (2026-12-01 — the ATM crew board's «القطاع») ──
// «قبل الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه برضو» — a catalog on the reference screen,
// its last tab, built as «أنواع التشغيل»: dragged order, archived never deleted, audited, no
// events, no seed (the values are the owner's). Read by the ATM crew board inside its own payload.
export interface OperationsSectorDto {
  id: string; name: string; nameEn: string | null; sortOrder: number | null;
  isActive: boolean; version: number; createdAt: string; updatedAt: string;
}
const sectorCore = {
  name: z.string().trim().min(1).max(60),
  nameEn: z.string().trim().min(1).max(60).nullable().default(null),
  sortOrder: z.number().int().min(0).nullable().optional(),
};
export const CreateOperationsSectorSchema = z.object(sectorCore).strict();               // POST → 201; taken name → 409
export const UpdateOperationsSectorSchema = z.object(sectorCore).partial()
  .extend({ isActive: z.boolean().optional(), version: z.number().int().min(0) }).strict(); // PATCH; no DELETE
export const OrderOperationsSectorsSchema = z.object({ ids: z.array(objectId()).min(1).max(1000)
  .refine((ids) => new Set(ids).size === ids.length, { message: 'A sector is listed twice' }) }).strict(); // PUT /order → 204
```

The list query is the shared `ListOperationsReferenceQuerySchema` (`operations.ts:422-426`).

### 6.2 API — `apps/api/src/modules/operations/sectors/` (new)

| File | Copied from | Differences |
|---|---|---|
| `sector.model.ts` | `shift-type.model.ts:1-65` | `name`, `nameEn`, `sortOrder`, `isActive` + `baseFields`; `ux_name` unique partial `{ isDeleted: false }`; no `colour`, no `seedKey`; collection `operations_sectors`, model `OperationsSector` |
| `sector.repository.ts` | `shift-type.repository.ts:1-74` | `listAll`, `findLiveByIds`, `writeOrder`, `maxOrder`; no `findSecuredType` |
| `sector.service.ts` | `shift-type.service.ts:63-232` | `create`, `list`, `order`, `update`; `bySectorOrder` (sortOrder, then Arabic name); audit `{ moduleId: 'operations', entityType: 'sector', entityId }`, snapshot `name, nameEn, sortOrder, isActive`; no seed |
| `sector.controller.ts` | `shift-type.controller.ts:1-38` | `toSectorDto` in `operations.mappers.ts` beside `toShiftTypeDto` (`:85`) |
| `sector.routes.ts` | `shift-type.routes.ts:26-59` | every route `authenticate`, then: `GET /` → `authorize('operationsCatalog.manage')` only (the CIT board reads no sectors; the ATM board reads them in its payload, D5); `POST /`, `PUT /order` (before `/:id`), `PATCH /:id` → `operationsCatalog.manage` |
| `sector-order.spec.ts` | `shift-type-order.spec.ts` | the same order cases |

A duplicate name answers 409 through the repository's duplicate-key mapping, as the shift types do.

**Manifest** (`operations/operations.module.ts`): `routes` + `{ prefix: '/operations/sectors', router:
buildOperationsSectorsRouter() }` after `/operations/shift-types` (`:247`); `collections` +
`'operations_sectors'` after `'operations_shift_types'` (`:262`); a comment paragraph after Round 20's
(`:231-236`): "adds no permission or page, one prefix and one collection"; `version` `'0.15.0'` →
`'0.16.0'` (`:237`, R-8). The permission label «إدارة البنوك والفروع والعملات»
(`operations.module.ts:59-62`) is already stale and is left as it is (G-16).

**Indexes:** `db:sync-indexes` reaches the model through the manifest's routes
(`apps/api/src/sync-indexes.models.ts:1-17`). Operations' boot repairs only the crew assignments'
indexes (`operations.migration.ts:164-174, 211-215`); the shift types build theirs in their seed
(`shift-type.service.ts:87`, called at `operations.seed.ts:58`). Sectors have no seed, so `seedOperations`
gains one line beside that call, `await OperationsSectorModel.createIndexes()`, so `ux_name` refuses a
duplicate from the first boot (production `autoIndex` is off).

**Realtime:** `'operations.sector': { permission: 'operationsCatalog.manage' }` after
`'operations.shiftType'` (`realtime-registry.ts:78`).

### 6.3 Web — the tab «القطاعات»

| File | Change |
|---|---|
| `operations/pages/CatalogsPage.tsx:129-135` | `OPERATIONS_CATALOG_KINDS` = `banks, branches, currencies, areas, shiftTypes, sectors` — «القطاعات» last, so every bookmarked tab keeps its place (X-14; `catalogs-page.spec.ts:30-32`) |
| `operations/pages/CatalogsPage.tsx` | `sectorColumns` cloned from `shiftTypeColumns` (`:675-790`) without the colour column; `useDragOrder` over `useOperationsSectors(SECTOR_LIST)` with `useOrderOperationsSectors()`; the table block beside `kind === 'shiftTypes'` (`:1042-1056`); `SectorDialog` beside `ShiftTypeDialog` (`:1117`); the count from the whole list (`:813`); the add label (`:870`); the order hint (`:887`) |
| `operations/components/CatalogDialogs.tsx` | `SectorDialog` (name, nameEn; 409 → `operations.catalogs.sector.nameTaken`) |
| `operations/components/CatalogKindCards.tsx:20-41` | `KIND_LOOK.sectors` (the `layers` icon path; the tab's words). **Built:** the path is `PLAN_ICON.layers` (`operations/components/crew-plan-icons.tsx`), the tone teal. **Six cards, as built (S1):** the row was `md:grid-cols-5` (`:99`), so a sixth card would wrap alone onto a second line — it is `md:grid-cols-6`; and the icon stays above the name up to `xl` (it was `lg`, `:127`): in Cairo bold 13px «أنواع التشغيل» is 80px, and a sixth card at 1024 beside the rail (141px) would leave it 65px beside the icon — cut, which is what Round 34's verifier fixed; above the icon it has 117px at 1024 and 86px at 768, and beside it 107px at 1280 |
| `operations/lib/catalog-filters.ts:30` | `CatalogKind` + `'sectors'`; not in `CATALOG_SEARCHABLE` (`:33`): a dragged list takes no search |
| `operations/api/operations-api.ts`, `operations-queries.ts` | `listOperationsSectors`, `createOperationsSector`, `updateOperationsSector`, `orderOperationsSectors`; `operationsKeys.sectors = featureKey(MODULE, 'sectors')` beside `shiftTypes` (`:106`); hooks beside `useOperationsShiftTypes` (`:1234-1290`) invalidating `['operations','sectors']` (and `['atm','crewBoard']` once S6 lands); `SECTOR_LIST = { page: 1, pageSize: MAX_PAGE_SIZE }`, exported from `operations-queries.ts` (built) |
| `platform/realtime/invalidation-registry.ts` | `'operations.sector': [['operations','sectors']]` (S1); S6 adds `['atm','crewBoard']` to it and to `'operations.shiftType'` (`:308`) and `'operations.area'` (`:292`) (DA-21) |

---

## 7. The CIT board per branch, cash only (D1–D4)

### 7.1 Branch reach on the server

**How grants carry scope today.** A role assignment carries `scope: DataScope` and, for a multi-branch
grant, the units it adds (`platform/rbac/role-assignment.model.ts:10, 16-22`).
`AuthContext.permissions[key]` holds the widest scope granted for the key
(`shared/types/index.ts:51-52`); `keyReach[key]` the units it reaches beyond home (`:62-70`): whole
branches, and department copies each with its branch (a `department` grant adds copies, never whole
branches: `platform/rbac/rbac.service.ts:207-222`). The top bar's branch arrives as header
`x-active-branch` (`platform/auth/active-branch.ts:18`), is resolved into `ctx.activeBranchId`
(`auth.middleware.ts:41-49`) and can only narrow (`shared/types/index.ts:89-100`); the web stores the
choice per browser (`apps/web/src/platform/layout/BranchSwitcher.tsx:20-41`). The tools:
`scopeSelector(ctx, key)` (`shared/types/index.ts:219-254`), `branchScopeBranches(selector)`
(`shared/base/branch-scope.ts:54-59`), `keyReachesBranch(ctx, key, b)` (`shared/types/index.ts:205-209`,
true only for a whole branch: `keyCoversUnit`, `:157-181`), `narrowToBranch` (`branch-scope.ts:65-80`),
`resolveWorkBranch` (`:107-125`), and ATM's `manageActsInBranch` (`atm/shared/atm-context.ts:157-169`).
Operations calls none of them, and reads every setting at the organization subject
(`crew.service.ts:127`).

**S0 addition to `apps/api/src/shared/base/branch-scope.ts`** (its CHANGELOG line, §13.3). A pure
function of the request's grants, like `resolveWorkBranch` beside it — the standard PC-12 set for
`shared/base`. The file's write rule (`:4-8`) and ATM's header (`atm/shared/branch-scope.ts:7-9`) are
not changed, and no plan rule is added to `shared/` (R-2).

- `branchChoices(ctx, readable, canPlan) → { branches: { id; canPlan }[]; defaultBranchId }` — what a
  one-branch page offers. `canPlan: (branchId: string) => boolean` is the board's own plan rule (CIT:
  `cashCrewPlansInBranch`; ATM: `keyReachesBranch` on `atmCrew.plan`); the default is the top bar's
  branch when offered, else the caller's own HR branch (`ctx.branchId`) when offered, else the first
  readable branch in the order given — the order «الفرع» lists them — else null (nothing offered).
  **Since §19** (OB-1; the owner: «انا عاوز يجيب على طول على حسب الفرع بتاعه مش لما يختار»), which
  superseded the rule built first: `resolveWorkBranch`'s order (`:107-124`) with no home step, an
  organization-wide caller placed in a branch asked to choose, as on settlements and the map (re-run
  Z3, §3.2). `resolveWorkBranch` is not changed. `readable` comes from the module (it decides `own`,
  R-2). Body: Appendix B.2.

**The crew branch rule — `apps/api/src/modules/operations/crew/crew-branch.ts` (new).** Built only
from `shared/` and `platform/`. Its one data read, the active branches, follows the Administration
precedent (`administration/shared/branch-scope.ts:19-20`, `branchService.options()`).

| Function | Does |
|---|---|
| `cashCrewPlansInBranch(ctx, branchId)` | CIT's plan rule (R-2, DC-4; App. B.1), from `keyReachesBranch` and `reachOfKey` (`shared/types/index.ts:205-209, 145`). True when `operationsCrew.plan` is held and: (1) it reaches the whole branch; or (2) one of its delegated department copies (`reachOfKey(ctx, key).departments`) sits in `branchId` — a delegate holding copies in A and B plans A and B; or (3) it is held at `department`, `section` or `own` with no reach list and `branchId` is the caller's home branch (the act-at-home clause of ATM's `manageActsInBranch`, `atm/shared/atm-context.ts:157-169`, which is not changed). Only CIT's save and context call it. |
| `crewActiveBranches()` | the company's active branches, by code — the top bar's own list |
| `crewReadableBranches(ctx)` | DC-3: the branches the board may be read for, in code order; `[]` = none (Appendix B.4) |
| `requireCrewReadable(ctx, branchId, field)` | DC-5: 400 `OUT_OF_REACH` under `query.branchId` or `body.branchId` |
| `requireCrewPlannable(ctx, branchId)` | read reach (400), then `cashCrewPlansInBranch(ctx, b)` (403) |
| `resolvePlanBranch(ctx, sent)` | DC-1: `sent`, or — absent — the caller's one plannable branch, else 400 `OPERATIONS_CREW_BRANCH_REQUIRED` (§7.2) |
| `seesUnattributed(ctx)` | DC-6: `ctx.permissions['operationsCrew.view'] === 'organization'` |

The repositories stay organization-wide (`crew/crew-assignment.repository.ts:12-14`). The branch is
applied in the crew services, so every other Operations screen and every downstream reader is
untouched.

### 7.2 Endpoints

| Endpoint | Grant (unchanged) | Branch input | Server check | Answer |
|---|---|---|---|---|
| `GET /operations/crew-board/context` (new) | `operationsCrew.view` | — | — | `OperationsCrewContextDto` (§7.3) |
| `GET /operations/crew-board?date=&branchId=` | `operationsCrew.view` | optional | Absent: today's `board(date)` for an organization-wide holder; **since §17** anyone else `boardWithin(date, his readable branches)` (CP-10). Present: `requireCrewReadable(ctx, b, 'query.branchId')`. | Absent: `OperationsCrewBoardDto`. Present: `OperationsCrewBranchBoardDto` (§7.13) |
| `GET /operations/crew-board/directory?date=&branchId=` | `operationsCrew.view` | optional | as above | Absent: today's `OperationsCrewDirectoryDto`, whoever asks (unchanged by §17, CP-11). Present: `OperationsCrewBranchDirectoryDto` |
| `POST /operations/crew-board` | `operationsCrew.plan` | `body.branchId` (the page always sends it) | `resolvePlanBranch`, then `requireCrewPlannable`, in the controller, before `plan()` | `{ ...OperationsCrewBranchBoardDto, changedCount }` |
| `/attendance`, `/requirements`, `PUT /requirements/:id`, `/operations/standing-crew*` | unchanged | — | — | unchanged (D2; by §17 too, CP-11) |

**A POST without `branchId`** comes from a tab opened before the deploy. It is filed under the caller's
one plannable branch (`branchChoices(…).branches` with `canPlan`); with none or several, 400
`OPERATIONS_CREW_BRANCH_REQUIRED` `{ field: 'body.branchId' }`, whose message follows `ctx.locale`
(ar «حدّث الصفحة واختر الفرع، ثم احفظ مرة أخرى.», en "Refresh the page, choose the branch, then save
again."). The old page has no words for the new code and shows the server's message for an unknown
code (`apps/web/src/shared/lib/errors.ts:441`, from `CrewBoardPage.tsx:1272`). The branched answer
extends the unbranched shape (§7.13), so an old tab reads it.

Controller: `crew/crew.controller.ts:19-35`; `getCrewBoard` and `getCrewDirectory` branch on
`query.branchId === undefined`; `planCrew` passes `authContext(req)` to the service. `getCrewContext`
is routed in `crew.routes.ts` before `/directory`, with the same `authenticate,
authorize('operationsCrew.view')`. No permission, page, prefix, collection or navigation row is added.

### 7.3 `OperationsCrewContextDto`

```ts
export interface OperationsCrewContextDto {
  /** The branches the board may be read for (DC-3), by code — named as the top bar names them. */
  branches: { id: string; name: LocalizedString; canPlan: boolean }[];
  /** Where the page opens when the address names no offered branch (`branchChoices`, §7.1, §19). */
  defaultBranchId: string | null;
}
```

`getCrewContext = branchChoices(ctx, await crewReadableBranches(ctx), (id) => cashCrewPlansInBranch(ctx, id))`
plus the names from `crewActiveBranches()`. **Since §19** the readable branches are first narrowed to
those the answer names, so the default (top bar → own branch → first, OB-1) is always an entry of the
list «الفرع» draws (OB-2); the three crew-picking screens read this same context (CP-2). An organization-wide holder whose top bar names a branch is offered
only that branch: the platform's narrowing (`shared/types/index.ts:228-230`), as the map does
(`atm/map/map.service.ts:157-184`).

### 7.4 `branchId` on `operations_crew_assignments`, and the boot back-fill (D2, DC-6)

- `crew/crew-assignment.model.ts`: the interface gains `branchId?: Types.ObjectId | null` after
  `operationsDayId` (`:41`); optional, because a `.lean()` read of a row the back-fill has not reached
  returns `undefined`. Every reader uses `== null`, as `shiftTypeId` does (`:55`). The schema gains
  `branchId: { type: Schema.Types.ObjectId, default: null }`.
- **The back-fill** — `migrateCrewRowBranches()` in `operations/operations.migration.ts`, run by
  `runOperationsMigrations` right after `migrateCrewSlotsToArrays` (`:211-215`; it reads the slot
  lists), under that file's three rules (`:1-18`): nothing deleted, nothing invented, a re-run changes
  nothing.
  1. Pending = `{ branchId: { $exists: false } }`, every row, soft-deleted ones included (the slot
     migration's reason, `:90-92`). Batches of 500 by an `_id` cursor.
  2. Per batch: one `fleetVehicleFactsByIds` read for the rows' vans (deleted and inactive vans
     included: a saved row's van may have been retired since); one `getDirectoryEmployees` read
     (`platform/directory/index.ts:460`) for the first member (`crewMembers` order) of rows the van did
     not answer; a van with Fleet `branchId: null`, or unknown to Fleet, falls through to the member.
  3. `updateOne` per row, filter repeating `branchId: { $exists: false }` (a save that stamped the row
     meanwhile wins), `$set: { branchId: X | null }`, `timestamps: false`. `null` is **unattributed**
     (G-2) and is never read again by the back-fill.
  4. HR's directory seam is registered when HR's module loads (`apps/api/src/modules/hr/hr.module.ts:180`),
     before any module seed runs (`platform/kernel/bootstrap.ts:65, 141-144`), so the back-fill reads
     real HR branches. A row an old instance writes during a rolling deploy has no field; it reads as
     unattributed until the next boot back-fills it.
- **No new index.** The board, the save and the pool read the whole day (`findForDay`,
  `crew-assignment.repository.ts:20-30`), because Q11, `crewed` and the day-wide numbers need every
  branch. The day's size is bounded in K-9. `ux_day_vehicle` stays as it is (DC-7), so
  `migrateCrewAssignmentIndexes` (`operations.migration.ts:164-174`) finds no drift.
- `snapshot()` (`crew.service.ts:139-151`) does not gain `branchId`: the no-op test compares it, and
  an unchanged row must stay unwritten. `toCrewDto` (`:157-168`) does not carry it: the branched
  board's own `branchId` says it.

### 7.5 The branched board — `boardForBranch(date, X, ctx)` (`crew/crew.service.ts`)

`board(date)` stays for the unbranched read. Its body becomes a core taking a scope
`{ kind: 'company' } | { kind: 'branch', branchId, unattributed: boolean }`; the `company` path runs
today's lines unchanged. The `branch` path:

1. `dutyRows`, `crewRows` (whole day), `vanRows`, `crewByVehicle` read as today (`:281-291`).
2. `mine(row) = String(row.branchId) === X || (row.branchId == null && scope.unattributed)`.
3. `fleet = fleetActiveVehicles()` (now with `branchId`, `operationId`); `cash = await
   cashOperationIds()`; `isCash(v) = isCashVan(cash, v.operationId)`.
4. **Fleet roster rows.** A roster row with van `v` is listed when either holds:
   - a live row `h` holds `v`, `mine(h)`, and (`isCash(v)`, or `h` is not blank, or `h` carries a
     leg); `notCash = !isCash(v)` (DC-13);
   - no row holds `v`, its Fleet branch is X, and `isCash(v)`.
   A roster van held by another branch's row is not listed: it is theirs today.
5. **Off-roster van rows** (`:288-291, 399-410`): only `mine(row)`, each with `notCash`.
6. **Van-less rows** (`:414-417`): only `mine(row)`; unattributed ones go into `unattributedRowIds`.
7. **`crewed`** (`:318-326`): over the whole day, as today; another branch's van is never free here.
8. **The free-car list** = `uncrewed` (`:327`) restricted to `car.branchId === X && isCash(car)`; then
   the unidentified split as today (`:328-332`).
9. **`designated`** (the `cashTransfer` group, `:303-307`) = X's cash vans by the rule. On this path
   every free car is cash, so the list shows `roster`, `cashTransfer` and `uncoded`; `standing` and
   `other` stay in the contract, empty.
10. **Workshop figure** (`:371-380`): X's listed roster vans, X's off-roster vans, standing vans whose
    Fleet branch is X, and `designated`.
11. **Extra fields** (§7.13): `branchId`, `cash`, `standingVehicleIds`, `looseNumbers`, `looseTotal`,
    `unattributedRowIds`. `looseNumbers` numbers every live van-less row of the day by `byCreation`
    (`:184-186`), the order of `looseNumbersOf` (`shipments/shipment.service.ts:838-853`), reported for
    the rows listed here (DC-11).

### 7.6 The save — `plan(input, ctx, now)` (`crew.service.ts:496-1035`)

**Today's steps**, which the additions below name:

| T | Lines | Step |
|---|---|---|
| T1 | `:504` | a past day → 422 |
| T2 | `:515-530` | the Fleet roster of the day; off-roster vans asked active and not in the workshop (Fleet, before the transaction) |
| T3 | `:535-546` | each person exists and has not exited (directory, before the transaction) |
| T4 | `:552-555` | absence / leave and roles, one read each (before the transaction) |
| T5 | `:557` | the operations day ensured |
| T6 | `:559-564` | the transaction opens; the day's live rows (`findForDay`) |
| T7 | `:567-597` | row addressing: `liveRow`, `vehiclelessRow`, `removable` |
| T8 | `:605-624` | a removed row carrying legs → 409 |
| T9 | `:634-649` | `currentOf`: the saved row each payload row lands on |
| T10 | `:652-654` | `takesVan`: the rows newly given a van |
| T11 | `:667-729` | the van checks: blank roster holders released; off-roster `NOT_ACTIVE` / `IN_WORKSHOP` (422); another holder → 409 `TAKEN` |
| T12 | `:733` | `seatedOf`: the seats a row already holds |
| T13 | `:739-756` | Q11 over the day's end state |
| T14 | `:765-787` | absent / on leave, new seats only (422) |
| T15 | `:797-800` | role fits slot, new seats only (422) |
| T16 | `:806-841` | a newly chosen type is active (422) |
| T17 | `:849` | the direction resolver |
| T18 | `:870-901` | removals and releases soft-deleted |
| T19 | `:903-1003` | rows written: create, row R takes van V, update (a no-op update skipped, `:984`) |
| T20 | `:1008-1033` | after commit: audits, leg-van audits, events |

**Additions**, in the order they run (`by` becomes `ctx.userId`):

| Where | Addition |
|---|---|
| controller | `resolvePlanBranch`, then `requireCrewPlannable(ctx, X)`: 400 or 403 (DC-1, DC-5). |
| after T2 | `vanFacts = fleetVehicleFactsByIds(every payload van)`, `cash = cashOperationIds()` — Fleet's facts, before the transaction, hints for 7e. |
| in T3 | Keep each employee's `branchId` and `departmentId`. Only when the save names anyone: read `OperationsSettingKeys.CrewDepartmentIds` (Operations' own setting, `ORG_SUBJECT` as at `:127`) and, only when it is empty, `atmNamed = atmNamedDepartmentIds()` (DC-17), once. Amend the comment at `:532-534`: "a new seat is also asked its HR branch and, while no CIT crew department is ticked, whether its HR department is named for ATM (DC-9); no CIT department is checked". **S8 (§16):** the read of `CrewDepartmentIds` and `atmNamed` is gone: ATM's staff list (`atmStaffDepartmentIds()`) is read once when the save names anyone. |
| T7 | `liveRow`: a row that is not `mine` → `NotFoundError('crew row … is not a live row of this branch's board')`. Covers id-addressed edits, row R takes van V and removals (`removable` goes through `liveRow`). |
| T9 | A roster van named with no id: its holder counts only when `mine(holder)`; otherwise `undefined`, so `takesVan` is true. |
| T11 (`blankHolders`) | Only `mine` holders are released. Another branch's holder, blank or not → 409 `OPERATIONS_CREW_VEHICLE_TAKEN` (DC-7). |
| T11 (7e), for every `takesVan` row whose van Fleet knows (`vanFacts.has(id)`), before the active and workshop checks | Fleet branch ≠ X → 422 `OPERATIONS_CREW_VEHICLE_OTHER_BRANCH` `{ field: 'vehicleId', code: 'OTHER_BRANCH', message: id }` + `ROW_INDEX`. Not cash → 422 `OPERATIONS_CREW_VEHICLE_NOT_CASH` `{ field: 'vehicleId', code: 'NOT_CASH' }` + `ROW_INDEX`. An id absent from `vanFacts` (Fleet holds no car with that id; deleted and inactive cars are in the facts, §5.1) skips 7e and falls through to today's checks: off the roster it answers 422 `OPERATIONS_CREW_VEHICLE_NOT_ACTIVE` `NOT_ACTIVE`, message the id (`crew.service.ts:682-695`), as today (re-run R3). **S8 (§16):** first of all, an ATM van (`isAtmVan(rule.atm, …)`) → 422 `OPERATIONS_CREW_VEHICLE_ATM` `{ field: 'vehicleId', code: 'ATM_VEHICLE' }` + `ROW_INDEX`; the cash test reads `cashVanRule()`. |
| T13 | Unchanged: it runs over every branch's rows (D2). |
| after T14, the same `seatedOf` rule | A new seat whose HR branch ≠ X → 422 `OPERATIONS_CREW_MEMBER_NOT_OFFERED` `{ field: 'employeeId', code: 'OTHER_BRANCH', message: id }` + `ROW_INDEX`; with no CIT crew department ticked, a new seat whose `departmentId ∈ atmNamed` → the same code, `code: 'ATM_CREW'`. **S8 (§16):** first, a new seat of ATM's staff list, on every install → 422 `OPERATIONS_CREW_MEMBER_ATM` `{ field: 'employeeId', code: 'ATM_CREW' }` + `ROW_INDEX`; `NOT_OFFERED` answers `OTHER_BRANCH` only. |
| T19 | `set.branchId = X` on create, and on any write to an unattributed row (a real edit, or row R takes van V). A no-op edit (`:984`) stays unwritten. |
| T20 | Create: `diffChanges({}, { branchId: X, ...snapshot(doc) })`. An update that filed an unattributed row: `branchId` `null → X` in its diff (DC-15). Events (`:1018-1033`) unchanged; nobody subscribes (`operations.module.ts:276`). |
| controller | Answers `{ ...(await boardForBranch(input.date, X, ctx)), changedCount }` (today's shape, `crew.controller.ts:24-29`). |

### 7.7 Conflict rules (summary)

| Rule | Scope | Enforced by |
|---|---|---|
| One van, one live row a day | company-wide | `ux_day_vehicle` (unchanged) + 409 `TAKEN` for another branch's holder (DC-7) |
| A van newly placed on X is X's in Fleet and cash (and, S8, never an ATM van: `OPERATIONS_CREW_VEHICLE_ATM`, company-wide) | per branch | T11 (7e), a hint read before the transaction |
| One person, one row a day (Q11) | company-wide | contract refinement (`operations.ts:2706-2725`), T13, `takenCrew` (unchanged) |
| A person newly placed on X is X's in HR and, with no CIT crew department ticked, not in an ATM-named department (S8: never of ATM's staff list, on every install: `OPERATIONS_CREW_MEMBER_ATM`) | per branch | after T14, a hint read before the transaction |
| X's save touches only X's rows (+ unattributed rows, for an organization-wide holder) | per branch | T7, T9, T11 |

### 7.8 Version, rebase, realtime

- **Version.** The board exposes none. The save is a whole-row read-modify-write in one transaction
  with `__v` on every update (`crew.service.ts:966-990`), unchanged. Two branches' saves touch disjoint
  rows (§7.7); they share only the day document (T5) and Q11's whole-day read. A cross-branch Q11 race
  can only involve rows saved before this work (new seats are of the branch) and still answers 409.
- **Rebase.** The draft rebases only onto the same (day, branch): the reset test (`seen`,
  `CrewBoardPage.tsx:432-451`) also compares `seen.branch === board.data?.branchId` (DC-16). The server
  filters rows by branch, so `rebaseDraft` (`lib/crew-plan.ts:941-964`) never sees another branch's
  row. `looseNumbers` lives outside `PlanRow`; when only numbering changes the rebase is a no-op.
- **Realtime.** Unchanged (R-7). Topic `operations.crewAssignment` → `operationsCrew.view`
  (`realtime-registry.ts:65-70`); the web invalidates `['operations','crewBoard']` and
  `['operations','crewDirectory']` by prefix (`apps/web/src/platform/realtime/invalidation-registry.ts:252-270`),
  which covers the new keys with `branchId`. An organization-wide desk on A refetches when B saves
  (cost: K-9); structural sharing keeps `board.data` identical when nothing on A changed.
  Branch-scoped desks get no signal (G-5).

### 7.9 Downstream readers — why each is unaffected

Every reader of `operationsCrewAssignmentRepository` / `OperationsCrewAssignmentModel` outside the
board and its save (grep over `apps/api/src`, specs excluded):

| Reader | File:line | Reads | Why unaffected |
|---|---|---|---|
| secured distribution (screen) | `operations/secured/distribution.service.ts:367` | `findForDay`, by type | `findForDay` still returns every branch's rows. **Since §17** the read answers a reader of the crew board one branch's vans on the server (`?branchId=`, `secured/distribution-reach.ts`: the board's `onBranchBoard`, the reach checked first; another branch's van a listed shipment rides, marked `otherBranch`); without a branch, a crew desk who does not read the vault gets his readable branches' vans; «تسليم المحصنات» and every other reader get every branch's, as before (CP-3, CP-12). |
| secured distribution (save) | `distribution.service.ts:571` | `findById` | Any live row of the day, any branch; **since §17** a placement that newly takes a row or a captain outside the caller's crew reach is refused (CP-8). |
| secured assign / dispatch (secured handover) | `secured/secured.service.ts:862, 978` | `findById` | Unchanged. |
| Leg assignment | `assignments/assignment.service.ts:75` (`findVanById`) | by id | Unchanged. |
| Captain's route (`captainRoute`, `GET /operations/assignments/route`; and the reorder, `PUT /operations/assignments/order`) | `assignments/assignment.service.ts:344` (`findById`) | by id | Unchanged: any captain by the id the client sends, no branch check (G-26). |
| Day board van cards | `shipments/shipment.service.ts:758` (`findByIdsSystem`), `:846` (`findWithoutVanForDays`, `looseNumbersOf`) | by id / the day's van-less rows | Unchanged; its numbering is what the board now shows (DC-11). |
| Captain's app | `mobile/mobile.service.ts:111` (`findForCaptainDay`), `:222`; `mobile/execution.service.ts:102` | by captain and day | Captaincy is read from any branch's row. |
| Pool and attendance | `crew/crew-requirements.service.ts:222-227` (`takenCrew`), `:395` (`crewedOn`) | the whole day | Still the whole day, every branch. Both leave ATM's staff out (S8, §16.3; code review 2026-12-02) — not a branch matter. |
| Boot migrations | `operations.migration.ts:93, 135, 167-173, 198` | slot back-fill, index repair, colour rename | Do not read `branchId`; the new back-fill only writes it (§7.4). |
| Helpers only | `assignments/leg-retire.ts:23`, `assignments/leg-van.ts:18`, `operations.mappers.ts:19`, `secured/secured.controller.ts:39`, `crew/crew-slots.ts:13` | — | No data read. |
| Workforce reset | `apps/api/src/workforce-reset/targets.ts:182` | purge | Purges every row. |
| Web «تعيين طاقم التسليم» | `components/AssignDeliveryCrewDialog.tsx` | **since §17** `GET /operations/crew-board?date=&branchId=` and `/directory?…&branchId=` | One branch's crews, in «الفرع» (CP-1–CP-5); «بدون سيارة (n)» is the board's `looseNumbers` (day-wide, DC-11). Before §17 it read the unbranched board (DC-1). |
| Web shipment form crew | `components/ShipmentFormDialog.tsx` | same, of the collection day | Same (create only). |
| Web, the pool's other callers | `SecuredDistributionParts.tsx` (the vault's captain card), `StandingCrewPage.tsx`, `CrewDepartmentsPage.tsx`, `RequirementsPage.tsx` | `GET /directory` (no branch) | DC-1; unchanged by §17, whoever asks (CP-11); «توزيع المحصنات»'s captain card reads the branch's pool (CP-3). |

The integration cases of §12.3 group D will verify this.

### 7.10 Cash-only vans (D3) — where the rule applies, and what the board shows

| Place | Code | Rule |
|---|---|---|
| Fleet roster rows | `crew.service.ts:382-398` (§7.5 step 4) | Listed only when cash, or when a non-blank row of X already holds the van (`notCash: true`). **S8:** never an ATM van, held or not. |
| Off-roster van rows (S8) | §7.5 step 5 | Never an ATM van, whatever its row holds. |
| Free-car list | `:327-332, 446-472` (step 8) | Only X's cash cars. **S8:** the cash rule less Fleet's ATM ids, even when the setting names one. |
| Save | T11 (7e) | A newly placed non-cash van → 422 `OPERATIONS_CREW_VEHICLE_NOT_CASH`. **S8:** an ATM van → 422 `OPERATIONS_CREW_VEHICLE_ATM`, first (§16.4). |

Notices (page, between the bar and the grid, beside `CrewRosterNotice`, `CrewBoardPage.tsx:2197`), each
rendered only when the branched answer calls for it (so `crew-board-head.spec.tsx:712-726`, "nothing
between the bar and the grid", stays true for its record day):

- **Zero cash vans** (`cash.vehicles === 0`): `operations.crewPlan.cash.none`. A holder of
  `fleetVehicle.view` gets a link «فتح السيارات» → `/fleet/vehicles` (`apps/web/src/modules/fleet/routes.tsx:111-113`);
  everyone else reads «يعدّله قسم الحركة.»
- **Rows already saved on a non-cash van** (`n` rows with `notCash`): `cash.saved`. Each such van cell
  carries the tag «ليست نقل أموال» under the code: **first** on the code's second line
  (`data-van-second-line`, `CrewBoardPage.tsx:1615`), before the comment and `{releasable ? (` that
  hold «إزالة» / «إضافية» (`:1616-1645`). That is the one place the pinned regex of
  `apps/web/src/modules/operations/lib/crew-vehicles.spec.ts:156-158` leaves open (its lazy
  `[\s\S]*?` before `\{releasable`); after the off-roster branch it allows only `<NoCodeTag>` and
  `{swapPill(row)}`. So that spec stays unedited.
- **Unattributed rows** (organization-wide holders only): `unattributed`; each such row carries «بلا فرع»
  — on a van row first on the same second line, beside «ليست نقل أموال»; on a van-less row under its
  `VanPicker`, before `{swapPill(row)}` (`:1655-1664`).

### 7.11 Cash-only people — `directory(date, { branchId: X })` (`crew-requirements.service.ts:213-336`)

1. The crew list is today's: configured (`:249-251`) or the fallback (`:252-256`).
2. **Branch:** keep `employee.branchId === X` (X-5).
3. **ATM, on the fallback only:** when no CIT crew department is ticked, drop
   `employee.departmentId ∈ atmNamedDepartmentIds()` (DC-17). A configured list is not narrowed.
   **S8 (§16):** on both paths, drop `employee.departmentId ∈ atmStaffDepartmentIds()` — ATM's own
   staff list.
4. **Held elsewhere:** drop anyone holding a row of the day that is not `mine` (§7.5 step 2; DC-10).
5. Everything after is as today: exited, availability, weapon and licences, `assignedVehicleId`,
   order (`:279-333`); `rosterIsDerived` unchanged (`:335`).
6. **`seated`:** the people on X's rows not in `members`, built by the same mapping (one
   `getDirectoryEmployees` read). Named on chips, never listed in a pool.

The unbranched `directory(date)` and `attendance()` (`:350-392`) keep today's lines, but for ATM:
**S8 (§16, S8-8)** first added an opt-in `withoutAtm` for «كشف الأطقم», «الطاقم الثابت» and «إدارات
العمليات»; the code review of 2026-12-02 made the subtraction unconditional in `pool()` — the
unbranched pool the dialogs, «توزيع المحصنات», the crew list and `attendance()` («حضور الطاقم», G-22
closed) read never holds ATM's staff list — and retired the flag. §17 leaves both as they are,
whoever asks (CP-11); the dialogs and «توزيع المحصنات» read the branched pool instead (CP-3).

### 7.12 «الطاقم الثابت» on the board (DC-12)

- The toggle (`CrewBoardPage.tsx:1040-1098`) loads only `standingSources` whose `vehicleId` is in
  `board.data.standingVehicleIds` (standing vans whose Fleet branch is X).
- A standing van that is not a row today keeps today's count and words (`load.unavailable`,
  `i18n.ts:30978-30979`). A non-cash standing van is never a row, so it falls here. **S8 (§16):** an
  ATM van is not in `standingVehicleIds` at all, so its standing crew is never loaded or counted.
- Standing members not in X's pool are left off: `standingForDay(sources, poolMemberOf, { notInPool:
  'leave' })` adds `notInPool: string[]` and the page shows `standingNotInPool` in a toast (App. A.1).
  Opt-in: without the option `standingForDay` behaves as today, which keeps
  `lib/crew-plan.spec.ts:841-900` green.

### 7.13 Contracts (`packages/contracts/src/modules/operations.ts`, `errors/index.ts`)

| Change | Where |
|---|---|
| `OperationsCrewBoardQuerySchema` += `branchId: objectId().optional()` | `:2732-2735` |
| `OperationsCrewDirectoryQuerySchema` += `branchId: objectId().optional()` | `:1968-1971` |
| `PlanOperationsCrewSchema` += `branchId: objectId().optional()` (the page always sends it; absent → DC-1) | `:2648-2652` |
| New `OperationsCrewContextDto` (§7.3) | beside `:2732` |
| New `OperationsCrewBranchBoardRowDto extends OperationsCrewBoardRowDto { notCash: boolean }` | beside `:2309` |
| New `OperationsCrewBranchBoardDto extends Omit<OperationsCrewBoardDto, 'rows'> { branchId: string; rows: OperationsCrewBranchBoardRowDto[]; cash: { vehicles: number }; standingVehicleIds: string[]; looseNumbers: Record<string, number>; looseTotal: number; unattributedRowIds: string[] }`; `OperationsCrewBoardDto` itself unchanged | beside `:2390` |
| New `OperationsCrewBranchDirectoryDto extends OperationsCrewDirectoryDto { branchId: string; seated: OperationsCrewMemberDto[] }` | beside `:1955` |
| `CashTransferOperationIds` comment rewritten (X-1): "read by the crew board as the cash vans when non-empty; when empty the board falls back to Fleet's own classification (`fleet/vehicles/vehicle-kinds.ts`) and shows a notice when it finds none; the standing crew's «إضافة سيارة» still reads empty as no filter" | `:2738-2751` |
| Errors (422) `OPERATIONS_CREW_VEHICLE_NOT_CASH`, `OPERATIONS_CREW_VEHICLE_OTHER_BRANCH`, `OPERATIONS_CREW_MEMBER_NOT_OFFERED` (details `OTHER_BRANCH` \| `ATM_CREW`); (400) `OPERATIONS_CREW_BRANCH_REQUIRED` — each documented in the house form — **S8 (§16.4)** adds `OPERATIONS_CREW_VEHICLE_ATM` and `OPERATIONS_CREW_MEMBER_ATM` (422), and `ATM_CREW` moves from `NOT_OFFERED` to `OPERATIONS_CREW_MEMBER_ATM` | `errors/index.ts`, after `:234` |

The contract spec's plan helper gains `branchId` (`operations-crew-plan.spec.ts:35-36`); the rest of
that spec is unchanged.

### 7.14 As built (S2) — what the text above left open, and how the code fills it

S2 is built as §7.1–§7.13 say. Where they named a shape but not every field, or a function by a
different signature, the code does the following (no rule changed):

- **Details of the new codes.** `OPERATIONS_CREW_VEHICLE_NOT_CASH` carries `{ field: 'vehicleId',
  code: 'NOT_CASH', message: <the vehicle id> }` then `ROW_INDEX`, as `OTHER_BRANCH` does — every
  `ApiErrorDetail` has a `message`, and the page names the van from the id.
  `OPERATIONS_CREW_BRANCH_REQUIRED` carries `{ field: 'body.branchId', code: 'REQUIRED', message }`,
  the message (and the error's own) in `ctx.locale`. The 403 of `requireCrewPlannable` is the shared
  `FORBIDDEN`.
- **The branched answer's fields.** `looseTotal` is the number of the day's live rows without a van,
  every branch's (the last number `looseNumbers` can give). `unattributedRowIds` names every listed
  row with no branch, a van's row as well as a row without a van (§7.10 tags both). `cash.vehicles`
  counts the branch's ACTIVE cash cars (Fleet's walker). `standingVehicleIds` takes the standing
  vans whose Fleet branch is X from Fleet's facts, an inactive van included. The van facts the board
  reads for its listed rows (`fleetVehicleFactsByIds`, one read) answer `notCash` for a van taken out
  of service since. An off-roster row of the branch is listed whatever it holds (§7.5 step 5); only
  a roster row is hidden when blank on a non-cash van (step 4, DC-13).
- **Signatures.** `board(date)` and `boardForBranch(date, X, ctx)` are two entry points of one
  private reading of the day (`read(date, scope)`), whose company path runs today's lines; the
  branch path skips today's raw setting read and reads `cashOperationIds()` once instead. The pool is
  `directoryForBranch(date, X, ctx)` beside an unchanged `directory(date)`, over one private core.
  The save is `plan(input & { branchId: X }, ctx, now)`: the controller resolves and checks X and
  passes it inside the input.
- **The back-fill** answers `{ rowsFiled, rowsUnattributed }` (two writes per batch, so the boot log
  can say both, §13.2 item 2). "The first member" is `crewMembers(row)[0]`: captain 1, else captain 2,
  else specialist 1 — so captain 1 decides before captain 2, and a row with no captain takes its
  first specialist's HR branch.

---

## 8. The ATM board — data model and API (D6–D8, D10, D11)

### 8.1 Domain rules — `packages/contracts/src/modules/atm-crew.ts` (new, pure)

Exported from `packages/contracts/src/index.ts` beside the other ATM files (`:79-84`). It imports from
`operations.ts` the palette/colour schema, the direction tidier and two DTO types
(`OperationsCrewRowColourSchema` `:2211`, `normalizeOperationsDirection` `:2485`,
`OPERATIONS_DIRECTION_MAX_LENGTH` `:2477`, `OperationsShiftTypeDto` `:521`, `OperationsSectorDto` §6.1)
and `OperationsUncodedVehicleDto` (`operations-vehicle-codes.ts:81`), and from `atm-settings.ts`
`ATM_BRANCH_LINKS_MAX` (`:195`, the `filedAs` cap, §8.7). It is the first ATM contracts
file to import an Operations one: the contract-level face of the web exception in §10.3. "Pure" means
no I/O: it also declares the board's wire — `AtmCrewBoardQuerySchema`, `SaveAtmCrewRowSchema`,
`SaveAtmCrewPlanSchema`, `SetAtmCrewRoleSchema`, `AtmCrewRolesQuerySchema`, and the DTOs
`AtmCrewContextDto`, `AtmCrewRowDto`, `AtmCrewVanDto`, `AtmCrewFreeVanDto`, `AtmCrewPersonDto`,
`AtmCrewBoardDto`, `AtmCrewRolePersonDto`, `AtmCrewRolesDto` (§8.5–§8.7, §9.1).

```ts
export const ATM_CREW_SHIFTS = ['morning', 'evening', 'both'] as const;   // «صباحي» «مسائي» «صباحي ومسائي»
export const ATM_CREW_ROLES = ['leader', 'specialist'] as const;          // «قائد» «أخصائي»
//   since §21 (RT-6): ['leader', 'specialist', 'reserve'] — «احتياطي», the leader's slot only (RT-7)
export const ATM_CREW_SLOTS = ['leader', 'specialist1', 'specialist2'] as const;
export const ATM_CREW_VAN_SLOTS = ['main', 'evening'] as const;
/** D10 — what the two words mean, Cairo wall clock (atm.ts:1008-1011; atm/shared/cairo-time.ts:107-120). */
export const ATM_CREW_SHIFT_WINDOWS = { morning: ['06:00', '16:00'], evening: ['16:00', '06:00'] } as const;
/** A day that exists ('2026-02-30' refused): `isYmd`, the pattern and a Date.UTC round-trip
 *  (`packages/contracts/src/common/cairo-date.ts:66-89`), as `administration-procurement.ts:453` uses it. */
export const CrewDate: z.ZodType<string>;

export const atmCrewRoleOf: (recorded: AtmCrewRole | null | undefined) => AtmCrewRole;  // no row → 'specialist'
export const atmCrewSlotFits: (role: AtmCrewRole, slot: AtmCrewSlot) => boolean;     // B2
export const atmShiftCovers: (shift: AtmCrewShift) => readonly ('morning' | 'evening')[]; // 'both' works both
export const atmShiftsClash: (a: AtmCrewShift, b: AtmCrewShift) => boolean;          // share a covered shift
export const atmVanSlotOf: (shift: AtmCrewShift) => AtmCrewVanSlot;                  // morning, both → 'main'
export const atmCrewPlanIssues: (rows: readonly SaveAtmCrewRow[]) => AtmCrewPlanIssue[];
  // AtmCrewPlanIssue = { path: ['rows', number, string]; code: AtmCrewPlanIssueCode }
export const atmCrewPlanIssuesToZod: (body: { rows: readonly SaveAtmCrewRow[] }, ctx: z.RefinementCtx) => void;
```

Bodies: Appendix B.5.

- One person per slot (B1): each slot is `objectId | null` on the wire, never an array.
- **Van rule (D6):** two rows of one van on one date may not clash: at most one main row (morning or
  both) and at most one evening row, never `both` + `evening`.
- **Person rule (D6):** a person may not sit in two rows that clash, nor in two slots of one row.
  Morning and evening rows may hold the same person (Q-shifts).

`atmCrewPlanIssues` — the plan schema's `superRefine` (through `atmCrewPlanIssuesToZod`) and the
web's pre-save check run this one function, every issue reported, in this order. **It compares ids as
the server stores them — lowercased** (code review 2026-12-02): `objectId()` takes capitals and the
save lowercases every id only after the validation edge (§8.10), so a row id, a van or a person spelled
in two cases is one, and the rules hold however the client spells it. It returns zod paths
(`['rows', i, field]`); the validation edge prefixes `body.` and reports a `superRefine` issue's code
as `CUSTOM` (`apps/api/src/infrastructure/http/validate.ts:18-23`), so **the plan code travels in
`message`**, ATM's convention (`apps/web/src/modules/atm/lib/map-errors.ts:4-7`). The person a slot
issue names is the one the browser sent in that row's slot (`atmPlanRefusal` reads it from the row
`keys[i]` names). As the API reports them:

| `message` (the code) | `field` | when |
|---|---|---|
| `DUPLICATE_ROW_ID` | `body.rows.i.id` | two rows name the same saved row (the later row is named) |
| `SAME_PERSON_IN_ROW` | `body.rows.i.<slot>` | one person in two slots of a row (the later slot is named) |
| `VAN_SHIFT_TAKEN` | `body.rows.i.shift` | the van rule, between rows of the payload (the later row is named) |
| `PERSON_SHIFT_TAKEN` | `body.rows.i.<slot>` | the person rule, between rows of the payload (the later row is named) |
| `PAIR_TAKEN` | `body.rows.i.pairToken` | (revision 5) a row with a van carries a token, or a van-less row's token is already held by an earlier van-less row whose shift clashes with it (the later row is named) |

### 8.2 Data model — three collections

All three use `baseFields` + `baseSchemaOptions` (`apps/api/src/shared/base/base.model.ts:17-29`), are
registered in `atmIndexedModels()` (`apps/api/src/modules/atm/atm-indexes.ts:109-130`) in the first
group (ids, dates and keys only), so boot builds them before the first insert, and are listed in the
manifest's `collections` (§11.1).

**`atm_crew_assignments`** — `atm/crew/crew-assignment.model.ts` (new):

| Field | Type | Meaning |
|---|---|---|
| `branchId` | ObjectId, required | the branch the row is filed under: a row a save **creates** is filed under the board's branch (after links); a saved row keeps its `branchId` on every update, so a row filed under a linked source before its link stays filed there and shows on the target's board through `filedAs` (§8.6). Only «نقل البيانات» would move it (G-21), as the register keeps an edited entry where it is filed (`atm/register/register.service.ts:985-988`; re-run Z2) |
| `date` | String `^\d{4}-\d{2}-\d{2}$`, required | the Cairo day (DA-1) |
| `vehicleId` | ObjectId \| null | null — a van-less row |
| `shift` | `'morning' \| 'evening' \| 'both'`, default `'morning'` | A3 |
| `vanSlot` | `'main' \| 'evening' \| null` | derived in the service, never sent: `atmVanSlotOf(shift)` when a van is held, else null (X-7) |
| `sectorId` | ObjectId \| null | «القطاع» → `operations_sectors` |
| `direction` | String \| null | «الاتجاه», the CIT store rule (§8.3) |
| `plannedTime` | String \| null | «التوقيت», free text as CIT |
| `shiftTypeId` | ObjectId \| null | «النوع» → `operations_shift_types` |
| `rowColour` | palette name \| `'none'` \| null | picked by hand on any row, an evening row's too (DA-10, 2026-12-08); `'none'` reads as no colour |
| `leaderEmployeeId`, `specialist1EmployeeId`, `specialist2EmployeeId` | ObjectId \| null | the three slots (B1) |
| `pairToken` | String `^[0-9a-f]{32}$` \| null, default null | (revision 5) ties a van-less «صباحي» row to its «مسائي» row (DA-3, DA-9); always null on a row with a van; absent on a row saved before revision 5, read as null |

No `notes` (A2). `__v` is the row's version for audit diffs; the save is guarded by the day head.

```ts
// D6's van half (X-7): one main and one evening row per van and date, company-wide (DA-18).
{ date: 1, vehicleId: 1, vanSlot: 1 }  unique, name 'ux_date_vehicle_slot',
  partialFilterExpression: { isDeleted: false, vehicleId: { $type: 'objectId' } }
{ branchId: 1, date: 1 }               name 'ix_branch_date'   // the board's read and the save's ($in over filedAs)
{ date: 1 }                            name 'ix_date'          // the company-wide person and van checks
```

**`atm_crew_days`** — `atm/crew/crew-day.model.ts` (new, X-6): `branchId`, `date`, `version` (≥ 0) +
base fields; `{ branchId: 1, date: 1 }` unique `ux_branch_date`. Only the board branch's head is read
and moved: a head filed under a linked source before its link is ignored (its rows are read through
`filedAs`, §8.6, and the board's version is the target's). A link change moves no head and sends no
signal (`atm/branch-links/branch-links.service.ts:56-60` is a settings write), so the version
alone cannot see it: the save's `filedAs` check does (§8.7 step 1). An absent document is version 0; the
first save of a day creates it with version 1 (a duplicate key → 409 stale); every later save
`findOneAndUpdate({ branchId, date, version: expected, isDeleted: false }, { $inc: { version: 1, __v: 1 } })`
inside the save's transaction — `null` → 409 `ATM_CREW_PLAN_STALE`. The zone-set shape exactly
(`apps/api/src/modules/atm/map/zone-set.model.ts:1-35`, CAS `zone.service.ts:225-247`). Not audited (it
holds no fact).

**`atm_crew_roles`** — `atm/crew-roles/crew-role.model.ts` (new, D9, X-10): `employeeId` (required),
`role` (`'leader' | 'specialist'`; since §21, RT-6, `'reserve'` too; since §26, TW-7, `'notInCrew'`), `branchId` (the branch it was set under: audit and the branch
signal) + base fields; `{ employeeId: 1 }` unique partial `{ isDeleted: false }` `ux_employee`. Reads go
by employee, so the role follows the person. No row = specialist.

*Since §27 (S19) `atm_crew_nicknames` beside it — `atm/crew-roles/crew-nickname.model.ts`: «اسم الشهرة»,
one row per employee (`ux_employee`), in the same two lists. It is no part of the role's row: a role's row
means that a role IS recorded.*

*Since §22 (S14.2): two collections more, in the same first group of `atmIndexedModels()`
(`atm-indexes.ts:150-151`) and in the manifest (`atm.module.ts:572-573`): `atm_standing_crews` (one
standing row per van and van slot, `ux_vehicle_slot`; no branch, no date, no pair token) and
`atm_standing_crew_heads` (the standing page's per-branch version, `ux_branch`) — §22.5. Since §26 there
is one row per van, standing crew and van slot (`ux_vehicle_ordinal_slot`) and one head per branch and
standing crew (`ux_branch_ordinal`): §26.2.*

### 8.3 `apps/api/src/modules/atm/operations-boundary.ts` (new) — the catalogs, read only

> **Changed 2026-12-22** ([atm-crew-lists.md](atm-crew-lists.md) CL-2, §5.4): the sectors and the types
> are ATM's own lists (`atm/crew-lists/`), and a direction is judged against its sector's lines
> (`crew-line.ts`) before the areas' rule. Only the areas, the cash types and the direction rule are
> read from Operations.

Operations owns «المناطق», «القطاعات», «أنواع التشغيل» and the direction store rule over the areas;
ATM reads them here and copies none (R-4):

```ts
export const activeAreaNames: () => Promise<string[]>;                     // operationsAreaRepository.activeNames (areas/area.repository.ts:14)
export const sectorsInOrder: () => Promise<OperationsSectorDto[]>;         // every live sector, archived included, bySectorOrder
export const sectorsByIds: (ids: readonly string[]) => Promise<{ id: string; isActive: boolean }[]>;
export const shiftTypesInOrder: () => Promise<OperationsShiftTypeDto[]>;   // listAll + byShiftTypeOrder (shift-type.service.ts:40-42)
export const shiftTypesByIds: (ids: readonly string[]) => Promise<{ id: string; isActive: boolean }[]>;
export { directionResolver } from '../operations/crew/crew-direction';    // the CIT rule exactly; imports contracts, shared/errors and the area repository only
```

`sectorsInOrder` and `shiftTypesInOrder` answer DTOs through Operations' own mappers
(`toShiftTypeDto`, `operations/operations.mappers.ts:85`, which the shift-type controller imports at
`shift-types/shift-type.controller.ts:11`; `toSectorDto` beside it, §6.2), so no mapping is copied. A
source spec pins the file's imports to the areas, sectors and shift-types folders,
`operations/operations.mappers.ts` and `crew/crew-direction.ts`. Two things ATM needs that are **not**
catalogs do not cross:

- **Absence and leave** — `atm/crew/crew-availability.ts` (new) `atmCrewAvailabilityOn(ids, day)`:
  one `getDirectoryAttendanceDay` and one `approvedLeaveEmployeeIds` read (`platform/directory`), then
  the pure decision `crewAvailabilityFrom`. That function and `attendanceBucket` move from
  `operations/crew/crew-requirements.service.ts:53-100` to `packages/contracts/src/modules/operations.ts`
  beside `OperationsCrewAvailability` (`:1865`); the service re-exports both, so `crewAvailabilityOn`
  and `attendance-bucket.spec.ts` are unchanged and the two boards decide alike (DA-17).
- **Uncoded cars** — `uncodedOf`, `isUnidentified` and `NamedVehicle` move from
  `operations/crew/uncoded-vehicles.ts` to `packages/contracts/src/modules/operations-vehicle-codes.ts`
  beside `vehicleCodeNamesNothing` (`:36`), whose only import they need; `uncoded-vehicles.ts`
  re-exports them, so its callers do not change.

### 8.4 Settings — none added; the leader list's setting is the crew list (D8, R-5)

> **Since §21 (RT-1, RT-4):** one ATM setting is added, `atm.crewJobTitleIds` — the crew's HR job
> titles, ticked on a card of its own. While it holds titles, the crew is their holders; the leader
> list's setting below is the crew list only while it is empty. The leader pickers are unchanged.

The ATM crew departments are the existing `atm.maintenanceLeaderDepartmentIds` (`atm/atm.settings.ts:31-44`),
ticked on `/atm/settings` «موظفو الصراف الآلي — قائمة القائد», read through the leader list's own source
(§5.5). No key is added to `AtmSettingKeys` or declared in `atm.settings.ts`, so the settings
registry, the system settings screen and its spec (`SettingsPage.spec.tsx`) are unchanged; no card,
endpoint or `MANAGED_ELSEWHERE` row is added (`settings-catalog.ts:132` already sends the key to
`/atm/settings`). Three existing descriptions are made true for the new reader — the setting's own
(`atm.settings.ts:33-38`, S4), the card's hint and the system settings description (App. A.4, S7):
they now also name the ATM crew board.

**Why one setting.** `atm.maintenanceLeaderDepartmentIds` already answers "who is ATM in HR": its own
comment says "who staffs the ATM department is one fact about the company, not a per-branch opinion"
(`atm.settings.ts:41-42`), its card is «موظفو الصراف الآلي», and the owner names one population
(«القادة والاخصائيين اللى متعينين من الhr انهم ATM», A4). A second setting would be a second answer
to the same question, read differently. Whether the leader pickers and the crew board should ever
differ is owner question 13 (§14.3); the default is that they do not, and a second setting, if the
owner says otherwise, is a later and separate change.

### 8.5 The branch (D1, R-1, R-2) — `apps/api/src/modules/atm/crew/crew-branch.ts` (new)

> **Changed 2026-12-22** ([atm-crew-lists.md](atm-crew-lists.md) CL-1, §5.1): the module's refiner skips
> the crew routes, and no function here resolves a branch through the links. A caller is where HR and
> his grants put him; `filedAs` stays on the wire as the board's one branch, here and in §8.6, §8.7
> and §22.7.

| Function | Does |
|---|---|
| `atmCrewReadableBranches(ctx)` | the branches the board may be read for, as ATM files them (X-9), in the top bar's order; `own` → `[]` (R-2). Body: Appendix B.6 |
| `requireAtmCrewReadable(ctx, branchId, field)` | the branch resolved through the links (`resolveLinkedBranchId`, `atm-context.ts:141-142`), then 400 `OUT_OF_REACH` outside the list |
| `requireAtmCrewPlannable(ctx, branchId)` | …then 403 unless `keyReachesBranch(ctx, 'atmCrew.plan', b)` for the resolved branch `b` (DA-2, DA-23). The refiner has already moved every reach held in a linked source to its target (`actAsLinkedBranch`, `atm/branch-links/link-context.ts:42-67`), so the target is the one branch asked |

- **`GET /atm/crew-board/context`** (`atmCrew.view`) answers `AtmCrewContextDto { branches: { id; name;
  canPlan }[]; defaultBranchId }` = `branchChoices(ctx, await atmCrewReadableBranches(ctx), (id) =>
  keyReachesBranch(ctx, 'atmCrew.plan', id))` + names (§7.1). The board and the roles screen both read
  it. The module's refiner has already moved a caller placed in a linked source to its target on `/atm`
  (`atm.module.ts:347-350`), so `ctx.branchId` and the default are the target. **Since §19** the
  default is the top bar's branch when offered, else the caller's own, else the first listed (OB-1,
  OB-6), chosen among the branches the answer names (OB-2).
- **Reads** (`GET /atm/crew-board`, `GET /atm/crew-roles`): `branchId` **required**, as on the writes;
  missing → 400 `VALIDATION_FAILED` `{ field: 'query.branchId', code: 'INVALID_TYPE' }` (zod's
  "Required", reported by `validate.ts:18-23`); present → `requireAtmCrewReadable(…, 'query.branchId')`.
  There is no second default rule on the server: the page sends the address's branch or the context's
  `defaultBranchId` (§10.1). These endpoints are new and have no caller that omits it.
- **Writes** (`POST /atm/crew-board`, `PUT /atm/crew-roles/:employeeId`): `body.branchId` required;
  `requireAtmCrewPlannable(ctx, body.branchId)` → 400 `OUT_OF_REACH` (`body.branchId`), then 403 (DA-2).
- `filedAs = branchesFiledAs(links, branchId)` (X-9) for people, vans, the board's rows and the save's
  replacement set; the day head is the resolved branch's alone (§8.2). The board answers `filedAs`
  and the save sends it back, so a draft read before a link change is refused as stale (§8.7
  step 1; re-run Z1).

### 8.6 `GET /atm/crew-board?date=&branchId=` — `atmCrew.view`

`AtmCrewBoardQuerySchema = z.object({ date: CrewDate.optional(), branchId: objectId() }).strict()` —
`branchId` required (§8.5).

`crew/crew.service.ts` `board(query, ctx, now)`:

1. The branch (§8.5), resolved through the links; `filedAs = branchesFiledAs(links, branchId)`,
   answered as the board's `filedAs`; `date = query.date ?? addDays(cairoDateString(now), 1)` (`addDays`, `settlement-context.ts:118`);
   `today = cairoDateString(now)` (`atm/shared/cairo-time.ts:36`); `past = date < today`.
2. **First, on its own:** the day head's `version` for `(branchId, date)` — the board branch's own;
   a head filed under a linked source is ignored (0 if none). **Then, in parallel** (code review
   2026-12-02; the zone set's read, `atm/map/map.service.ts` `zones()`, and the CIT board read the same
   way): a save committing between the two reads gives newer rows under the older version, so the
   next save from that draft is a 409; read together, the rows could come first and be labelled with
   the newer version, and that draft's whole-day save would undo the other desk's save. The save's
   answer (§8.7) is this read too. The rest: the live rows of `branchId ∈ filedAs` and
   `date` (`ix_branch_date`), so rows filed under a linked source before its link show on its
   target's board, as the register reads its rows (`atm/register/register.service.ts:240-247`);
   `atmOperationIds()`; sectors, shift types, area names (§8.3); `vehicleTypeNames()`; the leader
   list's source (`atmLeadersService.source()`, §5.5).
3. `vans = atmVans(filedAs, operationIds)`: the branch's active ATM vans (D8). `duty = dutyRowsOn(day)`
   kept for vans in `vans` only → the Fleet roster vans.
4. **`vans`** of the payload, in Fleet code order: every roster van with its saved `main` and `evening`
   rows (or null); then every van a saved row holds that is not a roster van (off-roster, or no longer
   an ATM van of the branch), in the order its first row was created, with `isAtmVan = vans.has(id)`
   (DA-14) and its facts from `vanFacts`.
5. **`vehiclelessRows`**: saved rows with `vehicleId: null`, in creation order.
6. **`freeVans`**: `vans` minus the roster vans minus every van a saved row holds, each with
   `inWorkshop`. The web works out per shift what the draft still frees (§10.11).
7. **`workshopVehicleIds`**: `vansInWorkshop(every van of steps 4 and 6, day)`.
8. **`people`** (`crew/crew-people.ts`, §5.5): the leader list's effective departments' employees, not exited,
   `branchId ∈ filedAs` → `inCrew: true`; plus every person seated on a row of steps 4–5 who is not
   among them → `inCrew: false` (DA-14), read with `getDirectoryEmployees`. For all: the role
   (`atm_crew_roles` by employeeId; `atmCrewRoleOf`), `roleRecorded`, the job title
   (`jobTitleRepository.findByIdsSystem`, the CIT read `crew-requirements.service.ts:261-277`),
   `availability = atmCrewAvailabilityOn(ids, day)` (DA-17). Sorted: leaders first, then Arabic name,
   then code.
9. `canPlan = !past && keyReachesBranch(ctx, 'atmCrew.plan', branchId)` (DA-23).

```ts
export interface AtmCrewRowDto {
  id: string; vehicleId: string | null; shift: AtmCrewShift; sectorId: string | null;
  direction: string | null; plannedTime: string | null; shiftTypeId: string | null;
  rowColour: OperationsCrewRowColourSetting | null;
  leaderEmployeeId: string | null; specialist1EmployeeId: string | null; specialist2EmployeeId: string | null;
  createdAt: string;
}
export interface AtmCrewVanDto {
  vehicleId: string; vehicleCode: string; uncoded: OperationsUncodedVehicleDto | null;
  onRoster: boolean;                                   // Fleet has a duty row for it that day
  drivers: { employeeId: string; fullNameAr: string | null }[];  // Fleet's, by name only (as CIT)
  isAtmVan: boolean;                                   // false → «لم تعد سيارة صراف آلي في هذا الفرع»
  main: AtmCrewRowDto | null;                          // its saved morning or «صباحي ومسائي» row
  evening: AtmCrewRowDto | null;
}
export interface AtmCrewFreeVanDto {
  vehicleId: string; vehicleCode: string; uncoded: OperationsUncodedVehicleDto | null; inWorkshop: boolean;
}
export interface AtmCrewPersonDto {
  employeeId: string; code: string; fullNameAr: string; status: string;
  jobTitle: { id: string; name: LocalizedString } | null; phone: string | null; branchId: string | null;
  role: AtmCrewRole; roleRecorded: boolean; inCrew: boolean;
  availability: 'absent' | 'onLeave' | null;
}
export interface AtmCrewBoardDto {
  date: string; today: string /* ISO midnight UTC of Cairo today — what isCrewRecord reads */; past: boolean;
  branch: { id: string; name: LocalizedString }; canPlan: boolean; version: number;
  filedAs: string[];   // branchesFiledAs(links, branch.id): the target first, then its linked sources; the save sends it back (§8.7 step 1)
  vans: AtmCrewVanDto[]; vehiclelessRows: AtmCrewRowDto[]; freeVans: AtmCrewFreeVanDto[];
  workshopVehicleIds: string[]; unidentifiedVehicles: number;
  people: AtmCrewPersonDto[]; peopleSource: AtmLeaderDepartmentsSource;  // 'configured' | 'byName' | 'none'
  sectors: OperationsSectorDto[]; directions: string[]; shiftTypes: OperationsShiftTypeDto[];
}
```

`today` (an ISO instant) and `past` are the pair `isCrewRecord` reads from a board
(`Pick<OperationsCrewBoardDto, 'today' | 'past'>`, slicing `today` to 10 characters;
`apps/web/src/modules/operations/lib/crew-record.ts:22-38`); the day itself is passed to it
separately. `date` is `'YYYY-MM-DD'` because ATM keys days as strings (DA-1); CIT's `date` is an
instant (`crew.service.ts:470`).
`unidentifiedVehicles` counts free ATM vans whose code and plate both name nothing (`isUnidentified`),
left out of `freeVans`: CIT's Round 32 rule. An empty `vans` is shown on the page (§10.8).

*Since §22 (S14.3): the answer has one field more, `projection` (`atm-crew.ts:405`; §22.6). On a day
no branch filed as the board's ever saved — the board branch's head reads 0, no live row exists, and
no branch of `filedAs` has a head on the date (`anyDayHead`, `crew-assignment.repository.ts:72`) —
the read takes the standing rows of the branch's vans and answers them projected onto the day by the
save's own checks, with what those checks leave off; on any other day, and when no standing row holds
a van of the branch, `projection` is null (`crew.service.ts:394-436`). Step 8, the people, is read
before step 4, so that it takes the standing seats too; step 4 brings on, after the vans above, every
off-roster van a projected row holds (`:477`); step 6 leaves those vans out of `freeVans`, and step 7
reads their workshop with the rest (§22.6.3).*

### 8.7 `POST /atm/crew-board` — `atmCrew.plan` — the whole day of one branch

```ts
const slot = () => objectId().nullable();
export const SaveAtmCrewRowSchema = z.object({
  id: objectId().optional(),                   // a saved row of this board and date; absent → new
  vehicleId: objectId().nullable(),
  shift: z.enum(ATM_CREW_SHIFTS),
  sectorId: objectId().nullable(),
  direction: z.string().min(1).transform(normalizeOperationsDirection).nullable(),
  plannedTime: z.string().min(1).max(40).nullable(),
  shiftTypeId: objectId().nullable(),
  rowColour: OperationsCrewRowColourSchema.nullable(),
  leaderEmployeeId: slot(), specialist1EmployeeId: slot(), specialist2EmployeeId: slot(),
}).strict();
export const SaveAtmCrewPlanSchema = z.object({
  branchId: objectId(), date: CrewDate, version: z.number().int().min(0),
  filedAs: z.array(objectId()).min(1).max(ATM_BRANCH_LINKS_MAX + 1),   // the board's, sent back (step 1)
  rows: z.array(SaveAtmCrewRowSchema).max(500),
}).strict().superRefine(atmCrewPlanIssuesToZod);     // §8.1
```

`ATM_BRANCH_LINKS_MAX` (100, `packages/contracts/src/modules/atm-settings.ts:195`) caps the links,
so a target has at most that many sources plus itself.

**Whole-day semantics:** the rows are the board's plan for the date. The board's saved rows are the
live rows of `branchId ∈ filedAs` and `date` (§8.6 step 2). A saved row not named by any `id` is
deleted (soft). A row the save creates is filed under the board's `branchId`; a named row keeps its
own `branchId`, so a row filed under a linked source stays filed there (§8.2; re-run Z2), and an
update never writes `branchId`. A row with no van, no person, no field and no `pairToken` is skipped (a
blank evening row of a pair is kept, revision 5). `pairToken` left out keeps a saved row's token and
gives a new row none; a row with a van is stored with none. The web never
sends a blank «صباحي» main row of a roster van, nor of a van whose evening row holds it, nor a new
van-less row whose only change is its shift (§10.7). *Since §24.1 a saved row may take the van slot
another saved row of the same save leaves, or exchange slots with it: the row in the way is moved aside
inside the transaction (`AtmVanSlots`), so step 10's unique index refuses only another branch's save.*
`rows ≤ 500` is the CIT cap (`operations.ts:2651`); an ATM day holds at most two rows per ATM van
plus its van-less rows (K-9).

`plan(input, ctx, now)` — every refusal writes nothing:

| Step | Check | Answer |
|---|---|---|
| 1 | §8.5 write rule on `body.branchId`; then `body.filedAs` equals, as a set (lowercased, as `branchesFiledAs` answers), the current `branchesFiledAs(links, b)` for the resolved branch `b`, the links read once for the request (re-run Z1) | 400 `OUT_OF_REACH` / 403; a different `filedAs` → 409 `ATM_CREW_PLAN_STALE` (a link saved, changed or removed since the draft was read, or a tab still on a source that has since been linked) |
| 2 | `date < today(Cairo)` | 422 `ATM_CREW_DAY_IN_PAST` `{ field: 'body.date', code: 'MIN_DATE', message: today }` |
| 3 | every `id` names a live row of `branchId ∈ filedAs` and `date` | 400 `{ field: 'body.rows.i.id', code: 'UNKNOWN_ROW' }` |
| 4 | newly placed vans (a new row with a van, or a van other than the saved row's): `vanFacts` + the ATM ids + `filedAs` + workshop on the day | 422 `ATM_CREW_VEHICLE_REFUSED`, one detail per row `{ field: 'body.rows.i.vehicleId', code: 'NOT_ACTIVE' \| 'NOT_ATM' \| 'OTHER_BRANCH' \| 'IN_WORKSHOP', message: vehicleCode }`; `IN_WORKSHOP` only for a van not on the day's Fleet roster (CIT's rule, T11); an id absent from `vanFacts` (Fleet holds no car with that id) → `NOT_ACTIVE`, message the id, as on CIT (§7.6; re-run R3) |
| 5 | newly placed people (a person in a slot the saved row did not hold them in, or any person of a new row): in `people` with `inCrew`, not exited, not away, a role recorded (since §20, RM-6), role fits the slot | 422 `ATM_CREW_PERSON_REFUSED` `{ field: 'body.rows.i.<slot>', code: 'NOT_CREW' \| 'EXITED' \| 'ABSENT' \| 'ON_LEAVE' \| 'NO_ROLE' \| 'WRONG_SLOT', message: employeeId }`; since §21, `RESERVE_SLOT` for a reserve in a specialist's slot (RT-9) |
| 6 | newly chosen `sectorId` / `shiftTypeId` live and active (a kept archived one stays) | 422 `ATM_CREW_UNKNOWN_SECTOR` / `ATM_CREW_UNKNOWN_SHIFT_TYPE` `{ field: 'body.rows.i.sectorId' \| 'body.rows.i.shiftTypeId' }` |
| 7 | direction: `directionResolver()` with the saved row's text as `kept` | 400 `TOO_SMALL` / `TOO_BIG` (the CIT rule) |
| 8 | transaction (`unitOfWork`, `platform/kernel/unit-of-work.ts:5`): the CAS on the board branch's day head, `(branchId, date)` (§8.2) | 409 `ATM_CREW_PLAN_STALE` |
| 9 | inside it: other branches' live ATM rows of the date (`branchId ∉ filedAs`) — a van slot or a person shift taken. The van half only words the refusal (step 10's index decides); the person half is best-effort (DA-18, G-20) | 409 `ATM_CREW_VEHICLE_TAKEN` `{ field: 'body.rows.i.vehicleId', message: vehicleCode }` / 409 `ATM_CREW_PERSON_TAKEN` `{ field: 'body.rows.i.<slot>', message: employeeId }` |
| 10 | writes: soft-delete the unnamed rows first, then updates (only when the snapshot differs; an update never writes `branchId`, re-run Z2), then creates, each filed under the board's `branchId` — so a van moving between two rows of this board never meets its old row in `ux_date_vehicle_slot`; an E11000 left after that is a concurrent other-branch save | 409 `ATM_CREW_VEHICLE_TAKEN` |

Steps 4–7 read Fleet and HR facts before the transaction: hints for the refusal's wording (the
governing rule). Step 1's links are a setting, also read before the transaction: a link saved in the
instant between that read and the commit is not caught (links change rarely, by an administrator,
`PUT /atm/branch-links`). After commit: `auditService.recordMany` — one row per created, updated or
deleted crew row (§11.3) — then `signalCrewBoard(branchId, date)`. Answer:
`{ ...board, changedCount }` with `board: AtmCrewBoardDto` (CIT's shape, `crew.controller.ts:24-29`).

`signalCrewBoard(branchId: string, date: string | null): Promise<void>` (`atm/crew/crew-signals.ts`):
a plan save sends its date; a role save sends `null` (every date of the branch).

### 8.8 Error codes — `packages/contracts/src/errors/index.ts`, a new block after the settlements one (`:495+`)

| Code | HTTP | Detail codes |
|---|---|---|
| `ATM_CREW_PLAN_STALE` | 409 | — (another desk saved this branch's day since the draft was read, or a branch link changed which branches' rows the board holds: §8.7 step 1) |
| `ATM_CREW_DAY_IN_PAST` | 422 | `MIN_DATE` |
| `ATM_CREW_VEHICLE_REFUSED` | 422 | `NOT_ACTIVE`, `NOT_ATM`, `OTHER_BRANCH`, `IN_WORKSHOP` |
| `ATM_CREW_VEHICLE_TAKEN` | 409 | — (another branch's row holds the van in that slot; the field names the row) |
| `ATM_CREW_PERSON_REFUSED` | 422 | `NOT_CREW`, `EXITED`, `ABSENT`, `ON_LEAVE`, `NO_ROLE` (since §20), `WRONG_SLOT`, `RESERVE_SLOT` (since §21) |
| `ATM_CREW_PERSON_TAKEN` | 409 | — (another branch's row seats the person in that shift) |
| `ATM_CREW_UNKNOWN_SECTOR` | 422 | — |
| `ATM_CREW_UNKNOWN_SHIFT_TYPE` | 422 | — |
| `ATM_STANDING_CREW_STALE` (*since §22, S14.1*) | 409 | — (the standing page's save: another desk saved that branch's standing crew, a branch link changed, or Fleet moved a van a named row holds; `errors/index.ts:639-645`, §22.7.4) |

Reused: `VALIDATION_FAILED` (400: `OUT_OF_REACH`, `UNKNOWN_ROW`, the five codes of §8.1 — reported as
`CUSTOM` with the code in `message`, `TOO_SMALL`, `TOO_BIG`, and zod's own, a read without `branchId`
included), 403. `ATM_WORK_BRANCH_REQUIRED` is not used: the reads require `branchId` (§8.5).

### 8.9 Routes and folder — `apps/api/src/modules/atm/crew/`, mounted at `/atm/crew-board`

| Method & path | Guard | Validation | Handler |
|---|---|---|---|
| `GET /context` | `authenticate`, `authorize('atmCrew.view')` | — | `context` |
| `GET /` | `authenticate`, `authorize('atmCrew.view')` | query `AtmCrewBoardQuerySchema` | `board` |
| `POST /` | `authenticate`, `authorize('atmCrew.plan')`, `rateLimit` 30/min per user (the zone save's limit, `atm/map/map.routes.ts:46-68`) | body `SaveAtmCrewPlanSchema` | `plan` |

Files: `crew-assignment.model.ts`, `crew-day.model.ts`, `crew-assignment.repository.ts`
(`liveForBranchDay`, `liveForDate`, `dayVersion` — the day head's version, 0 when absent — the
writes and the CAS; `BaseRepository` with `{}` scope — the service applies the branch;
`liveForBranchDay` takes the `filedAs` list), `crew-branch.ts` (§8.5), `crew-people.ts`
(§5.5), `crew-availability.ts` (§8.3), `crew.service.ts`, `crew.controller.ts` (thin, ADR-003),
`crew.routes.ts`, `crew-snapshot.ts` (the audited snapshot), `crew-plan-checks.ts` (pure steps 3–6 and
9, unit-tested), `crew-signals.ts`.

### 8.10 As built (S4) — what the text above left open, and how the code fills it

S4 is built as §8.1–§8.9, §9.1 and §11 say. Where they named a shape but not every field, or a
function by a different signature, the code does the following (no rule changed):

- **Signatures.** `requireAtmCrewReadable(ctx, branchId, field)` and `requireAtmCrewPlannable(ctx,
  branchId)` answer `{ branchId, name, links }`: the branch resolved through the links, its name, and
  the links as read — once per request, then handed to `atmCrewReadableBranches(ctx, links?)` and
  `atmCrewPeople(branchId, seatedIds, links?)`, which read the stored links themselves only when
  given none. The plan rule is `atmCrewPlans(ctx, b)` = `keyReachesBranch(ctx, 'atmCrew.plan', b)`.
  The branch check of the board read and of the save runs in the service, as §8.6 step 1 and §8.7
  step 1 list it; the controllers are thin (ADR-003). The contracts add what the text used without
  naming: `ATM_CREW_SLOT_FIELDS` / `ATM_CREW_SLOT_FIELD` / `AtmCrewSlotField` (the three slot
  fields of the wire) and `AtmCrewPlanResultDto` (the board plus `changedCount`).
- **Ids.** `objectId()` takes capitals, so the save lowercases every id it is sent (the rows' ids,
  vans, sectors, types, slots and `filedAs`) before it compares them with stored ones; the role PUT
  lowercases the employee id. The plan rules of §8.1 run at the validation edge, before that, so they
  compare ids lowercased themselves (code review 2026-12-02): before, `'aaaa…'` and `'AAAA…'` passed
  them as two people and the save stored one person twice in a shift.
- **Details the text left open.** `ATM_CREW_UNKNOWN_SECTOR` / `ATM_CREW_UNKNOWN_SHIFT_TYPE`: `{ field:
  'body.rows.i.sectorId' | 'body.rows.i.shiftTypeId', code: 'NOT_ACTIVE', message: <its id> }` (not
  live, or archived). `ATM_CREW_VEHICLE_TAKEN` / `ATM_CREW_PERSON_TAKEN`: `code: 'TAKEN'`, `message`
  the van's code / the employee id. `UNKNOWN_ROW`: `message` the id. The role PUT's refusal:
  `{ field: 'params.employeeId', code: 'NOT_CREW', message: <employee id> }`.
- **Step 4's order** is the table's: `NOT_ACTIVE` (or an id Fleet does not know, named by the id),
  then `NOT_ATM`, `OTHER_BRANCH` (Fleet branch not in `filedAs`), `IN_WORKSHOP` (off the day's whole
  Fleet roster only). **Step 5's:** HR knows nobody by the id → `NOT_CREW`; HR's status `exited` →
  `EXITED` (read through HR's own lookup, so a person who has left is named so even though the crew
  list no longer holds him); not of the branch's crew → `NOT_CREW`; then `ABSENT`, `ON_LEAVE`,
  (since §20, RM-6) `NO_ROLE` — of the crew but no role recorded on «القادة والأخصائيون» — and
  `WRONG_SLOT`. A person moved to another slot of his own row is newly placed in it.
- **"A row with no van, no person and no field is skipped":** the fields are sector, direction, time,
  type and colour; a shift alone is not content. A new row with a van is created even when blank
  (the web does not send a blank roster van's main row, §10.7).
- **The no-op test** compares a row's facts (van, shift, sector, direction, time, type, colour, the
  three slots) as JSON; an unchanged row is neither written nor audited. The audited snapshot is
  `branchId`, `date`, then those facts (§11.3). Every save moves the day head by one, one that
  changes nothing included (§8.2: "every later save").
- **Step 9 asks every row of the plan**, as the CIT board's Q11 asks the day's end state, not only
  what is newly placed: a seat kept from before that another branch's row seats in a clashing shift
  is refused too, naming it. Its van half keys on the van slot, the index's own key, so it only words
  what `ux_date_vehicle_slot` refuses: another branch's «صباحي ومسائي» row and this board's evening
  row on one van are not refused across branches (within one plan `atmCrewPlanIssues` refuses them).
  Recorded with G-20.
- **Step 10.** Deletes, then updates, then creates, each in the save's transaction; an E11000 answers
  409 `ATM_CREW_VEHICLE_TAKEN` naming the row whose write met it. Two kept rows swapping their vans in
  one save (X: V→W, Y: W→V) would meet the index the same way; the web never sends that (a van's row
  is keyed by its van, §10.7, and only a van-less row takes a van).
- **The board's read.** It reads this board's rows only (`liveForBranchDay`), not other branches':
  a free van another branch's row holds (a van moved between branches in Fleet since) is offered, and
  the save refuses it (step 9, the index). The roster vans are the branch's ATM vans Fleet rosters that
  day; a held van outside them (off the roster, or no longer an ATM van of the branch) reads `onRoster`
  and its drivers from Fleet's whole roster of the day. Fleet's facts are read only for held vans not
  among the branch's ATM vans. `freeVans` keep Fleet's code order (the web groups them, §10.11);
  `workshopVehicleIds` follow the order the board shows the vans, then the free ones.
- **The role PUT.** A role already recorded as sent writes nothing, audits nothing and sends no signal;
  it answers the person. Otherwise one upsert by employee (`findOneAndUpdate` with `upsert`), audited
  `create` (changes `employeeId`, `role`) or `update` (changes `role`), then `signalCrewBoard(branch,
  null)`. `signalCrewBoard` reads the day head's id after the commit (one read) to name it.
- **Routes.** The save's per-user limit is named `atm-crew-board-save` (30 a minute, the zone save's).
- **Checks.** The permission matrix regenerates unchanged (it reads the contracts' catalog, which
  holds no ATM key); `check-page-registry` counts the new page and both keys. The new lint block was
  checked to refuse a Fleet and an Operations import elsewhere under `modules/atm` (a probe file, not
  committed).
- **Test notes.** `crew-board.spec.ts` also mocks `platform/organization` (`branchService.options()`,
  for the branch's name and reach); `crew-plan-checks.spec.ts` covers steps 3 and 9 besides 4–6;
  `atm-crew-roles.spec.ts` adds one persona (views at organization, plans B) for the PUT's 403 of
  the write rule, which the route's guard alone does not reach; `atm-crew-board.spec.ts` clears the
  save's rate-limit counter before each case.

---

## 9. «القادة والأخصائيون» — the roles screen (B3, D9)

### 9.1 API — `apps/api/src/modules/atm/crew-roles/` (new), mounted at `/atm/crew-roles`

| Method & path | Guard | Body / query | Answer |
|---|---|---|---|
| `GET /` | `authenticate`, `authorize('atmCrew.view')` | query `AtmCrewRolesQuerySchema = z.object({ branchId: objectId() }).strict()` — required (§8.5 read rule) | `AtmCrewRolesDto { branch, canPlan, peopleSource, people: AtmCrewRolePersonDto[] }` — every `inCrew` person of §8.6 step 8 (no availability): `employeeId, code, fullNameAr, jobTitle, role, roleRecorded`. `canPlan` as DA-23, without the past-day term. |
| `PUT /:employeeId` | `authenticate`, `authorize('atmCrew.plan')` | `SetAtmCrewRoleSchema = z.object({ branchId: objectId(), role: z.enum(ATM_CREW_ROLES) }).strict()` | the person's `AtmCrewRolePersonDto` |

`PUT`: the §8.5 write rule on `body.branchId` (400 `OUT_OF_REACH`, 403); the employee must be an
`inCrew` person of that branch → else 422 `ATM_CREW_PERSON_REFUSED` `NOT_CREW`; upsert by `employeeId`
(`$set: { role, branchId }`) — last write wins, as `PUT /operations/crew-board/requirements/:employeeId`
does (DA-13). Audited `{ moduleId: 'atm', entityType: 'crewRole', entityId: <row id> }`, create/update,
changes `role` (+ `employeeId` on create); then `signalCrewBoard(branchId, null)`. A role change never
edits a saved crew row: a leader already in a specialist slot keeps the seat and is marked (§10.10).
*Since §26 (TW-7, TW-8) the PUT takes `ATM_CREW_ROLE_CHOICES`, the three roles and `'notInCrew'`; the list
and the PUT read the people through `atmCrewRolePeople`, which holds those too, and `inCrew` is not asked.*
*Since §27 `PUT /:employeeId/nickname` stands beside it, by the same rules, and both answers carry
`nickname` (§27.2).*

Files: `crew-role.model.ts`, `crew-role.repository.ts` (`findByEmployees`, `upsert`),
`crew-roles.service.ts`, `crew-roles.controller.ts`, `crew-roles.routes.ts`. People come from
`crew/crew-people.ts` (§5.5).

### 9.2 Where the people come from — the existing card, unchanged

The roles screen lists the people of §5.5: the leader list's departments (`atm.maintenanceLeaderDepartmentIds`),
ticked on the existing card «موظفو الصراف الآلي — قائمة القائد». The card, its endpoints
`GET/PUT /atm/leaders/departments` (`atm/leaders/leaders.routes.ts:36-48`) and their answers are not
changed; only the card's hint gains the crew board's name (App. A.4). No new prefix, endpoint or card.
*Since §21 (RT-1, RT-4): while `atm.crewJobTitleIds` holds titles, the roles screen lists their holders
instead, and a new card on `/atm/settings` ticks them (`/atm/crew-job-titles`).*

---

## 10. Web

### 10.1 «الفرع» — one selector rule on the three screens (D1, D9, R-1)

`apps/web/src/modules/operations/lib/crew-branch.ts` (new, pure): `pickBoardBranch(param, context)` —
the address's branch when offered, else `context.defaultBranchId`, else (since §19, OB-3) the first
offered, else `null`. The ATM pages import
it (§10.3 lists it). It exports no list of remembered params: the census reads each page's own
literal (step 3).

1. The page asks for its context first (`useOperationsCrewContext()` / `useAtmCrewContext()`); until it
   answers, nothing else is asked (the ATM map's rule, `docs/12-planning/atm-map-zones.md` §8.3).
2. `branch = pickBoardBranch(sp.get('branch'), context.data)`. When it differs from the address, the
   address is rewritten with `replace`, as the map does (`MachineMapPage.tsx:270-281`); the remembered
   filter then stores the branch actually shown.
3. Each page declares its own literal at module level — `const REMEMBERED_FILTERS = ['branch'] as
   const;` on both boards, `const REMEMBERED_FILTERS = ['branch', 'q'] as const;` on the roles
   screen — and calls `useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);`. The census reads that
   literal from the page's own source and fails a page that declares none
   (`apps/web/src/shared/lib/remembered-filters-coverage.spec.ts:541-547, 575-582`); the form is
   `RequirementsPage.tsx:123, 171`'s (re-run R1). The date is never remembered (the day is the
   board). A URL that already carries a query wins (`apps/web/src/shared/lib/useRememberedFilters.ts:21-27`).
4. **One branch offered:** the selector shows its name, disabled, so the desk always sees which branch
   it plans. **Several:** a select listing them by code. **None** (`branches: []`): one line
   (`branchNone`) and nothing more is asked. **Since §19** (OB-3) several offered never leave the
   page without a branch: it opens on the context's default (the top bar's branch, else the user's
   own, else the first listed, OB-1), drawn at once, and the select stays open to switch. **`branch ===
   null`** is only the context still out or refused, or none offered: the selector reads «اختر الفرع»
   (its placeholder, `branchSelect`), one line says why, and the table, pools and acts are not drawn.
   (Before §19 a page with several offered and no default read the line `branchChoose` here and drew
   nothing; the line is gone.)
5. Every read sends `branchId`; the board, the pool and the save use the same `branch`.
6. The page's one plan gate also asks the branch:
   `const branchCanPlan = context.data?.branches.find((b) => b.id === branch)?.canPlan === true;`,
   joined to the gate the page already has. On CIT the grant line stays verbatim,
   `const mayPlan = can('operationsCrew.plan');` (`CrewBoardPage.tsx:383`), and only the gate changes:
   `const canPlan = mayPlan && branchCanPlan && !isRecord;` (`:397`). So
   `crew-round32.spec.tsx:323-328` keeps its two `mayPlan` and its "no
   `can('operationsCrew.plan') &&`", and only its `:324` expectation changes (App. C.2).
7. Changing the branch with unsaved work goes through the leave dialog. Both pages hold
   `useUnsavedGuard` (`apps/web/src/modules/atm/lib/useUnsavedGuard.ts:97-104`; on CIT as `guard`,
   `CrewBoardPage.tsx:483`), and `setBranch` asks `guard.confirmLeave` as `setDay` does
   (`CrewBoardPage.tsx:1324-1330`). A new (day, branch) starts a fresh history; a draft is never
   rebased across branches (DC-16).
8. Control: `FilterWithIcon` + `shared/ui/form` `Select` (the register's control,
   `RegisterFilters.tsx:214-231`), `sm:w-36`, the first control of the board's filter bar (CIT and ATM)
   and of the roles screen's toolbar.

### 10.2 CIT web changes

**API and queries** (`apps/web/src/modules/operations/api/`):
- `operations-api.ts:311-331`: add `getCrewContext()`, `getCrewBranchBoard(date, branchId)`,
  `getCrewBranchDirectory(date, branchId)`; `planCrew` (`:322-325`) answers
  `OperationsCrewBranchBoardDto & { changedCount }`; `getCrewBoard`/`getCrewDirectory` unchanged (the
  dialogs).
- `operations-queries.ts:654-666`: `useOperationsCrewContext()` (key `listKey(MODULE, 'crewContext', {})`,
  `staleTime` 5 minutes); `useOperationsCrewBranchBoard(date, branchId, enabled)` (key
  `listKey(MODULE, 'crewBoard', { date: date ?? 'tomorrow', branchId })`);
  `useOperationsCrewBranchDirectory(date, branchId)` (enabled when both are non-null — the page
  never asks the branched pool without the board's day; key `listKey(MODULE, 'crewDirectory',
  { date, branchId })`). The two existing hooks and keys are unchanged, so every
  spec that seeds them stays valid. `usePlanOperationsCrew` (`:695-707`) is unchanged: it invalidates by
  prefix.

**Libraries** (`apps/web/src/modules/operations/lib/`):
- `crew-branch.ts` (new, §10.1).
- `crew-plan.ts`: `toPlan` (`:997-1017`) returns `Omit<PlanOperationsCrew, 'branchId'>` (body
  unchanged; the page adds the branch); `looseRowNumber` (`:1161-1164`) takes an optional third
  argument `numbers?: { saved: Readonly<Record<string, number>>; total: number }` — a saved row →
  `saved[crewId]`, a row added on screen → `total + its place among the added rows`, no argument → as
  today; `standingForDay` (`:710-748`) takes an optional `{ notInPool: 'leave' }`; `planRefusal`
  (`:1061-1153`): `VEHICLE_CODE` gains `OPERATIONS_CREW_VEHICLE_NOT_CASH: 'notCash'` and
  `OPERATIONS_CREW_VEHICLE_OTHER_BRANCH: 'otherBranch'`, the field test maps
  `OPERATIONS_CREW_MEMBER_NOT_OFFERED` → `'crew'`, `PERSON_CODE.crew` gains `OTHER_BRANCH:
  'otherBranch'` and `ATM_CREW: 'atmCrew'`; `VehicleRefusal` / `PersonRefusal` widen to match.
- Unchanged: `crew-vehicles.ts`, `dispatch-crew.ts`, `crew-swap*.ts`, `crew-undo.ts`, `crew-drag.ts`,
  `crew-plan-filter.ts`, `standing-load.ts`, `type-colours.ts`.

**`pages/CrewBoardPage.tsx`** (anchors on today's file):

| Where | Change |
|---|---|
| module level | `const REMEMBERED_FILTERS = ['branch'] as const;` (§10.1 step 3). |
| `:381-383` | After `useSearchParams`: `useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);`; read the context (`const context = useOperationsCrewContext();`); `const branch = pickBoardBranch(sp.get('branch'), context.data);`; write a differing branch back with `replace`; `const branchCanPlan = …` (§10.1 step 6). `const mayPlan = can('operationsCrew.plan');` (`:383`) stays verbatim. |
| `:387` | `useOperationsCrewBranchBoard(date, branch, branch !== null)` |
| `:388` | `const day = date ?? (board.data?.date ?? '').slice(0, 10);` — kept verbatim (pinned by `crew-slot-picker.spec.tsx:618`). |
| `:397` | `const canPlan = mayPlan && branchCanPlan && !isRecord;` (§10.1 step 6; `crew-round32.spec.tsx:324`, App. C.2). |
| `:403` | `const directory = useOperationsCrewBranchDirectory(day === '' ? null : day, branch);` (one line under the 100-column print width, so `crew-slot-picker.spec.tsx:619-622` can pin it, App. C.2). |
| `:432-451` | `seen` gains `branch` (`useState<{ rows: readonly PlanRow[]; day: string \| null; branch: string \| null } \| null>`); `const answeredBranch = board.data?.branchId ?? null;` beside `answeredDay`; `setSeen({ rows: serverRows, day: answeredDay, branch: answeredBranch });`; then `const sameBoard = seen?.day === answeredDay && seen?.branch === answeredBranch;` and the rebase line becomes `if (seen !== null && seen.day !== null && sameBoard && !plan.isPending) {` (DC-16). Each line fits the print width; `crew-drag.spec.ts:407-411` pins the last two (App. C.2). |
| `:498-503` | `byId` over `members` + `directory.data?.seated`; `poolMemberOf` over `members` only, for `standingForDay`; `listPool` (`:2211`) keeps `members`. |
| `:559-562` | `rowName` passes `{ saved: board.data.looseNumbers, total: board.data.looseTotal }` to `looseRowNumber`. |
| `:1011-1021`, `:1052` | Filter `standingSources` by `board.data.standingVehicleIds` inside its `useMemo` (its row mapping, pinned at `crew-plan.spec.ts:931`, unchanged); in `toggleStanding` the call becomes `standingForDay(standingSources, poolMemberOf, { notInPool: 'leave' })` (pinned at `crew-plan.spec.ts:921` and `crew-slot-picker.spec.tsx:604`, App. C.2), plus the new toast. |
| `:1236` | `plan.mutateAsync({ ...toPlan(day, changes), branchId: branch })` |
| `:1280-1300` | Refusal words `refused.vehicle.notCash`, `refused.vehicle.otherBranch`, `refused.otherBranch`, `refused.atmCrew`, each with name or code. |
| `:1324-1330` | `setBranch`, the `guard.confirmLeave` shape of `setDay`. |
| `:2103-2105` | Insert «الفرع» as the bar's first control. The `<DayBox …/>` line stays verbatim (pinned by `crew-round32.spec.tsx:365`). |
| `:1615`, `:1655-1664` | The «ليست نقل أموال» tag for `notCash` vans and «بلا فرع» for `unattributedRowIds`: on a van row **first** in `data-van-second-line`, before `{releasable ? (`; on a van-less row under its `VanPicker` (§7.10). `crew-vehicles.spec.ts:156-158` stays unedited. |
| `:2197` | After `CrewRosterNotice`: `<CrewCashNotice …/>` (new `components/CrewCashNotice.tsx`, the three notices of §7.10). |
| no branch | When `branch === null`: the toolbar, the bar with the selector, and a one-line prompt; no grid. |

Excel (`:1224-1229`) keeps its stem; its rows are the branch's, since they are the board's `shown`
(G-6). Words: App. A.1; messages for the four new codes in `apps/web/src/shared/lib/errors.ts` (the en
block near `:140`, the ar block near `:297`).

#### 10.2.1 As built (S3) — what the text above left open, and the one departure

S3 is built as §10.1–§10.2 say, every line the table names kept as written. Where the text named a
shape but not every part of it, the code does the following:

- **The count «المعروض N من M» — the one departure (K-6).** The head spec's width case (§12.5) found
  that the bar no longer holds it at 1280. The bar's boxes have fixed widths (their classes): at
  1280–1365 «الفرع» 144px, the day 192, the van 144, the person 192, the direction 160, the type 160,
  with 8px between — 1032px of the 1134 the shell leaves the bar's line at 1280 (the rail's 56px, the
  page's 64px of sides, the bar's own 26px). The count beside them, measured in headless Chrome set in
  Cairo 11.5px bold (a stand-in: the page uses the reader's system font, which sets it somewhat wider
  or narrower), is 214px in Arabic, 192 in English and 223 with a three-figure count. Before S3 the
  five boxes (880px) left it 246px at 1280; with «الفرع» they leave it 94, and since the bar does not
  wrap from 1280 (`CREW_PLAN_BAR_LINE`), the board would scroll sideways. At 1440 it would miss by
  1px (1295 of 1294). So the page asks `useMinWidth(1536)` as well
  — `const countAt = filteredCountAt({ oneLineHead: useMinWidth(1280) && barRoom });` — and from 1280
  to 1535 the count stands where it already stands below 1280: at the end of the totals' line, which
  never wraps (the totals give way and scroll inside their box). From 1536 it is at the bar's end as
  before. Round 34's rule holds at every width — no choice adds a line — and
  `components/CrewPlanFrame.tsx` (`filteredCountAt`) and «الطاقم الثابت» are not changed. The head
  spec's Round 34 verifier case pins the new line (App. C.2).
- **The address.** The branch shown is written back with `replace` once the page has mounted: on a
  bare arrival `useRememberedFilters` restores the remembered view in the same pass, and a branch
  written then (the context's default) would replace the one it brings back. The write waits one
  render (`arrived`), then rewrites a missing, stale or foreign `?branch=`.
- **No branch shown** (`branch === null`): the toolbar and the bar are drawn and, in the grid's place,
  one line — a spinner while the context loads, the server's words and «إعادة المحاولة» if it fails,
  `branchNone` when it offers nothing — nothing else since §19: an offered branch is always shown
  (OB-3), and `branchChoose` is gone. With no branch `branchCanPlan` is
  false, so the toolbar shows the view-only mark (`ViewOnlyMark`, its line unchanged) and no act; the
  line under the bar says why. The standing crew, the areas and the types are read as today: they
  name no branch.
- **The selector.** `shared/ui/form` `Select`, `density="tight"`, `data-crew-branch`, the branches in
  the context's order (the server's, by code), each by its name in the page's language; the
  placeholder option «اختر الفرع» only while no branch is shown; held (`disabled`) when fewer than two
  are offered. Its text starts after the icon (`!ps-7`, as Fleet's period select) and it wears the
  bar's box colours.
- **The notices** (`components/CrewCashNotice.tsx`): each a line in `CrewRosterNotice`'s look, marked
  `data-crew-cash-notice="none" | "saved" | "unattributed"`; `saved` counts the listed rows with
  `notCash`, `unattributed` the board's `unattributedRowIds`; the link «فتح السيارات» for a holder of
  `fleetVehicle.view`, «يعدّله قسم الحركة.» for anyone else.
- **The tags** (`branchTags(row)`): «ليست نقل أموال» (`data-van-not-cash`, amber) on a row whose van is
  in the board's `notCash` rows — the flag is the van's, so it follows the van on the draft — and
  «بلا فرع» (`data-row-unattributed`, dashed slate) on a row whose saved id is in
  `unattributedRowIds`, in the look of «إضافية»; on a van row first on `data-van-second-line`, on a
  van-less row under its `VanPicker`, before `{swapPill(row)}`.
- **`looseRowNumber` with numbers.** A row "added on screen" is any row without a van that the
  board's `looseNumbers` does not number — a new row, or a saved van row whose van was taken off on
  screen (`releaseVan`): it reads `looseTotal` plus its place among those rows, in the board's order.
- **`standingForDay`** answers `notInPool` always (`[]` without the option); a person in two standing
  seats counts once. The toast is `toast.error`, as the other kinds left off.
- **The hooks.** `useOperationsCrewBranchBoard` is enabled only with a branch as well as `enabled`;
  `useOperationsCrewBranchDirectory`'s key is `{ date, branchId }`, the date the board's day
  (`'YYYY-MM-DD'`). `byId` reads `members` and `seated` (one map); `poolMemberOf` reads `members`.
- **Tests beyond §12.5's list:** `operations-i18n.spec.ts` also asks the four new codes' words of
  `errorMessage` in both languages; the head spec also renders a branch the context does not offer
  (it opens on the default) and a caller the board reaches nowhere.

### 10.3 D12 — option (b): an ATM page assembled from the CIT pieces

**Picked: (b).** `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx` writes its own orchestration over
its own pure row model (`atm/lib/atm-crew-plan.ts`) and draws with the CIT board's pieces. Why not (a),
one engine with a board adapter:

1. **The rules that differ are the ones the CIT engine is built on.** CIT's row model assumes one row
   per van (`lib/crew-plan.ts:99-104, 181`), one row per person per day — a drop moves a person off every
   other row (`placeMember`, `:255-267`; `seatOf`, `:208-218`) — two people per slot
   (`CREW_SLOT_CAPACITY`, `:146-151`) and CIT's role rule (`fitsCrewSlot`, `operations.ts:2132-2133`, the
   opposite asymmetry to B2). An adapter would have to parameterise exactly those functions, under
   58 + 33 + 48 test cases (`crew-plan.spec.ts`, `crew-drag.spec.ts`, `crew-swap.spec.ts`).
2. **The CIT-only acts the ATM page does not carry** include the standing crew load
   (`CrewBoardPage.tsx:1022-1098`), «ألوان الأنواع» (`:2362-2372`), the add-to-areas offer (`:909-926`),
   the Operations crew-list notice (`CrewRosterNotice`, `:2197`) and the «محصنات» counts; each would be a flag an engine
   carries for one board.
3. **The precedent is a second page on the same pieces.** «الطاقم الثابت» is "the board minus the day":
   its own orchestration (1,488 lines) over every board piece, told by a scope provider which screen it
   is on (`apps/web/src/modules/operations/pages/StandingCrewPage.tsx:8-13`;
   `components/crew-plan-scope.tsx:1-45`). The ATM page is a third.
4. **CIT stays as it is.** No line of `CrewBoardPage.tsx` or `lib/crew-plan.ts` changes for ATM (the
   CIT slice S3 changes them for D1–D4 only); six pieces gain an opt-in prop whose default is today
   (§10.4).

The cost: the page-level flow (toolbar, save, undo wiring, record) exists twice, as it already does for
the standing crew (whose page ported the board's head, `StandingCrewPage.tsx:49-58`). A source spec
keeps the ATM page on the shared pieces (§12.7).

*Since §22 (S14.4, SC-26): the ATM page's body — the table (the van's card with its two halves, the
colour picker on every row), the pools, the bar's shared controls, the gestures, the draft with its
undo and rebase, the leave guard, the pre-save check, the refusal, the "no branch" prompt and the
notices, and the van-less rows and the van picker behind its `vanless` prop — is
`apps/web/src/modules/atm/components/crew/AtmCrewPlanBody.tsx` (props at `:491-589`). The board page
keeps the day (its read, save, record, day box and marks) and renders the body; the standing page
(`AtmStandingCrewPage.tsx`) renders the same body with `vanless={null}`. D12's cost line on ATM: the
page-level flow is written once for the two ATM crew pages (§22.8.1); the shared pieces the body
imports are this section's list.*

**The documented exception (stated once).** `modules/atm` imports from `modules/operations` on the web:
`components/CrewPlanFrame`, `CrewPlanChip`, `CrewPlanPools`, `CrewPlanSlot`, `CrewSlotPicker`,
`CrewVehiclePicker`, `CrewPlanControls` (`DirectionPicker`, `TimePicker`, `ShiftTypePicker`,
`RowColourPicker`, `VanPicker`), `CrewSwapDialog`, `BoardCrewCards` (`CrewVehicleHoverCode`),
`shift-type-look`, `crew-plan-icons`, `crew-plan-scope`; `lib/crew-drag` (the generic half),
`lib/crew-undo` (the generic history), `lib/crew-plan-filter`, `lib/crew-record`, `lib/type-colours`,
`lib/crew-vehicles` (`VehicleChoice`, `searchVehicleChoices`, `vanName`, `byVehicleCode`), `lib/crew-plan`
(types and rule-neutral reads: `PlanRow`, `CrewSlot`, `CREW_SLOTS`, `shiftTypeStrip`, `shiftTypeChoices`,
`planRowCard`, `awayOf`, `looseRowNumber`), `lib/crew-branch` (§10.1), `lib/report-export`
(`saveReportWorkbook`), `lib/use-cairo-today`. The docs say modules never import each other
(`docs/01-business/module-hierarchy.md:24-34`; `docs/02-architecture/module-structure.md:126`); the web
has no rule enforcing it and already imports across modules (operations → atm in five pages;
operations → fleet: `CrewSlotPicker.tsx` imports `fleet/components/roster/RosterBottomSheet`, pinned by
`crew-slot-picker.spec.tsx:472-473`). No operations component or library imports ATM: the five
operations pages import only `atm/lib/useMinWidth` and `atm/lib/useUnsavedGuard`, neither of which
imports Operations, so this adds no file-level cycle. Promoting the pieces to `shared/` is refused by
the same docs (business logic may not enter Layer 3, `module-structure.md:122`). The ATM lazy chunk
carries these pieces.

### 10.4 The opt-in props on shared pieces — every default is today's behaviour

| # | Piece | Prop / change | Default | ATM passes |
|---|---|---|---|---|
| P1 | `components/CrewPlanPools.tsx` `CrewPlanPool` (`:89-125`) | `flagFilters?: boolean` — when false the icon row (`:188-205`) is not rendered and `narrowed` (`:128`) reads the search only; the empty line (`:228`) asks its key through `scopedKey(scope, …)` | `true` | `false` (A5) |
| P2 | `components/CrewPlanSlot.tsx` | `capacity?: number` replacing `CREW_SLOT_CAPACITY` at `:99`; the slot word asked through `scopedKey` (`:97`) | `CREW_SLOT_CAPACITY` | `1` (B1) |
| P3 | `components/CrewSlotPicker.tsx` `SlotPickerProps` (`:128-148`) / `useSlotPickerParts` | `offer?: { list: (search: string) => { options: PickOption[]; free: number }; roles: readonly CrewRole[] }` replacing the `slotPickList(...)` call (`:189`) and `slotRoles(...)` (`:241`); the empty line (`:404`) asks its key through `scopedKey(scope, …)` | CIT's two | `atmSlotPickList`, `atmSlotRoles` (§10.10) |
| P4 | `components/crew-plan-scope.tsx` | `CrewPlanScope = 'board' \| 'standing' \| 'atm'`; `ATM_WORDS` (App. A.3) in `scopedKey`; `showsDayFacts('atm') = true` (the day's facts — attendance, the van's drivers — today `scope === 'board'` only, `crew-plan-scope.tsx:23-24`); `showsRequirementFlags(scope) = scope !== 'atm'`; `crewReadKey(scope)` = `'atmCrew.view'` on atm, else `'operationsCrew.view'`; `ATM_WORD_KEYS`, read by `apps/web/src/modules/atm/atm-i18n.spec.ts` | `'board'` | `CrewPlanScopeProvider value="atm"` |
| P5 | `components/CrewPlanMemberCard.tsx` | `can(crewReadKey(scope))` at `:210`; `<CardHeld>` (`:135`) only when `showsRequirementFlags(scope)` | as today | — (via P4) |
| P6 | `lib/crew-swap.ts` + `components/CrewSwapDialog.tsx` | `SwapModel { capacity; fits(role, slot); fields: readonly SwapField[] }`, threaded through `swapRows` / `replaySwap`; `CIT_SWAP_MODEL = { CREW_SLOT_CAPACITY, fitsCrewSlot, SWAP_FIELDS }` replaces, in `crew-swap.ts`, the slot rule and capacity at `:265, 303` and `SWAP_FIELDS` at `:100, 337, 579, 620`; `SwapField` widened to the keys of the row type it is given (`R extends PlanRow`); the dialog takes `model?` and draws `model.fields` (`CrewSwapDialog.tsx:575`); its four slot labels (`:246, 409, 559, 566`) ask `operations.crewPlan.columns.<slot>` through `scopedKey(scope, …)` | `CIT_SWAP_MODEL` | `ATM_SWAP_MODEL` (§10.7) |
| P7 | `components/CrewPlanControls.tsx` `RowColourPicker` / `RowColourSwatches` (2026-12-08) | `byHand?: boolean` — the row takes only the colour picked on it: no «لون النوع», «بدون لون» is null (a row saved as `'none'` counts as none, `isColourChange`), null draws no colour over the type's, a swatch names its colour alone | `false` (CIT's three states) | `true` (DA-10 revised) |

*Since §21 (RT-16): P8, a pool's `tail` (`CrewPlanPools.tsx`), P9, one more role in its own tone
(`CrewPlanExtraRoleProvider`, `crew-plan-tone.tsx`), and P3's `extraLast` — each defaulting to
today's, so CIT draws as before.*

**The `scopedKey` call sites.** Three pieces call a key ATM must say differently straight through
`t()`, so `ATM_WORDS` would never reach them: the pool's empty line (`CrewPlanPools.tsx:228`), the
slot list's empty line (`CrewSlotPicker.tsx:404`), both ``t(`operations.crewPlan.pools.empty.${…}`)``,
and the swap dialog's slot labels (`CrewSwapDialog.tsx:246, 409, 559, 566`,
``t(`operations.crewPlan.columns.${…}`)``). S5 moves exactly these onto `t(scopedKey(scope, …))`, as
`CrewPlanPools.tsx:221` already does for `pools.dropBack`. For `board` and `standing` the key is the
same (`STANDING_WORDS` names none of them, `crew-plan-scope.tsx:30-38`), so CIT reads as today; on
ATM the CIT words «قائد الطاقم» and «لا يوجد أحد مُعلَّم «قائد»» (`i18n.ts:31252, 31357`) become
ATM's (App. A.3).

The existing source pins on these files read text the props do not touch
(`crew-slot-picker.spec.tsx:472-476`, `crew-plan-hover.spec.tsx:388`, `crew-drag.spec.ts:358`,
`standing-crew-page.spec.tsx:670-672`); the `slotPickList`/`slotRoles` cases test `lib/crew-picker`,
which P3 does not change. `lib/crew-plan.ts`, `lib/crew-drag.ts`, `lib/crew-undo.ts`,
`CrewBoardPage.tsx` and `StandingCrewPage.tsx` are not edited for ATM.

#### 10.4.1 As built (S5) — what the table left open, and how the code fills it

S5 is built as the table says: every prop is optional and its default is today's behaviour, and no
CIT page passes one (`CrewBoardPage.tsx` and `StandingCrewPage.tsx` are not edited). Where the text
named a shape but not every part of it, the code does the following:

- **P1–P3** as written. `flagFilters` also drops the icons' group (`role="group"` with
  `operations.crewPlan.pools.filters`), not only the buttons. `offer` is read by
  `useSlotPickerParts`, so the computer's panel and the phone's sheet draw the same list; `list` is
  asked with the search as typed.
- **P4.** `showsDayFacts(scope) = scope !== 'standing'`, `showsRequirementFlags(scope) = scope !==
  'atm'`, `crewReadKey(scope)` as written; `ATM_WORDS` holds exactly the four keys of App. A.3 and
  `ATM_WORD_KEYS` is its values. The four target keys sit in one block at the end of each catalog's
  ATM keys in `i18n.ts`; S6 adds the rest of `atm.crew.*`. *Since §27 there are five: the words inside
  the two lists' search box, `operations.crewPlan.pools.search`, are asked through `scopedKey` too.*
- **P5** as written: `usePlanMemberCard` asks `can(crewReadKey(scope))`, and `<CardHeld>` (with
  «لا يحمل شيئًا مسجلًا» inside it) is drawn only when `showsRequirementFlags(scope)`.
- **P6, the types.** `SwapField<R extends PlanRow = PlanRow>` is every key of `R` whose value is a
  text or `null` (for CIT the type also admits the row's `vehicleId`, `vehicleCode` and `crewId`;
  no model names them). `SwapModel<R> { capacity; fits(role: CrewRole, slot: CrewSlot); fields:
  readonly SwapField<R>[] }` — `fits` takes CIT's role names, which ATM's people carry through
  `atmCrewMember` (a leader is `captain`). `CIT_SWAP_MODEL = { capacity: CREW_SLOT_CAPACITY, fits:
  fitsCrewSlot, fields: SWAP_FIELDS }`. A new `swapMisfit(model, role, slot)` answers what
  `wrongSlotOf` answers on CIT (pinned for every role and slot); it replaces `wrongSlotOf` in
  `planSwap`'s refusal and in the dialog's ring, so on ATM a specialist in the leader's slot is not
  ringed (B2).
- **P6, the thread.** `model?` is the last parameter of `swapItems`, `quickPick`, `planSwap` (after
  `home`), `applySwap`, `replaySwap`, `swapChanged`, `applySwapStepsToDraft`, `swapArrivals`,
  `swapReplacedValues` and `livePicks`; each is generic over `R`, so the ATM page keeps its row
  type. `swapSlotChanges` reads no field and takes none; `applySwapToDraft` (Round 32, which no page
  calls) is unchanged. `swapChanged` compares `sameRow` **and** the model's fields: `sameRow` does
  not know `sectorId`, and without that a press that moved only the sector read as «no change» and
  «تطبيق» stayed off. The ATM page has its own draft (§10.12), not CIT's `CrewDraft`, so its
  `swapRows` replays with `replaySwap(a, b, steps, rules, ATM_SWAP_MODEL)` and tests
  `swapChanged(…, ATM_SWAP_MODEL)`.
- **One file the slice list did not name: `lib/crew-swap-window.ts`.** The window's reducer calls
  `quickPick`, `livePicks`, `swapItems` and `planSwap`, so without the model a «الكل» never ticked
  the sector and a press dropped its tick. The `quick` and `press` actions carry `model?` (as
  `press` already carries `rules`); `swapArrowWhy` and `swapWindowCounts` take `model?` last;
  `SwapWindowAction<R>`, `SwapWindow<R>` and `createSwapWindow<R>` are generic, each defaulting to
  today. `lib/crew-swap-window.spec.ts` is unedited and green (App. C.4).
- **One prop the table did not name: `fieldWords`.** The dialog words CIT's five fields itself (the
  label from `operations.crewPlan.columns.*`, a type by its name from `shiftTypes`, a colour by its
  name). A field it does not know — ATM's `sectorId` — would have read as a raw key with the
  sector's id. `fieldWords?: Partial<Record<SwapField<R>, { label: string; text(value: string):
  string }>>` lets the page name it; S6 passes `{ sectorId: { label: t('atm.crew.columns.sector'),
  text: the sector's name (an archived one with «(موقوف)», §10.8) } }`. Left out (CIT), nothing
  changes.
- **The dialog's four label sites.** `CrewSwapDialog.tsx:246` is the field label (`fieldLabel`), not
  a slot's: it is asked through `scopedKey` as well, and since no screen's words name its keys it
  reads the same everywhere. The three slot sites (`:409, 559, 566`) read «القائد» on ATM.
- **Tests beyond §12.8's list:** the props spec also draws the dialog with a model and
  `fieldWords` (the sector by its name, never its id; no «ملاحظات»; the model's order), and the
  model spec drives the window's `quick` / `press` actions and counts with the model.

### 10.5 ATM routes, navigation, overview

`apps/web/src/modules/atm/routes.tsx` header lines (`:1-43`, the `//   /atm/<path>   <key>` format the
navigation specs regex-check):

```
// The crew board (docs/12-planning/atm-crew-board.md):
//   /atm/crew-board            atmCrew.view            (one branch's day: vans, crews, morning/evening)
//   /atm/crew-roles            atmCrew.view            (leaders and specialists — edits need atmCrew.plan)
```

Two `<Route>`s inside `<AtmDisplayScope>` (`:84`), each `<RequirePermission permission="atmCrew.view">`
around `AtmCrewBoardPage` / `AtmCrewRolesPage`, after `control`. `ATM_SHORTCUTS`
(`atm/pages/AtmOverviewPage.tsx:40-181`) gains, after `/atm/control`,
`{ to: '/atm/crew-board', titleKey: 'atm.nav.crewBoard', descKey: 'atm.cards.crewBoard', icon: UsersIcon, permission: 'atmCrew.view' }`
and `{ to: '/atm/crew-roles', titleKey: 'atm.nav.crewRoles', descKey: 'atm.cards.crewRoles', icon: BadgeIcon, permission: 'atmCrew.view' }`.
Navigation rows: §11.1. Census (`shared/lib/remembered-filters-coverage.spec.ts`): `AtmCrewBoardPage` and
`AtmCrewRolesPage` in COVERED. A COVERED tuple's second element is the params the page **excludes**
(`:45`); what it remembers is the page's own `REMEMBERED_FILTERS` (§10.1 step 3), and the census
asks `read ⊆ remembered ∪ excluded ∪ {page}` (`:575-582`). So:
`['modules/atm/pages/AtmCrewBoardPage.tsx', ['date']]` — the page remembers `['branch']`; `date` is
excluded because it "resolves server-side to tomorrow — the day the board IS", CrewBoardPage's reason
(`:281-284`) — and `['modules/atm/pages/AtmCrewRolesPage.tsx', []]`, the page remembering
`['branch', 'q']` (R-1; re-run R1).

*Since §22 (S14.6): a third route and card. The header line `//   /atm/standing-crew         atmCrew.view
(each van's usual crew — edits need atmCrew.plan)` (`routes.tsx:43`) and `<Route path="standing-crew">`
behind `<RequirePermission permission="atmCrew.view">` around `AtmStandingCrewPage`, after
`crew-board` (`:259-268`); `ATM_SHORTCUTS` gains, right after the board's card, `{ to:
'/atm/standing-crew', titleKey: 'atm.nav.standingCrew', descKey: 'atm.cards.standingCrew', icon:
LinkIcon, permission: 'atmCrew.view' }` (`AtmOverviewPage.tsx:185-191`); the census gains
`['modules/atm/pages/AtmStandingCrewPage.tsx', []]` (`remembered-filters-coverage.spec.ts:109`), the
page remembering `['branch']` and reading no other parameter (§22.10.2).*

### 10.6 ATM API client — `apps/web/src/modules/atm/api/crew-api.ts`, `crew-queries.ts` (new)

Keys by the platform factory (`['atm', feature, kind, params]`, `api/settlements-queries.ts:1-5`):
`atmCrewKeys.context`, `atmCrewKeys.board = featureKey('atm','crewBoard')`,
`atmCrewBoardKey(date, branchId)`, `atmCrewKeys.roles`, `atmCrewRolesKey(branchId)`. Hooks, S6:
`useAtmCrewContext()` (5 minutes stale); `useAtmCrewBoard(date | null, branchId | null)` (enabled when
`branchId !== null`); `useSaveAtmCrewPlan()` (on success `setQueryData` with the answered board;
`onError` declared so the page alone words refusals; `ATM_CREW_PLAN_STALE` refetches the board).
Hooks, S7 (with the roles screen that uses them): `useAtmCrewRoles(branchId)`; `useSetAtmCrewRole()`
(optimistic, rolled back on error). The existing card's save, `useSaveAtmLeaderDepartments`
(`api/settings-queries.ts:178-188`), also marks `['atm','crewBoard']` and `['atm','crewRoles']` stale,
after its `['atm','leaders']` (S7): its ticks are now the board's people (R-5). The card's spec pins
the invalidated keys exactly (`settings-leaders.spec.tsx:219-221`), so S7 edits it (App. C.5).

*Since §22 (S14.6): `crew-api.ts` gains `getAtmStandingCrew(branchId)` and
`saveAtmStandingCrew(body)` (`:64-71`); `crew-queries.ts` gains `atmCrewKeys.standing =
featureKey('atm','standingCrew')` (`:46`), `atmStandingCrewKey(branchId)` (`:57`),
`useAtmStandingCrew(branchId)` (enabled with a branch, `:170`) and `useSaveAtmStandingCrew()` (`:183`:
the answered page written into the read without its `changedCount`, every board of the branch made
stale, the page re-read on `ATM_STANDING_CREW_STALE`). The role press (`useSetAtmCrewRole`, `:154`),
the leader-list card's save and the titles card's save (`settings-queries.ts:200, 219`) also make
`['atm','standingCrew']` stale: the standing page reads the same people and roles (§22.9.4).*

### 10.7 The row model — `apps/web/src/modules/atm/lib/atm-crew-plan.ts` (new, pure, spec'd)

```ts
export interface AtmPlanRow extends PlanRow {   // PlanRow: crew-plan.ts:98-143
  shift: AtmCrewShift;
  sectorId: string | null;
  isAtmVan: boolean;                            // DA-14 mark
}
// PlanRow fields, ATM meanings: slots.captain = «القائد» (≤ 1), slots.specialist1/2 (≤ 1 each);
// notes always null; shipments always 0; onRoster = Fleet duty row that day; crewId = saved row id.
```

| Function | Does |
|---|---|
| `toAtmRows(board)` | each van → its main row `van:<id>`: the saved `main`, or a blank «صباحي» row when the van has no saved row (§24.1); then, when saved, `van:<id>:evening`; then `loose:<id>` rows. `leaderEmployeeId → slots.captain[0]` etc. |
| `orderAtmRows(rows)` | the drawn order: each main row followed by its van's evening row (DA-3) — and, revision 5, each van-less «صباحي» row followed by the «مسائي» row of its `pairToken` |
| `atmPartnerOf(rows, row)` / `isTiedEvening(rows, row)` / `atmCardHalves(rows, drawn)` / `newAtmPairToken()` | (revision 5) a row's other half — the same van, or the same `pairToken` on two van-less rows, one «مسائي» and one not; whether a row is the evening half; the rows drawn as a card's top and bottom half (a main row directly above its partner in `drawn`); a token from the browser's `crypto.getRandomValues` |
| `atmSeatsOf(rows, id)` | every seat of a person: `{ key, slot, shift }[]` (up to two: morning + evening) |
| `placeAtm(rows, key, slot, id, from)` | DA-4: refuses a full slot (same array back, DA-5); takes the person off `from` when it is a seat; off any seat on another row whose shift clashes with the target's; off another slot of the target row |
| `freeAtm(rows, id, key?)` | the chip's ✕ (that seat only); a seat dropped on a pool (that seat only) |
| `addableShift(rows, row, workshop)` / `addOtherShift(rows, key, n, token)` (*until §24.1* `canAddEvening` / `addEvening`) | DA-9: the shift «+» adds, or null; a blank row of the van's other shift — on a van's lone «مسائي» row its «صباحي» row, right above it (§24.1). As first built: a blank evening row of the same van (`new:<n>`, `vehicleId`, `onRoster`, `drivers` copied, `shift: 'evening'`); never on a van with `isAtmVan` false, nor on an off-roster van in `workshop` (the board's `workshopVehicleIds`). Revision 5: also on a van-less «صباحي» row with no partner; `addEvening(rows, mainKey, n, token)` gives that row `token` and adds its blank «مسائي» row with the same token — and on a row that took its van here in place, holds `token` on the two (never sent) for «إزالة السيارة» |
| `setShift(rows, key, shift)` → `rows \| { refused: 'eveningExists' \| 'personClash'; employeeId? }` | DA-7 |
| `discardAtmRow(rows, key)` / `isRemovableAtmRow(rows, row)` | DA-8, as §24.1 has it: a roster van's only row emptied, one of its two deleted; a pair's morning row goes with its evening row, a pair's evening row alone unties its morning row (revision 5) |
| `atmVanChoices(rows, original, free, forKey, workshop)` → `VehicleChoice[]` | §10.11 |
| `giveAtmVan(rows, key, choice)` | a van-less row takes the van: merges into the van's blank row (any shift, §24.1), or becomes the van's row where it stands (a van with no blank row; a main shift directly above the van's evening row) — CIT's `attachVan` / `takeVehicle` (`crew-plan.ts:362-430`) with the shift's van slot. Revision 5: on a row of a pair the van goes to both rows (the morning row as above, the evening row in place); a row that takes it in place keeps its token on screen, never sent; refused (rows unchanged) when the van already has an evening row. `atmReleaseVan(rows, original, key)` releases both rows of a van given here to both while they hold one token, and ties them again by it; two rows that each took the van on their own hold none, so the other keeps the van |
| `atmSameRow(a, b)` | CIT `sameRow` (`:882-890`) + `shift` + `sectorId` |
| `atmChangeCount(rows, original)` | «حفظ (n)»: rows differing + saved rows gone |
| `rebaseAtmDraft(draft, base, next)` | CIT `rebaseDraft` (`:941-964`) with `atmSameRow`; untouched → `next`. Since §24.1 a van's row is followed by its saved id when its slot changed, and no row another desk made is written over from the van's other slot, or left out |
| `toAtmPlan(day, branchId, version, filedAs, rows)` → `{ body: SaveAtmCrewPlan; keys: string[] }` | `filedAs` sent back exactly as the board answered it (§8.7 step 1); every row that is content, in drawn order (`keys[i]` = the row of `rows[i]`, for refusals): a person, any field, an evening row, `shift !== 'morning'`, or an off-roster van with no evening row (the van is its content). Not sent: a blank «صباحي» main row of a roster van, or of a van whose evening row holds it; a blank van-less row; a NEW van-less row with no person and no field whatever its shift — the server creates none (`isNothing`, §8.7, §8.10; code review 2026-12-02). A saved van-less row keeps its shift as content: the server updates it. Revision 5: a row of a pair is content, and carries its `pairToken`; every other row sends `pairToken: null` |
| `atmPlanRefusal(error, keys, people, vans)` | a server detail `body.rows.i.<field>` → `{ key, box, message }` (App. A.3) |
| `atmCrewMember(person)` → `OperationsCrewMemberDto` | the one adapter: requirements `{ isCaptain: role === 'leader', isSpecialist: role === 'specialist', every other flag false }`, `hasWeapon/hasLicense/hasTemporaryLicense: false`, `assignedVehicleId: null`, `availability` — so every chip, pool and card reads green leader / red specialist (`CrewPlanChip.tsx:3-5`). Since §21 (§21.5): a reserve is `isCaptain`, drawn in his own tone through P9 |
| `atmRowShortfall(row)` | DA-16 |
| `atmLooseNumber(rows, key)` | DA-24 |
| `ATM_SWAP_MODEL` | `{ capacity: 1, fits: atmFitsForSwap, fields: ['sectorId','direction','plannedTime','shiftTypeId','rowColour'] }` |

*Since §22 (S14.4–S14.6): `atmSentRows(rows)` (new, `atm-crew-plan.ts:1029`) is `toAtmPlan`'s row
mapping, and `toAtmPlan` keeps its signature and answer over it (`:1055`); `atmPlanRefusal` takes that
`AtmSentRows` as `sent` (`:1136`) and words `ATM_STANDING_CREW_STALE` too (`:1149-1150`). On a day that
shows the standing crew `toAtmRows` builds each van's rows from `projection`, under the same keys, with
no saved id, the colour as stored and no pair token (`:207`, §22.9.1), and `atmChangeCount` also counts
a removed projected row (`:938-954`). The standing page's rows are `toAtmStandingRows` and its body
`toAtmStandingPlan` (`apps/web/src/modules/atm/lib/atm-standing-plan.ts:70, 117`), with `onRoster:
true` on every row, so the rules above decide there as for a roster van (§22.8.1) — but for a row on a
van the answer no longer lists, which the page's bin reads as off the roster (`discardStandingRow`,
`:154`; the second code review of §22, §22.8.3). Since that review a refused van whose Fleet code
names nothing is named by the page's name for it, its plate (`atm-crew-plan.ts:1183-1194`), on both
pages; since the third code review of §22 (2026-12-13), on the board, a van another branch's row
holds (`ATM_CREW_VEHICLE_TAKEN`, save steps 9 and 10, which send Fleet's code, or the id of a car
Fleet does not know) is named the same way (`:1202-1204`).*

### 10.8 The ATM page — `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx` (new)

Wrapped in `CrewPlanScopeProvider value="atm"`. The board's layout (`CrewBoardPage.tsx:1841-2396`), from
its pieces:

1. **Frame**: `PageContainer fullHeight` → `BOARD_FRAME` with the whole-board drop target (`crew-drag.ts`
   generic half: `beginDrag`, `droppedMember`, `targetAt`, `acceptsDragOver`).
2. **Toolbar**: `CrewPlanHand` + the counts strip (`shiftTypeStrip` over the rows: «الإجمالي», one chip
   per active type, «بدون نوع», «صيانة N» from `workshopVehicleIds`; `HEAD_STRIP`, `HEAD_CHIP`,
   `countChipTone`); acts: `ViewOnlyMark` / `RecordMark` + «العودة إلى اليوم» on a past day, «إضافة صف
   بدون سيارة», «Excel», «تراجع», «حفظ (n)». The CIT-only acts are absent (§1.4). *Since §22 (S14.5):
   on a day that shows the standing crew, the chip «الطاقم الثابت» comes first, and a past such day
   draws no record mark — §10.12's last paragraph. Since S14.4 the page draws the frame, toolbar,
   filter bar, notices and grid through `AtmCrewPlanBody` (§10.3).*
3. **Filter bar**: «الفرع» first (§10.1, DA-22), then `DayBox` «يوم التشغيلة», van code, person,
   «الاتجاه», «النوع», «المعروض N من M» — `crew-plan-filter.ts` over `AtmPlanRow` (no change). No other
   new filter (G-17).
4. **Notices**:
   - no ATM vans in the branch → `atm.crew.noVans`, naming Fleet's «التشغيل» (A4, D8);
   - `peopleSource === 'none'` → `atm.crew.roster.none` with a link to `/atm/settings` («موظفو
     الصراف الآلي — قائمة القائد») for `atmSettings.manage` holders (the `CrewRosterNotice` pattern,
     `CrewRosterNotice.tsx:38-50`);
   - `peopleSource === 'configured'` and no `inCrew` person in the branch → `atm.crew.roster.emptyBranch`,
     with the same link: the branch's ATM department copy is not ticked on that card, and the notice
     says so instead of an empty board (R-5, DA-19, K-10). *Since §26, when everybody of the branch is
     «ليس ضمن التشغيلة» (`notInCrew` above 0), `atm.crew.roster.allLeftOut` instead, with the link to
     «القادة والأخصائيون» (§26.3)*;
   - none in reach → `atm.crew.branchNone` (since §19 a branch offered is always shown, OB-3; the line
     `atm.crew.branchChoose` for "no branch chosen" is gone).
5. **Grid** `CREW_PLAN_GRID`: the two pools (P1 `flagFilters={false}`), then the table (`DataTable`,
   `stickyHead`), rows in `orderAtmRows` order.

**Columns (D11, A1, A2):**

| # | key | header | cell |
|---|---|---|---|
| 1 | `vehicle` | «السيارة» | van code with `CrewVehicleHoverCode` + `planRowCard` (drivers by name); second line: the shift chip (§10.9), «إضافية» for an off-roster van, `atm.crew.vehicles.notAtm` when `!isAtmVan`, ⚠ shortfall (revision 6: on a van's card, beside its code), ⇄; a van-less row: `VanPicker` «بدون سيارة (n)» (DA-24) |
| 2–4 | `leader`, `specialist1`, `specialist2` | «القائد», «أخصائي 1», «أخصائي 2» | `CrewPlanSlot` with `capacity={1}` (P2) |
| 5 | `sector` | «القطاع» | a thin `SectorPicker` (`atm/components/crew/`, built from `CrewPlanControls`' `FloatingPanel`, `CrewPlanControls.tsx:153`) over the active sectors in catalog order, «بدون قطاع»; an archived one kept on its row and named «(موقوف)» |
| 6 | `direction` | «الاتجاه» | `DirectionPicker` over `board.directions`, free text allowed, no add offer (§1.4) |
| 7 | `time` | «التوقيت» | `TimePicker` |
| 8 | `type` | «النوع» | `ShiftTypePicker` over `board.shiftTypes` |
| 9 | `actions` | «اللون» | `RowColourPicker` with `byHand`, on every row (DA-10, 2026-12-08) · the bin · «+» (§10.9) |

No «ملاحظات» anywhere: table, Excel, swap fields, undo words (A2).

### 10.9 Morning, evening, «صباحي ومسائي» (A3, Q-shifts, D10)

- **The main row.** A van with no saved main row opens as a blank «صباحي» main row; a saved main row
  shows its own shift («صباحي» or «صباحي ومسائي»). *Since §24.1 a van whose evening row alone is saved
  draws that row alone.*
- **«+»** sits in the actions line right after the bin (`data-row-add-evening`), shown per DA-9, label
  `atm.crew.row.addEvening` «إضافة صف مسائي — {{van}}» (the van's code, `vanName`); press →
  `addOtherShift` (one undo step «إضافة صف مسائي للسيارة …»). The new row is drawn directly under, blank,
  «مسائي». *Since §24.1, on a van's lone evening row: `data-row-add-morning`, «إضافة صف صباحي — {{van}}»,
  the new row directly above.*
- **Evening row** (revised 2026-12-08): `data-row-shift="evening"`, a ☾ chip (`MoonIcon`, the word
  «مسائي» in its label and tip); the colour picked on it, or none, like any row (DA-10); its bin
  deletes it (the main row stays; alone on a roster van, it is emptied — DA-8, §24.1). A van-less row
  set to «مسائي» is the same; alone, either's shift chip is a button (DA-7).
- **Every row's colour** is the one picked on it, or none: `resolveRowColour(row.rowColour, null)`
  and `rowTint` — the type's colour never paints an ATM row; `data-row-shift="morning" | "evening" | "both"`.
- **The shift chip** on a row is a button («صباحي» `SunIcon` / «صباحي ومسائي» sun+moon / «مسائي»
  `MoonIcon`) opening a three-choice menu — *two on a van's row until §24.1* — where, while the row's
  evening row is there, the two others are disabled, tip «احذف الصف المسائي أولًا لتغيير وردية هذا الصف»;
  the tip names the window (`ATM_CREW_SHIFT_WINDOWS`).
  A refused switch is named in a toast with the person's name (DA-7). One undo step «تغيير وردية الصف …».
  As the row's other lists (`SectorPicker`, the type, colour and time lists): the focus moves into the
  menu when it opens, the arrow keys walk its choices, Escape closes it (`FloatingPanel`), and a pick
  gives the focus back to the chip (code review 2026-12-02).
- The counts strip counts rows (an evening row is a row).

### 10.10 Slots, pools, the slot's list (B1, B2, A5)

- **Drop rule** — `atm/lib/atm-crew-drag.ts` `atmResolveDrop(rows, target, id, role, away, from)` → CIT's
  `DropDecision` (`crew-drag.ts:191-195`), so `CrewPlanSlot` draws it unchanged: pool → `free` (a seat) /
  `stay`; away → `refuse` (absent / on leave) unless moving within their own row; slot → `stay` when the
  person is there, `refuse 'notSpecialist'` for a leader aimed at a specialist slot, `refuse 'full'`
  when taken, else `place`; row → DA-6. A wrong-slot refusal is said with CIT's title
  (`operations.crewPlan.drop.notSpecialist`) and ATM's own sentence `atm.crew.refusal.person.WRONG_SLOT`
  — never CIT's `notSpecialistWhy`, which names CIT's «قائد وأخصائي معًا» (code review 2026-12-02).
  **Since §26** (TW-8): somebody seated and no longer of the crew is refused (`notCrew`), before the away
  test, on every slot but the one they hold.
- **Marks** — a leader already in a specialist slot (seated before their role changed) keeps the seat
  with CIT's «ليس أخصائيًا» ring (`wrongSlotOf`'s `notSpecialist`); a specialist in the leader's slot is
  not marked (B2); a person `inCrew: false` keeps the seat with `atm.crew.people.notCrew` (DA-14).
- **Pools** — `CrewPlanPool` ×2 with `flagFilters={false}` (A5): «القادة» lists `role === 'leader'`,
  «الأخصائيون» `role === 'specialist'` (CIT's `listPool` order: free, placed, away last), search only
  (`PlanPoolQuery` with `flags: []`), `inCrew` people only. `placedAt` names both seats when a person
  has two (`atm.crew.placedTwice`). «متاح N» = in no row.
- **The slot's list** — `CrewSlotPicker` with P3: `atmSlotRoles('captain') = ['captain','specialist']`
  (leaders, then specialists), specialist slots `['specialist']`; `atmSlotPickList` sections: `free` (no
  seat clashing with the row's shift; a seat in the other shift is named beside the name), `seated` (a
  clashing seat — picking moves the person), `away`.
- **Hover card** — the CIT card through P4/P5: phone shown to `atmCrew.view`, no requirement flags,
  attendance line on.
- **Since §21** (RT-7–RT-12): a reserve takes «القائد» only (B2 extended); he is listed at the very
  end of «القادة» under «الاحتياطي · N» in his own tone, last in «القائد»'s list, and refused in a
  specialist's slot in words that name him a reserve (RT-9); a seat he already holds stays.

### 10.11 The free-car list on ATM — the vans a van-less row may take

`atmVanChoices` builds CIT's `VehicleChoice[]` (`lib/crew-vehicles.ts:46-66`) for a row of shift S: (1)
Fleet roster vans whose slot for S is free in the draft — group `roster`, `vanKey` = the van's blank
main row for morning/both (merge), null for evening (the row becomes the van's evening row); (2) free
vans of the payload not held in the draft for S's van slot — group `other`, unpickable when
`inWorkshop`; uncoded vans last (`uncoded`). `CrewVehiclePicker` draws them with ATM `words` («سيارات
الصراف الآلي» …) and `unidentified={board.unidentifiedVehicles}`. The group words
`operations.crewPlan.vehicles.group.roster` / `.other` read correctly on ATM (no `cashTransfer` or
`standing` group is produced).

### 10.12 Undo, swap, save, realtime, record, Excel

- **Undo** — `UndoHistory<AtmCrewDraft>` with `AtmCrewDraft = { rows: readonly AtmPlanRow[] }` over CIT's
  generic `startHistory / record / undo / sealHistory / rebaseHistory` (`lib/crew-undo.ts:61-152`);
  `sameAtmDraft`; Ctrl/⌘Z by `isBoardUndoKey` (`:222+`); limit 200. Kinds: CIT's words where the act is
  the same (place, free, direction, time, type, colour, addRow, removeRow, clearRow, giveVan, dropVan,
  swap, move) plus `addEvening`, `removeEvening`, `shift`, `sector` (App. A.3).
- **Swap** — `CrewSwapDialog` with `model={ATM_SWAP_MODEL}` (P6), `fieldWords` naming «القطاع»
  (§10.4.1) and `rows` = the rows of the same shift as the first row (DA-12); one undo step. An
  archived sector stays on its row, as an archived type does (`SwapRules.fieldMayGo`, optional, which
  CIT does not pass): the other row would be GIVEN it, which the save refuses (§8.7 step 6), unless
  that row's saved row holds it; named `archivedSector` / `archivedSectorPair` (code review
  2026-12-02).
- **Save** — «حفظ (n)» sends `toAtmPlan(day, branch, board.version, board.filedAs, rows)`; on success
  the answered board replaces the draft and history (CIT: the `seen` block, `CrewBoardPage.tsx:432-451`);
  a refusal is put on its row and box (`atmPlanRefusal`) and named in one toast; `ATM_CREW_PLAN_STALE`
  refetches, the draft is rebased under the new answer, and the toast shows
  `atm.crew.error.ATM_CREW_PLAN_STALE`; pressing «حفظ» again sends the rebased draft with the new
  version and `filedAs`. After a link change the rebased draft shows the rows of a branch the link
  added, so the desk sees them before saving again; an untouched row of a branch it removed goes, and
  a changed one stays at the end for the save to name (`UNKNOWN_ROW`) — CIT's `rebaseDraft` rule
  (`lib/crew-plan.ts:923-938`). `useUnsavedGuard` guards leaving and
  a branch change (§10.1).
- **Realtime rebase** — a new server answer of the same (day, branch) while not saving → `rebaseHistory`
  with `rebaseAtmDraft` (CIT's `seen` pattern, `CrewBoardPage.tsx:432-451`); the next save carries the
  new `version`. Signals: `atm.crewAssignment` (organization rooms) and `atm.crewBoard` (branch rooms,
  X-13).
- **Past day** — `isCrewRecord(day, useCairoToday(), { board, arrivedAt })` (`lib/crew-record.ts:22-38`;
  the DTO carries `today` and `past`): read only, the server's rows drawn, `RecordMark`.
- **Excel** — `saveReportWorkbook('atm-crew-board', [atmCrewSheet(...)], day)` over the filtered rows in
  drawn order (`atm/lib/atm-crew-export.ts`): «م», «السيارة», «الوردية» (DA-15), «القائد», «أخصائي 1»,
  «أخصائي 2», «القطاع», «الاتجاه», «التوقيت», «النوع». A person the list no longer names reads «—»; an
  archived sector or type by its name; uncoded vans as CIT (`sheetVanName`). The file name does not name
  the branch (G-6).

*Since §22 (S14.5), on a day that shows the standing crew (`projection` not null; §22.9): the draft
starts from the projection; the acts' first item is the chip «الطاقم الثابت» with «· لم يُنقل N» and
what was not carried (`StandingMark`, `AtmCrewBoardPage.tsx:103`); on a past such day it stands with
«للعرض فقط» and «العودة إلى اليوم», and the record mark is drawn on a past day only while it shows no
projection — a saved day, or a branch with no standing row (`dayMarks`, `:275-313`); «حفظ» is live on
an untouched projection that holds a row with content, labelled «حفظ» with
`atm.crew.standing.keepHint` as its title (`canSave`, `AtmCrewPlanBody.tsx:681, 2181`); the leave
guard asks only while dirty; the success toast counts the rows the save wrote (`changedCount`,
`AtmCrewPlanBody.tsx:1495`), on every day; and the sheet carries the mark's words one line under its
table (`atmCrewSheet`'s `trailer`, `atm-crew-export.ts:40`, passed at `AtmCrewBoardPage.tsx:353`). A
saved day, and a day of a branch with no standing row, draw as before.*

### 10.13 «القادة والأخصائيون» — `apps/web/src/modules/atm/pages/AtmCrewRolesPage.tsx` (new)

- `PageHeader` «القادة والأخصائيون»; the toolbar starts with «الفرع» (§10.1, DA-22).
- Toolbar: the search («بحث بالاسم أو الكود», folded, remembered as `q`), the counts «القادة N ·
  الأخصائيون N · لم يُحدَّد N» (§18's «المحدَّد هنا: … · حسب الوظيفة N» undone by §20), one line of rule
  `atm.crewRoles.rule` (B2); since §20 (RM-7), while anybody is not set, the line «مَن لم يُحدَّد دوره
  بعد لا يظهر على لوحة تشغيلة الصراف الآلي حتى يُحدَّد قائدًا أو أخصائيًا.» under the toolbar.
- Table (`DataTable`, the board's dark look): «م», «الكود», «الاسم», «الوظيفة», «الدور» — a two-option
  segmented control «قائد» / «أخصائي» (`role="radiogroup"`, each option `aria-checked`); an unrecorded
  person on «أخصائي» with the badge «لم يُحدَّد بعد» (§18's job-title role and «حسب الوظيفة» undone by
  §20). A press saves at once (`useSetAtmCrewRole`,
  optimistic, rolled back with a toast on refusal), a toast «تم: … قائدًا / أخصائيًا».
- `canPlan === false` → the control is disabled and `ViewOnlyMark` states why.
- `peopleSource === 'none'`, or configured with nobody in the branch → the notices of §10.8 item 4.
- **Since §27** (NN-1, NN-3): «اسم الشهرة» after «الاسم», a box a planner types in, and the search finds it.
- **Since §26** (TW-7): a fourth option, «ليس ضمن التشغيلة», and a fifth count.
- **Since §21** (RT-5, RT-13): three options «قائد» / «أخصائي» / «احتياطي», four counts, the line
  that says which source lists the people, and `emptyTitles`; G-29 unchanged.

### 10.14 `/atm/settings` — no new card (R-5)

`LeaderDepartmentsCard.tsx` and `AtmSettingsPage.tsx` are not edited. The card's hint
`atm.settings.leaders.hint` and the system settings description of the key gain the crew board's
name (App. A.4), because its ticks now choose the ATM board's people too (since §20 the hint says
those people are listed on «القادة والأخصائيون» and the board offers only those set there, §20.5; §18's
job-title words are gone); the card's save also marks the crew board stale (§10.6).
*Since §21 (RT-1): one new card, «طاقم الصراف الآلي — الوظائف» (`CrewJobTitlesCard.tsx`), right after
this one, and this card's hint says its people are listed only while no title is ticked (§21.7).*

### 10.15 `AtmDisplayScope` — the layout risk

Every ATM page sits under `AtmDisplayScope` (`routes.tsx:84`), which scales text up to 140 %
(`ATM_TEXT_SIZES`, `packages/contracts/src/modules/atm-settings.ts:805`), can bold everything and
recolours table lines (`apps/web/src/styles.css:142-201`). The board's pieces are sized for 100 %: slots
have fixed widths per breakpoint (`CrewPlanSlot.tsx:121-131`, `w-[8.75rem]` … `min-[1900px]:w-[12.25rem]`),
the actions line is `h-8`, the pool height is a constant (`CREW_PLAN_POOL_HEIGHT`,
`components/CrewPlanFrame.tsx:128`), and `useMinWidth` breakpoints read the viewport, not the text. At
125–140 % names are expected to truncate earlier, slots to grow taller, the 9-column table to need
horizontal scroll at 1280 px, and bold to widen chips. What holds: the row bar is a box-shadow and the
tints are cell backgrounds, so «خطوط الجداول» does not touch them; the frame scrolls (`BOARD_FRAME`).
**Decision:** the board stays under the scope (the owner's setting covers every ATM page) and is checked
by hand at 90 / 100 / 125 / 140 % and bold, light and dark, at 1280 / 1440 / 1920 px before release
(§13.2); the copy-as-table handler copies the board's text as for any ATM table. G-15 if a size breaks
the layout.

### 10.16 As built (S6) — what the text above left open, and how the code fills it

S6 is built as §10.3 and §10.5–§10.12 say: the page assembles the CIT pieces of §10.3 under
`CrewPlanScopeProvider value="atm"`, passes `flagFilters={false}`, `capacity={1}`, the slot list's
`offer` and `model={ATM_SWAP_MODEL}`, and copies the CIT board's branch selector, its `arrived`
write-back and its K-6 count placement (`useMinWidth(1536)`, §10.2.1) as S3 built them — the ATM bar
holds the same six boxes at the same widths. No rule changed. Where the text named a shape but not
every part of it, or where a shared piece had no place for what the text asks, the code does the
following:

- **The ATM module's steady columns.** `apps/web/src/modules/atm/steady-tables.spec.tsx` (unedited)
  asks every `DataTable` of `modules/atm` for `steadyColumns` — the owner's rule of 2026-11-03, «عرض
  الأعمدة فى الجدول بيتغير لما بعمل فلتر !! عايزك تثبته .. فى كل الجداول». The board's table passes
  `steadyColumns` and `filtered={filtering}` (its five filters and the type chips), as the module's
  other tables do. The text did not name it; the module's rule covers the page.
- **A free person's seat in the other shift, in the slot's list.** `atmSlotPickList` puts him under
  «متاح» and hands his other-shift seat in the option's `seat`, but S5's `CrewSlotPicker` words a seat
  only for the «في التشغيلة» part (`one.section === 'seated'`), so the list does not name it beside
  his name (§10.10). The seat is named where the shared pieces do say it: on his pool chip and in his
  person card, both seats («{{morning}} صباحي · {{evening}} مسائي», `atm.crew.placedTwice`).
  `CrewSlotPicker` is S5's and is not edited; naming the seat there is an opt-in for a later change.
- **DA-14's mark on a person.** `CrewPlanChip` / `CrewPlanSlot` carry no «not of the crew» mark (only
  the role's ring, away and refused), so a person `inCrew: false` keeps his seat with an amber dashed
  tag on the row's second line (`data-row-not-crew`, a person icon and how many), whose name and
  tooltip say who and `atm.crew.people.notCrew`. A van no longer ATM carries its own tag there
  (`data-van-not-atm`, ⚠, `atm.crew.vehicles.notAtm`).
- **The row model's helpers beyond §10.7's table** (`lib/atm-crew-plan.ts`): `ATM_SLOT_OF` (CIT's
  `captain` slot is ATM's `leader`), `ATM_SLOT_CAPACITY`, `atmMainKey` / `atmEveningKey`,
  `isMainRow` / `isEveningRow`, `atmIsBlank` (no one, no field, «صباحي»), `isAtmContent` (the content
  rule of `toAtmPlan`), `patchAtmRow` (a colour on any row, 2026-12-08), `vehiclelessAtmRow`,
  `isRemovableAtmRow`, `isShiftRefusal`, `atmReleaseVan` (the CIT board's «إزالة السيارة» for a van a
  save refused: a row that took the van where it stands goes back to «بدون سيارة», with the blank main
  row its evening added; a van's own row is left to «تراجع»), `atmShortWords` (the ⚠'s words),
  `atmWrongSlotOf` (B2's one mark, `notSpecialist`), `atmRoleOfMember` / `citRoleOf` (the adapter's
  role, and back), `atmFitsForSwap` (the model's `fits`).
- **Signatures.** `placeAtm(rows, key, slot, id, from)` with `from` the seat a chip came from, or null;
  the page carries it for a drag (`dragFromRef`) and for a chip picked up from a seat (`selectedFrom`),
  so «ضع هنا» moves as a drag does. `atmResolveDrop(…, from)`: a pool frees only when the chip came
  from a seat — a pool chip dropped on a pool stays — and a pool lights only for such a drag; the
  ✕ and «إخراج» free that seat. `atmPlanRefusal(error, sent, people, vans)`: `sent` is `toAtmPlan`'s
  `{ body, keys }` (the person a plan code names is `body.rows[i][slot]`), `people` names a person,
  `vans` names a van by its id (step 4's id-only `NOT_ACTIVE`); it answers `{ key, box, employeeId?,
  message: { key, vars } }` — the words' i18n key and what they name — with `key: null` for a refusal
  of the whole save (stale, a past day, `OUT_OF_REACH`), said only. The toast's title is
  `atm.crew.error.<code>` (for the two `…_REFUSED` codes their «تعذَّر الحفظ: راجع الصف المحدَّد», with
  the refusal's words under it), else the error's words.
- **The free vans per shift (§10.11).** Besides the roster vans and the server's free vans,
  `atmVanChoices` offers an off-roster ATM van the board holds for the other shift only, and one whose
  rows were deleted on screen (CIT's «released»), each with `vanKey` = its blank row, whatever the
  shift asked for (§24.1; until then for a main shift only, and an evening row's van was given a blank
  «صباحي» row above it).
- **The bin** is held on a blank «صباحي» roster row (nothing to empty); emptying a van's only row sets
  it back to «صباحي». Its label: «حذف الصف المسائي» on an evening row, «حذف الصف وصفه المسائي» on
  an off-roster van's main row with an evening row, CIT's «حذف الصف» / «تفريغ الصف» otherwise.
- **Names.** A row is named by its van's code (CIT's `vanName`), or «بدون سيارة (n)» by
  `atmLooseNumber`; `VanPicker` reads «بدون سيارة» as on CIT, the number being in the row's name (its
  labels, toasts, «تراجع»). An evening row is said with its shift («ATM-T01 — مسائي») where a van's two
  rows could be confused: its slots' labels, the slot list's head, the drop refusals and «تراجع».
  «إضافية» stands on the main row only.
- **The shift chip** (§10.9): a tag on the row's second line, «صباحي» amber with the sun, «مسائي»
  indigo with the moon, «صباحي ومسائي» sky with both (`SHIFT_CHIP_TONE`, `components/crew/atm-crew-
  look.ts`); a button opening a `FloatingPanel` list on a main row and a row without a van while
  planning, each choice with its window under it, «صباحي ومسائي» held with `atm.crew.shift.eveningExists`
  as its words while the van has an evening row; the chip alone on an evening row and on a record.
  Since 2026-12-08 every form shows its icon only (☀ · ☾ · ☀☾), the word in its label and tip.
- **The catalogs** come in the board's own answer (D5): the «النوع» list reads `board.shiftTypes`;
  «اللون»'s list is the whole `PALETTE` (`byHand`, 2026-12-08) and reads no catalog; «الاتجاه»
  `board.directions` sorted in Arabic order, «القطاع» `board.sectors`. `SectorPicker` exports
  `sectorName` (the English name in English when there is one) and `sectorChoices`. Excel names an
  archived sector or type by its name alone.
- **«صيانة N»** reads `workshopVehicleIds`, its codes from the board's rows and free vans. **The
  no-van notice** shows when the branch has no ATM van at all: no van with `isAtmVan`, no free van and
  no unidentified one.
- **The pre-save check** (§8.1) is `atmCrewPlanIssues(body.rows)` on what `toAtmPlan` would send:
  an issue (a clash a rebase under another desk's rows can bring) is said and marked through the same
  `atmPlanRefusal` path as the server's `CUSTOM` details, and nothing is sent.
- **The API client.** `useSaveAtmCrewPlan()` takes `{ body, asked }` — `asked` the address's day (null
  for tomorrow) — writes the answer into `atmCrewBoardKey(asked, branchId)` and, on
  `ATM_CREW_PLAN_STALE`, invalidates that key. The page starts its history afresh from the answer once
  the save resolves. `atmCrewRolesKey(branchId)` is declared with the other keys; its hooks are S7's.
- **The catalog invalidations** (DA-21): `operations-queries.ts` names the ATM board by its key alone
  (`featureKey('atm', 'crewBoard')`; Operations imports nothing of ATM, §10.3); the two order hooks
  fire it without awaiting it, so the reference tab still lets go of its order on the catalog's own
  refresh.
- **Tests beyond §12.7's list:** the row-model spec also covers `atmReleaseVan`, `atmChangeCount` and
  `atmWrongSlotOf` / the swap model; the page spec renders the view-only reader (ATM's view-only words,
  no acts) and an evening row with its own «اللون» (2026-12-08).

### 10.17 As built (S7) — what the text above left open, and how the code fills it

S7 is built as §10.5, §10.6, §10.13 and §10.14 say: `AtmCrewRolesPage` asks the context first, picks
the branch with `pickBoardBranch` and writes it back with the board's `arrived` pattern, declares
`const REMEMBERED_FILTERS = ['branch', 'q'] as const;`, and reads `useAtmCrewRoles(branch)`; its route
and card follow the board's, and the card's save stales `['atm','leaders']`, `['atm','crewBoard']`,
`['atm','crewRoles']` in that order. No rule changed. Where the text named a shape but not every part
of it, the code does the following:

- **«م» has a key.** §10.13 lists the column «م» and App. A.4 no key for it, so the screen adds
  `atm.crewRoles.columns.serial` («م» / «No.»), now in App. A.4; the number is the row's place among
  the rows shown.
- **The view-only words.** The page sits under `CrewPlanScopeProvider value="atm"`, so the shared
  `ViewOnlyMark` says `atm.crew.viewOnly` («لا تملك صلاحية تخطيط هذه اللوحة في هذا الفرع — العرض فقط»),
  not CIT's words about its own permission; it is the header's action once the roles have answered
  and the caller may not set them. `canPlan` is the grant (`atmCrew.plan`), the context's
  `canPlan` for the branch (§10.1 step 6) and the answer's own `canPlan` (DA-23 without the past
  day), all three; when it is false every option is disabled.
- **The layout.** `PageHeader` with the title and that mark, then one bar in the board's look
  (`CREW_PLAN_BAR`): «الفرع» (`data-crew-branch`, the board's control), the search, the counts and the
  rule line. The table is the board's (`CREW_PLAN_TABLE`) and, as every ATM table, passes
  `steadyColumns` and `filtered` (the search) — `atm/steady-tables.spec.tsx`, the owner's rule of
  2026-11-03 (§10.16).
- **The counts** are the whole branch's, not the rows the search leaves (K-8: the rollout counts who
  is not set yet), and they are disjoint: «القادة» and «الأخصائيون» count recorded roles only, «لم
  يُحدَّد» everyone with none, so the three add up to the list. **The search** matches the name or
  the code, each folded (`foldIncludes`); a search that finds nobody says `atm.crewRoles.noMatch`, an
  empty list `atm.crewRoles.empty`. The two pure reads are exported from the page
  (`crewRoleCounts`, `crewRolesShown`) for its spec; S7's list names no library file.
- **The press.** A press on the role already recorded sends nothing; a press on «أخصائي» of a person
  not set yet records it. Each press is its own `mutateAsync`, so its toast is its own
  (`atm.crewRoles.saved.leader` / `.specialist`, or `atm.crewRoles.failed` with the reason under it);
  while it is on its way that person's two options wait (`aria-busy` on the group, `aria-disabled` on
  each and a spinner — not `disabled`, so a keyboard keeps its focus), so two presses of one person
  never race. The group is a radio group: the checked option is the tab stop, and an arrow moves the
  choice, and the focus, to the other role, which presses it. The reason: `NOT_CREW` →
  `atm.crew.refusal.person.NOT_CREW`, `OUT_OF_REACH` → `atm.crew.refusal.OUT_OF_REACH`, otherwise
  the error's own words (`errorMessage`).
- **The hook** (`useSetAtmCrewRole`): `onMutate` cancels a read of the branch's roles on its way and
  writes the pressed role (`roleRecorded: true`) on that person; `onSuccess` writes the answered
  person and marks `['atm','crewBoard']` stale — the board's pools read the role, as the
  `atm.crewRole` realtime row does (§11.3); `onError` puts back that one person as he was, so another
  person's press still on its way keeps its own, and is declared so the global toast stays silent.
- **No leave dialog.** Nothing waits to be saved on this screen, so «الفرع» changes the branch in one
  step (§10.1 step 7 is the boards'); the search writes the address with `replace`.
- **The notices** are the two of §10.8 item 4 that are about the crew, read from the roles' answer:
  `peopleSource === 'none'` → `atm.crew.roster.none`, configured with nobody → `atm.crew.roster.emptyBranch`,
  each with the `/atm/settings` link for `atmSettings.manage` holders; the board's van notice does not
  apply here. No branch shown (none in reach; since §19 never while a branch is offered, OB-3) →
  `branchNone`, and no table.
- **Tests beyond §12.7's list:** the page spec drives the hook over a mocked `crew-api` (the role
  shown before the answer; the answer kept; the board staled; a refusal puts that person back and no
  other); the navigation spec also pins the two routes' place (after Control, before the settings),
  the cards' order and icons; the i18n spec checks the placeholders and that App. A.4's two changed
  values name the screens.

---

## 11. Permissions, navigation, realtime, audit, indexes

### 11.1 ATM — permissions, manifest, page, navigation, seed

`apps/api/src/modules/atm/atm.module.ts`:

```ts
// The ATM crew board (2026-12-01) — «operations/crew-board … زيها بس للATM»: one branch, one day.
const crewPermissions = declarePermissions('atm', 'atmCrew',
  { en: 'ATM crew board', ar: 'لوحة تشغيلة الصراف الآلي' }, ['view'],
  [{ action: 'plan', name: { en: 'Plan the ATM crews and set leaders and specialists',
                              ar: 'تخطيط أطقم الصراف الآلي وتحديد القادة والأخصائيين' } }],
  'atm.crew-board');
```

- `atmPermissions` + `...crewPermissions` (`:353-370`); no parenthesis in either name
  (`atm.module.spec.ts:172-176`).
- `atmPages` + `{ id: 'atm.crew-board', moduleId: 'atm', name: { en: 'ATM crew board', ar: 'لوحة تشغيلة
  الصراف الآلي' }, route: '/atm/crew-board', sortOrder: 87 }` after `atm.control` (85). `/atm/crew-roles` is
  a route of this page, not a page of its own: a page every permission skips fails
  `atm.module.spec.ts:178-183`, and `/operations/requirements` rides its board's page the same way
  (`operations.module.ts:150-183` lists no such page).
- `routes` + `{ prefix: '/atm/crew-board', router: buildAtmCrewRouter() }`,
  `{ prefix: '/atm/crew-roles', router: buildAtmCrewRolesRouter() }`.
- `collections` + `'atm_crew_assignments'`, `'atm_crew_days'`, `'atm_crew_roles'`.
- Head comment (`:1-21`): one line naming this spec.
- **Pins** — `atm.module.spec.ts:1-9` header and lists: 47 permissions, 13 pages, 20 routes, 27
  collections (today 45 / 12 / 18 / 24; the header's "15 routes, 23 collections" is already stale and is
  corrected in the same edit); one new case: "puts the crew keys on the crew-board page".
- **Seed:** `seedAtm` grants every `atmPermissions` key to `super-admin` (`atm.seed.ts:30-41`) — no code
  change; no other role is widened (D11). ATM keys produce no permission-matrix diff
  (`scripts/gen-permission-matrix.mjs:10-12`). `npm run check:page-registry` must pass.
- **Navigation** — `apps/api/src/seed-navigation.ts`, after the `/atm/control` row (`:1318-1323`) and
  before `/atm/settings` (`:1324-1332`):

```ts
{ en: 'ATM Crew Board', ar: 'لوحة تشغيلة الصراف الآلي', route: '/atm/crew-board', icon: 'users', permission: 'atmCrew.view' },
{ en: 'Leaders and Specialists', ar: 'القادة والأخصائيون', route: '/atm/crew-roles', icon: 'badge', permission: 'atmCrew.view' },
```

  Navigation-row pins 161 → 163, and the per-module breakdown ATM 18 → 20 (App. C.1). CIT adds no
  row (R-8). The settlement-row pin (`seed-navigation.spec.ts:246-260`) is untouched: the new rows
  come after the four it reads.
- **Workforce reset** — `apps/api/src/workforce-reset/targets.ts` walks every registered schema for a
  path matching `/employeeid/i` (`:23`) and refuses to start on a collection it has no instruction for
  (`employeeTargets`, `:345-352`), and `targets.spec.ts:50-52` asserts the repository satisfies it.
  S4 classifies the two collections that name people, in the purge block beside their CIT twins
  (`:182-183`): `atm_crew_assignments: { action: 'purge', why: 'an ATM crew made of specific people' }`,
  as `operations_crew_assignments` (`:182`); `atm_crew_roles: { action: 'purge', why: 'somebody’s role
  on the ATM crews' }`, as the per-employee attribute row `operations_crew_requirements` (`:183`).
  `atm_crew_days` names nobody, so the walk never finds it.
- *Since §22 (S14.2, S14.6; SC-5, SC-23, SC-25): no key and no page — `/atm/standing-crew` is a route
  of the page `atm.crew-board`, read with `atmCrew.view` and saved with `atmCrew.plan`. `routes` +
  `{ prefix: '/atm/standing-crew', router: buildAtmStandingCrewRouter() }` after `/atm/crew-roles`
  (`atm.module.ts:534`); `collections` + `'atm_standing_crews'`, `'atm_standing_crew_heads'`
  (`:572-573`); the pins read 47 permissions, 13 pages, 22 routes, 29 collections
  (`atm.module.spec.ts:1-14`). Navigation: one row right after the board's, `{ en: 'ATM Standing Crew',
  ar: 'الطاقم الثابت للصراف الآلي', route: '/atm/standing-crew', icon: 'link', permission:
  'atmCrew.view' }` (`seed-navigation.ts:1369-1377`), rows 166 → 167 (`seed-navigation.spec.ts:105`)
  and ATM 20 → 21 in `auth-seed-login.spec.ts`'s breakdown; one overview card after the board's
  (§10.5). Workforce reset: `atm_standing_crews` is classified `purge` («an ATM standing crew made of
  specific people», `targets.ts:198`); its head names nobody.*

### 11.2 Operations — what changes

| Surface | CIT slices (S2–S3) | «القطاعات» slice (S1) |
|---|---|---|
| Permissions, pages | none | none |
| Route prefixes | none (`/context` sits inside `/operations/crew-board`) | `/operations/sectors` (14 prefixes) |
| Collections | none (`branchId` is a new field, no index) | `operations_sectors` (14 collections) |
| Boot migrations | `migrateCrewRowBranches` (§7.4) | none |
| Manifest version | none | `0.15.0 → 0.16.0` (`operations.module.ts:237`, R-8) |
| Realtime topics | none | `operations.sector` → `operationsCatalog.manage` |
| Navigation rows | none | none |

### 11.3 Audit and realtime

| Entity / topic | Written by | Permission (`realtime-registry.ts`) |
|---|---|---|
| `operations.crewAssignment` (existing; the create diff gains `branchId`, DC-15) | CIT save | `operationsCrew.view` (`:68`) — unchanged |
| `operations.sector` (audit: create / update) | §6.2 | `operationsCatalog.manage` (after `:78`) |
| `atm.crewAssignment` (audit: create / update / delete per row; snapshot: branchId, date, vehicleId, shift, sectorId, direction, plannedTime, shiftTypeId, rowColour, the three slots) | ATM plan save | `atmCrew.view` (ATM block `:18-50`) |
| `atm.crewRole` (audit: create / update) | role PUT | `atmCrew.view` |
| `atm.crewNickname` (audit: create / update; and once more with `branchId`, no audit row: `signalCrewNickname`; *since §27*) | nickname PUT | `atmCrew.view` |
| `atm.crewBoard` (signal only, with `branchId`; `entityId` = the day head's id, or the branch id for a role save; no audit row) | `signalCrewBoard(branchId, date \| null)` after every ATM plan save and role save — `atm/crew/crew-signals.ts` with its literal `{ moduleId: 'atm', entityType: 'crewBoard' }` pair (the settlements precedent, `apps/api/src/modules/atm/settlements/shared/day-signals.ts:1-31`) | `atmCrew.view` |
| `atm.standingCrew` (*since §22, S14.2*; audit: create / update / delete per standing row; snapshot: vehicleId, shift, sectorId, direction, plannedTime, shiftTypeId, rowColour, the three slots — no branch, no date; the head is not audited) | the standing save (`standing-crew.service.ts:472-481`), which then sends `atm.crewBoard` for the branch with no date (SC-17) | `atmCrew.view` (`realtime-registry.ts:60`) |

Web (`apps/web/src/platform/realtime/invalidation-registry.ts`, ATM block `:138-221`), **in the same
slice as the API topic each row maps**, because `apps/web/src/platform/realtime/realtime.spec.ts:166-193`
reads the API registry's source and fails on any server topic the web does not map, and on any web
topic the server does not know:
- S1: `'operations.sector': [['operations','sectors']]`.
- S4: `'atm.crewAssignment': [['atm','crewBoard']]`, `'atm.crewRole': [['atm','crewRoles'], ['atm','crewBoard']]`,
  `'atm.crewBoard': [['atm','crewBoard'], ['atm','crewRoles']]` — keys nothing reads until S6 and S7, which
  is harmless.
- S6: `['atm','crewBoard']` added to `'operations.sector'`, `'operations.shiftType'` (`:308`) and
  `'operations.area'` (`:292`) (DA-21).
- *Since §22:* S14.2 — `'atm.standingCrew': [['atm','standingCrew'], ['atm','crewBoard']]`
  (`invalidation-registry.ts:239-242`); S14.6 — `['atm','standingCrew']` added to `'atm.crewRole'`,
  `'atm.crewBoard'`, `'operations.area'`, `'operations.shiftType'` and `'operations.sector'` (§22.10.4).
  The standing audit's pair is literal, `{ moduleId: 'atm', entityType: 'standingCrew' }`
  (`standing-crew.service.ts:84-88`), so the API registry spec is not edited (SC-18).

The API registry spec fails until each topic is classified (`realtime-registry.ts:5-9`). It has no
topic list to edit: it derives the audited entities from the source's literal `{ moduleId: '…',
entityType: '…' }` pairs (`LITERAL_PAIR`, `apps/api/src/platform/realtime/realtime-registry.spec.ts:76-115`)
and pins the sites whose `entityType` is a variable (`EXPECTED_DYNAMIC_SITES = 16`, `:65`). So the
spec is not edited (App. C.1), and **every audit and signal reference this work adds is written as a
literal pair**, never through a variable: `{ moduleId: 'operations', entityType: 'sector' }`
(§6.2; the shift types' `entityRef`, `shift-types/shift-type.service.ts:21-25`, is the form),
`{ moduleId: 'atm', entityType: 'crewAssignment' }`, `{ moduleId: 'atm', entityType: 'crewRole' }`
and `{ moduleId: 'atm', entityType: 'crewBoard' }` (re-run R5). A variable `entityType` would add a
dynamic site and turn the count red. Catalog edits reach an ATM board live only for holders of both
keys (X-12).

### 11.4 Indexes

| Collection | Index | Built by |
|---|---|---|
| `operations_crew_assignments` | none new; `ux_day_vehicle` unchanged | — (`migrateCrewAssignmentIndexes` finds no drift) |
| `operations_sectors` | `ux_name` unique partial | `seedOperations` line (§6.2) + `db:sync-indexes` |
| `atm_crew_assignments` | `ux_date_vehicle_slot`, `ix_branch_date`, `ix_date` | `atmIndexedModels()` first group (`atm-indexes.ts:109-130`) at boot (`atm.seed.ts:42`) + `db:sync-indexes` |
| `atm_crew_days` | `ux_branch_date` | same |
| `atm_crew_roles` | `ux_employee` | same |
| `atm_crew_nicknames` (*since §27*) | `ux_employee` (`{ employeeId: 1 }` unique, partial `{ isDeleted: false }`) | same |
| `atm_standing_crews` (*since §22*) | `ux_vehicle_slot` (`{ vehicleId: 1, vanSlot: 1 }` unique, partial `{ isDeleted: false }`) — *since §26 `ux_vehicle_ordinal_slot`, §26.2* | same (`atm-indexes.ts:150-151`) |
| `atm_standing_crew_heads` (*since §22*) | `ux_branch` (`{ branchId: 1 }` unique) — *since §26 `ux_branch_ordinal`, §26.2* | same |

`db:sync-indexes` (`apps/api/package.json:16`) reaches every model through the manifests
(`sync-indexes.models.ts:9-11`).

---

## 12. Tests

New test cases only; the existing specs each slice edits, or must leave green, are listed in
Appendix C.

### 12.1 Contracts

- `packages/contracts/src/modules/atm-crew.spec.ts` (new): `atmCrewSlotFits` (leader→leader ✓,
  specialist→leader ✓, specialist→specialist1/2 ✓, leader→specialist1/2 ✗); `atmCrewRoleOf(undefined) =
  'specialist'`; `atmShiftCovers`, `atmShiftsClash` (the 3×3 table), `atmVanSlotOf`; `CrewDate`
  (`2026-02-30` refused, `2026-2-3` refused); `atmCrewPlanIssues`: each of the five codes alone with its
  path, all together (all reported, the later row named), morning + evening same person ✓, both +
  morning same person ✗, both + evening same van ✗, morning + evening same van ✓, two van-less rows
  same person different shifts ✓, one row id / van / person spelled in two cases is one (code review
  2026-12-02); `SaveAtmCrewPlanSchema`: strict (a `notes` key is refused),
  single-id slots, `rows ≤ 500`, calendar date, `filedAs` required (1 to `ATM_BRANCH_LINKS_MAX + 1`
  ids), every shift taking a colour (2026-12-08), `pairToken` (32 lowercase hex, null or absent; anything else refused) and `PAIR_TAKEN` (a van row with a token; a third row on a pair; «صباحي ومسائي» with «مسائي» on one token; revision 5), and each plan issue surfacing
  as a zod `custom` issue whose `message` is the code, one person or one van in two cases refused; `AtmCrewBoardQuerySchema` and
  `AtmCrewRolesQuerySchema` refuse a missing `branchId`.
- `isAtmDepartmentName`'s cases stay in `apps/api/src/modules/atm/leaders/leader-list.spec.ts`
  through the re-export; `atm-departments.ts` had no spec of its own until S8, which adds
  `atm-departments.spec.ts` for `atmStaffDepartments` (§16.6).
- `crewAvailabilityFrom`, `attendanceBucket`, `uncodedOf`, `isUnidentified`: their existing specs stay
  green through the re-exports (App. C).
- Sector schemas, a new block in `packages/contracts/src/modules/operations-crew-plan.spec.ts` after
  the shift-type catalog's (`:38-71`): trim, max 60, unique ids in order, strict.

### 12.2 API unit (`npm run test:unit -w apps/api`, `vitest run src`): pure functions, `vi.mock` seams, one in-memory Mongo

`test:unit` runs every spec under `src` (`apps/api/package.json:17`). Each spec below names how it
reaches its subject (re-run R8): a **pure** function; a **`vi.mock`** of the module the subject
imports, as `apps/api/src/modules/atm/shared/branch-scope.spec.ts:17` mocks `platform/organization`
(or `vi.spyOn` on a repository, as `operations/shift-types/shift-type-order.spec.ts` does); or an
**in-memory Mongo**, as `apps/api/src/modules/fleet/violations/violation-period.spec.ts:19` starts
`mongodb-memory-server`. What needs the real app (routes, transactions, the boot) is in §12.3–§12.4.

| Spec (all new) | Slice | Seam | Covers |
|---|---|---|---|
| `apps/api/src/shared/base/branch-choices.spec.ts` | S0 | pure: `branchChoices` takes the readable list and the predicate | default (since §19, OB-1; its cases in §19.5): top bar when offered → the home branch when offered → the first in the order given → null only for `[]` (built first with no home step and none for several, re-run Z3); `canPlan` per branch is the predicate's answer; `[]` |
| `apps/api/src/modules/fleet/vehicles/vehicle-kinds.spec.ts` | S0 | in-memory Mongo over `FleetVehicleModel` (`fleet/vehicles/vehicle.model.ts:110`) and `FleetCatalogItemModel` (`fleet/catalogs/catalog-item.model.ts:77`), the `violation-period.spec.ts:19` form | §5.1, the over-inclusion cases included |
| `apps/api/src/modules/operations/sectors/sector-order.spec.ts` | S1 | `vi.spyOn` on the sector repository and `auditService`, as its twin `shift-type-order.spec.ts` ("pinned without a database") | §6.2 |
| `apps/api/src/modules/operations/crew/crew-departments.spec.ts` | S2 | `vi.mock('../../../platform/organization')` for `departmentService.options` | `atmNamedDepartmentIds`: an ATM name in Arabic and in English, an inactive ATM-named unit included, «نقل الأموال» and «فنيون» not; `resolveCrewDepartmentIds` answers as before |
| `apps/api/src/modules/operations/crew/crew-branch.spec.ts` | S2 | pure for `cashCrewPlansInBranch` (a synthetic `AuthContext`); `vi.mock('../../../platform/organization')` for the active branches that `crewReadableBranches` and `resolvePlanBranch` read (`branchService.options()`) | `cashCrewPlansInBranch`: whole branch ✓; a delegate with copies in A and B → A ✓, B ✓, C ✗; department / section / own with no reach list, placed in A → A ✓, B ✗; a `branch` grant reaching A, placed in B → A ✓, B ✗; key not held → ✗, also on a synthetic context whose union reach names A. `crewReadableBranches`: organization → all active, with `activeBranchId` that one; branch → home, with a reach list the list; department home-only → home; department copies by delegation → their branches; section → home; own → home, own placed in an inactive branch → `[]`, own unplaced → `[]`. `resolvePlanBranch`: sent → sent; absent with one plannable branch → it; none or several → 400 `OPERATIONS_CREW_BRANCH_REQUIRED`, message in `ctx.locale` |
| `apps/api/src/modules/operations/crew/cash-vans.spec.ts` | S2 | `vi.mock` of `../../../platform/settings` (`settingsService.resolve`) and `../fleet-boundary` (`fleetOperationIdsOfKind`) | setting wins when non-empty; else Fleet ids; `operationId: null` never cash |
| `apps/api/src/modules/atm/crew/crew-branch.spec.ts` | S4 | `vi.mock` of `platform/organization` (`branchService.options`) and of `loadAtmBranchLinks` in `../shared/atm-context` (the rest of that file — `linkedBranchOf`, `resolveLinkedBranchId` over the mocked loader — real) | `own` → `[]`; a linked source offered as its target only; a sent source id resolves to the target before the reach check; plan = `keyReachesBranch` on the resolved branch — a department-scoped planner placed in A, and a delegate holding department copies in A, are refused A |
| `apps/api/src/modules/atm/crew/crew-plan-checks.spec.ts` | S4 | pure: `crew-plan-checks.ts` (steps 3–6 and 9 over facts passed in) | "newly placed" for vans and people (moved between rows, kept, new row); each detail code of steps 4–6; a kept archived sector/type; a kept leader in a specialist slot; a kept away person |
| `apps/api/src/modules/atm/crew/crew-people.spec.ts` | S4 | `vi.mock` of `platform/directory` (`listDirectoryEmployeesByDepartment`, `getDirectoryEmployees`), `platform/organization` (`jobTitleRepository`), `../leaders/leaders.service` (`atmLeadersService.source()`), `../crew-roles/crew-role.repository` and `loadAtmBranchLinks` | the leader list's source: configured ids raw (only A's copy ticked → B's ATM people absent), name fallback in every branch, `none`; `branchesFiledAs` with a link; exited dropped; seated outsiders `inCrew: false`; sort |
| `apps/api/src/modules/atm/crew/crew-availability.spec.ts` | S4 | `vi.mock` of `platform/directory` (`getDirectoryAttendanceDay`, `approvedLeaveEmployeeIds`); `crewAvailabilityFrom` itself is pure | one attendance and one leave read for the list; the pure decision |
| `apps/api/src/modules/atm/operations-boundary.spec.ts` | S4 | the file's source text (`readFileSync`), nothing imported | source pin: imports only the areas, sectors and shift-types folders, `operations/operations.mappers.ts` and `crew/crew-direction.ts` |
| `apps/api/src/modules/atm/crew/crew-board.spec.ts` | S4 | `vi.mock` of the board's own seams: `../fleet-boundary`, `../operations-boundary`, `./crew-assignment.repository` (`liveForBranchDay` and `dayVersion`), `./crew-people`, `./crew-availability` and `loadAtmBranchLinks`; as built, also `platform/organization` (`branchService.options()`: the branch's name and the reach, §8.10) | roster vans first, off-roster after in creation order, `isAtmVan`, `freeVans` excludes roster and held vans, `unidentifiedVehicles`, `today` / `past`; rows filed under a linked source read on the target's board (`liveForBranchDay` asked for `filedAs`), the source's day head ignored (`dayVersion` asked for the board branch alone); `filedAs` answered, target first |

### 12.3 API integration — CIT: `apps/api/tests/integration/operations-crew-branches.spec.ts` (new, 24 cases; 25 with 17b)

**Fixture.** Two branches A and B. In each: a cash operation item, a cash van with a Fleet roster row,
a cash van off the roster, an ATM van, a van with no operation; crew-department employees; one employee
in an «الصراف الآلي» department in A and one in B's copy of it, each holding a requirements row (so the
unconfigured fallback would list them, DC-17). Personas through `rbacService.ensureAssignment(userId, roleId, scope)` (the
`operations-crew-plan.spec.ts:165` precedent): an organization-wide planner; a branch-A planner; a
planner reaching A and B by delegated department copies; a department-scoped planner placed in A (no
reach list); a branch-A viewer without plan; an own-scoped viewer in A.

**A. Reach and validation**
1. `GET /context`: organization-wide → A and B, `canPlan` true, `defaultBranchId` A, the first (since
   §19; an organization-wide reader placed in B → B, the delegate placed in A → A, §19.5); with
   `x-active-branch: A` → A only;
   branch-A planner → A, `defaultBranchId` A; the A+B delegate → both, `canPlan` true on both; viewer →
   A, `canPlan` false; own viewer in A → A, `canPlan` false.
2. `GET ?branchId=B` as branch-A planner → 400 `OUT_OF_REACH` (`query.branchId`); the same for
   `/directory`; a malformed id → 400.
3. `POST` with no `branchId`: branch-A planner → filed under A, 200; organization-wide planner → 400
   `OPERATIONS_CREW_BRANCH_REQUIRED`, its message in the caller's locale. Branch-A planner with B → 400
   `OUT_OF_REACH` (`body.branchId`). Viewer with A → 403. Department-scoped planner with A → 200; with B
   → 400.
4. The A+B delegate: `POST` with A → 200 and with B → 200 (R-2).
5. Unbranched `GET` and `GET /directory`: the organization-wide reader → the company-wide answer, the
   pool with B's people and none of ATM's staff (code review 2026-12-02: every pool leaves ATM's
   staff out, §16.3); **since §17** the branch-A planner → A's rows and roster vans only (CP-10),
   and the same pool as the organization-wide reader (CP-11; `operations-crew-pickers.spec.ts`
   covers the rest).

**B. Board content**
6. `?branchId=A`: rows hold only A's cash roster van (the ATM van and the no-operation van absent);
   the free-car list only A's cash cars, in groups `cashTransfer` / `roster`; `cash.vehicles` = A's
   cash count; B's vans never appear.
7. A setting naming only the fixture's cash operation → the same answer (and, naming only the ATM item,
   A's one cash van is its ATM van: the setting wins over the rule); an empty setting → the same
   vans by Fleet's rule.
8. A branch with only ATM vans → `cash.vehicles: 0`, no roster rows, no free cars.
9. After the back-fill: a row on A's van → listed on A, absent from B; a van-less row whose first
   captain is in B → on B only; a van-less row with nobody (`branchId: null`) → listed (in
   `unattributedRowIds`) for the organization-wide planner on A and on B, absent for the branch-A planner.
10. A non-blank saved row on A's ATM van → listed, `notCash: true`; the same row emptied → not listed.
11. `looseNumbers` on A equals the numbers secured distribution shows for those rows, with B's van-less
    rows added earlier.

**C. Save rules**
12. A places A's cash van and A's people → 200; the rows carry `branchId: A` in the collection; the
    audit holds `branchId`.
13. A newly places B's van → 422 `OPERATIONS_CREW_VEHICLE_OTHER_BRANCH` with `ROW_INDEX`; A's ATM van →
    422 `…_NOT_CASH`; the no-operation van → `…_NOT_CASH`; an already-saved non-cash row edited
    (direction) → 200, still `notCash`; a van id Fleet does not know (`new Types.ObjectId()`) →
    422 `…_VEHICLE_NOT_ACTIVE` `NOT_ACTIVE`, message the id, as today (7e skipped; re-run R3).
14. A's van held by a B row (seeded; a B van would answer `OTHER_BRANCH` first, 7e) named by A → 409
    `…_VEHICLE_TAKEN`, also when that B row is blank (A's roster van),
    and the B row is untouched. A names a B row's id → 404. A removes a B row → 404, the row still live.
15. A newly places a B employee → 422 `…_MEMBER_NOT_OFFERED` / `OTHER_BRANCH`. With no CIT crew
    department ticked: A places A's ATM employee → `ATM_CREW`; B places B's → `ATM_CREW` (by name,
    DC-17). With A's «الصراف الآلي» department ticked on «إدارات العمليات»: A places that employee → 200
    (the tick rules). Both already on the row and the row saved with another change → 200.
16. Q11: a person on a B row placed by A → 409 (unchanged rule). Absent, on-leave and wrong-slot
    refusals answer as before on a branched save.
17. An unattributed row edited by the organization-wide planner on A → `branchId` A, audit
    `branchId: null → A`. A row saved with no change → not written (`updatedAt` unchanged).
17b. (code review 2026-12-02) A branch-scoped A planner names an unattributed van-less row → 404, removes
    it → 404; A's roster van held by an unattributed blank row → 409 `…_VEHICLE_TAKEN` naming that row;
    both rows untouched, still `branchId: null` (DC-6 on the save: `seesUnattributed` in `plan()`).
18. The pool `?branchId=A`: configured with the cash department → its A people only; unconfigured →
    A's requirements-row holders without the ATM employee; in both, a person holding a B row today
    absent and a B person seated on an A row in `seated`, not in `members`.

**D. Downstream unchanged** (after the saves above)
19. Secured distribution `GET` lists A's and B's «محصنة» rows, and places on both.
20. The day board's van cards for legs on A and B rows show both crews (the two محصنات are taken into
    the vault first: a draft's row shows its pickup leg, `crewLegOf`).
21. The captain's app route for a captain on a B row answers as before.
22. Leg assignment (`findVanById`) on an A row and a B row → both accepted, and the unbranched board
    (the dialogs' read) lists A's and B's crews; `dispatchCrewOptions` numbering equals the board's
    `looseNumbers`.

**E. The back-fill** (`migrateCrewRowBranches`, rows inserted without the field)
23. A van row → the van's Fleet branch (an inactive and a deleted van too); a van with Fleet
    `branchId: null` → the first member's HR branch; a van-less row → captain 1, then captain 2, then
    specialist 1; nobody → `null`; a soft-deleted row is filled too.
24. A second run writes nothing; `updatedAt` unchanged; a row a save stamped between the read and the
    write keeps the save's branch.

### 12.4 API integration — ATM and Sectors (new, 23 cases; 27 with 11b, 11c, 11d and 14b)

Cases 1–19 in `apps/api/tests/integration/atm-crew-board.spec.ts` and 20–21 in
`apps/api/tests/integration/atm-crew-roles.spec.ts` (S4); cases 22–23 in
`apps/api/tests/integration/operations-sectors.spec.ts` (S1).

**Fixtures:** branches A, B, L; a link L→A; Fleet operation items «ATM» and «نقل أموال»; vans
`ATM-T01..T04` (A), `ATM-T05` (B), `ATM-T06` (L), `CIT-T01` (A, cash), one inactive, one in the
workshop; HR departments «الصراف الآلي» in A, B and L (copies of one department); invented employees;
a Fleet duty row for two A vans on day D; crew rows and a day head seeded under L for day D before
the link is saved.

**AuthZ per branch (R-1, R-2)**
1. Unauthenticated → 401 on GET, POST, roles and context; no key → 403; `atmCrew.view` only → GET 200,
   POST 403, PUT role 403.
2. Branch-scoped A user: `GET /context` → A only; GET `?branchId=B` → 400 `OUT_OF_REACH`; POST body
   `branchId: B` → 400 `OUT_OF_REACH` (`body.branchId`); never sees B's vans or people.
3. Organization user, several branches: `GET /context` → both; `defaultBranchId` (since §19, OB-1;
   before, `null`, re-run Z3) A, the first, when he is placed nowhere, and his own branch when he is
   placed in one (A; B for the viewer placed in B); with the top-bar header → that branch only;
   `GET /atm/crew-board` and `GET /atm/crew-roles` with no `branchId` → 400 `VALIDATION_FAILED` (`query.branchId`), with the top-bar header too; with
   `?branchId=A` → A.
4. A user placed in L: the context offers A (not L); they read and write A; L's employees and vans
   are A's. The rows seeded under L show on A's board (`?branchId=A`, and `?branchId=L` resolves to
   A); the board answers `filedAs: [A, L]`; A's `version` is A's head, L's head ignored. A's save
   of day D, sending `filedAs: [A, L]`, keeps a named L row filed under L (its `branchId` unchanged
   in the collection; with no other change, no write and no audit row), files a new row under A, and
   deletes an unnamed L row (re-run Z2). **A link changed since the read** (re-run Z1): with the link
   removed, A's board answers `filedAs: [A]`; the link is saved again; a save of that draft with
   `filedAs: [A]` and A's current version → 409 `ATM_CREW_PLAN_STALE`, and every L row of day D is
   still live. **A tab still on L**: with the link removed, L's board is read (`filedAs: [L]`, L's
   own version); the link is saved; a save with `branchId: L`, `filedAs: [L]` and that version
   (resolved to A) → 409 `ATM_CREW_PLAN_STALE`, and A's rows are untouched — also when A's version
   equals the one sent.
5. View at organization, plan at branch B only → context A `canPlan: false`; GET A `canPlan: false`;
   POST A → 403.
6. A planner whose `atmCrew.plan` reaches A at branch scope → POST A 200, POST B 400 `OUT_OF_REACH`;
   a department-scoped planner placed in A with no reach list → POST A 403; a delegate holding
   department copies in A and B at department scope → POST A 403 and POST B 403 (a copy is not the
   whole branch, `keyCoversUnit`, `shared/types/index.ts:157-181`; R-2); an own-scoped viewer →
   context `branches: []`.

**Board contents (A4, D8)**
7. Only ATM vans of A on the rows and in `freeVans` (never `CIT-T01`, never B's); the inactive van
   absent; the workshop van `inWorkshop`.
8. People only of A's ATM departments; a configured `atm.maintenanceLeaderDepartmentIds` replaces the
   name rule; ticking only B's copy leaves A with no `inCrew` person (raw, R-5) — the condition of
   `atm.crew.roster.emptyBranch`; the leader pickers (`GET /atm/leaders/options`) offer the same people
   the board offers across A and B; `peopleSource` per case.
9. Roles and `roleRecorded` read; an absent person `availability: 'absent'`.
10. A past day `past: true, canPlan: false`; the default date = Cairo tomorrow.

**D6 rules (POST)**
11. Morning + evening rows on one van ✓; a second main row on a van → 400 with a detail
    `{ field: 'body.rows.1.shift', code: 'CUSTOM', message: 'VAN_SHIFT_TAKEN' }`; both + evening → 400;
    the same person morning + evening ✓; morning + both → 400 `PERSON_SHIFT_TAKEN` (in `message`); two
    slots one row → 400 `SAME_PERSON_IN_ROW`; (2026-12-08: an evening row's colour is no longer refused; case 11c saves one on every shift.)
11b. (code review 2026-12-02) The same rules with an id spelled in two cases — a person on two rows of
    one shift, in two slots of a row, a van «صباحي ومسائي» and «مسائي», a saved row named twice → 400
    with the plan code; nothing written, the head unmoved.
11c. (2026-12-08, DA-10 revised) A colour on a row of every shift: a main row «gold», its evening row
    «sky», a van-less evening row `'none'`, a van-less «صباحي ومسائي» row «rose» → 200, each read back
    as saved.
11d. (2026-12-08, revision 5) A van-less pair: a blank «صباحي» row and a blank «مسائي» row with one
    `pairToken` → 200, both read back with it; a row saved before revision 5 (no field) reads null and
    is not rewritten (`__v`, `updatedAt`); a save that leaves the token out keeps it; a token on a van
    row, and on two «صباحي» rows → 400 `PAIR_TAKEN`; a van given to both rows → they become its main
    and evening rows, both stored with no token; a save that leaves the token out and switches the
    pair's «صباحي» row to «صباحي ومسائي» stores that row with none (the pair is never stored as the
    rule refuses it), and the next save, both tokens none, is 200.
12. Another branch's row holds the van for the same slot / the person for the same shift → 409
    `ATM_CREW_VEHICLE_TAKEN` / `ATM_CREW_PERSON_TAKEN`; nothing written. A names B's row id → 400
    `UNKNOWN_ROW`; A's whole-day save leaves B's rows of the date live, unwritten (`__v`) and unaudited
    (code review 2026-12-02: the save's row set is the board's, DC-7).
13. Whole day: an unnamed saved row is deleted; a blank van-less row is skipped; an unknown `id` → 400
    `UNKNOWN_ROW`; `changedCount` right; audit rows per create/update/delete; the day head moves by 1.
14. Stale: two saves from version N — the second → 409 `ATM_CREW_PLAN_STALE`, nothing written; the
    first save of a day from 0 twice → the second 409.
14b. (code review 2026-12-02) The read's order (§8.6 step 2), by a spy on `dayVersion`: another desk's
    save committing before the head is read → the board's rows are that save's, and a save from it
    keeps them; committing after the head is read → newer rows under the older version, and that
    draft's save → 409 `ATM_CREW_PLAN_STALE`, the other desk's rows still live.

**D7 / D10 / refusals**
15. Leader newly in a specialist slot → 422 `ATM_CREW_PERSON_REFUSED` `WRONG_SLOT`; specialist in the
    leader slot ✓; unrecorded person in a specialist slot ✓; a leader kept in a specialist slot from
    before a role change ✓ (not newly placed).
16. `NOT_CREW` (B's person, a non-ATM employee), `EXITED`, `ABSENT`, `ON_LEAVE` (newly placed only).
17. Vans: `NOT_ATM` (`CIT-T01`), `OTHER_BRANCH` (`ATM-T05`), `NOT_ACTIVE`, `IN_WORKSHOP` off-roster only;
    a saved van no longer ATM stays on its row on a save that does not move it.
18. Archived sector / type newly chosen → 422; kept → ✓. Direction: an area name respelled; 81 typed
    characters → 400 `TOO_BIG`; blank symbols → 400 `TOO_SMALL`.
19. Past day → 422 `ATM_CREW_DAY_IN_PAST`.

**Roles and the leader list**
20. GET lists A's crew with roles; PUT leader/specialist upserts, audits, returns the person; PUT for a
    B person with `branchId: A` → 422 `NOT_CREW`; PUT with `branchId: B` from an A user → 400
    `OUT_OF_REACH`; view-only → 403; a role change leaves saved rows untouched.
21. The leader list is the crew list: a department ticked on the existing card
    (`PUT /atm/leaders/departments`) adds its people to the roles screen and the board of its branch;
    `[]` returns both to the name rule; `GET /atm/leaders/departments` and `/options` answer exactly as
    before this work.

**Sectors** (`operations-sectors.spec.ts`)
22. Create, patch, order, archive under `operationsCatalog.manage`; duplicate name 409; audit
    `operations.sector`.
23. GET without the key → 403 (also for an `operationsCrew.view` holder); no DELETE route (404).

The web suite runs in the `node` environment (`apps/web/vitest.config.ts:14`); a render case uses
`renderToStaticMarkup`, as `apps/web/src/modules/operations/components/crew-pools.spec.tsx:9` does.

### 12.5 Web — CIT (S3)

- New `apps/web/src/modules/operations/lib/crew-branch.spec.ts` (`pickBoardBranch`: offered param;
  stale param → default; none → null).
- `apps/web/src/modules/operations/lib/crew-plan.spec.ts`, cases added: `planRefusal` for the three new
  codes; `looseRowNumber` with numbers; `standingForDay` with `notInPool: 'leave'`. Its one pin on the
  page's `toggleStanding` (`:921`) takes the new call (App. C.2).
- The other existing pins S3's page changes move are each rewritten to the new line, listed with
  their new values in App. C.2: `crew-drag.spec.ts:407-411`, `crew-round32.spec.tsx:324`,
  `crew-slot-picker.spec.tsx:604, 619-622`.
- `apps/web/src/modules/operations/components/crew-board-head.spec.tsx`, cases added: the selector is
  first in `BAR`, before `<DayBox`; the notices render only when their fields call for them; the bar's
  widths at 1280 px with one more control.

### 12.6 Web — catalog (S1)

New `apps/web/src/modules/operations/pages/catalogs-sectors.spec.tsx` (cloned from
`catalogs-shift-types.spec.tsx` beside it): whole list, drag order, archive/restore, no colour column, no
search box. As built it also renders the tab without the catalog grant (no add, grip, drag, arrows or
archive) and the form (`SectorDialog`: the two names, no colour; a 409 `DUPLICATE` →
`operations.catalogs.sector.nameTaken` on the name's box).

### 12.7 Web — ATM (S6, S7; the module's style: library specs in `lib/`, page specs at the module root)

All new, under `apps/web/src/modules/atm/`:

- `lib/atm-crew-plan.spec.ts` (S6): every function of §10.7 — keys and drawn order (an off-roster van with
  only an evening row draws a blank main row above it); DA-4 (seat → move; pool → place; a morning
  person also on evening ✓; a morning person onto another morning row moves them); full slot refused;
  `setShift` refusals; DA-8 bin cases (an off-roster van's evening row with its blank main row, and a
  van given to a new «مسائي» row then binned: nothing to save); DA-9 (never on a van no longer ATM, nor
  off the roster in the workshop); `atmVanChoices` per shift; `giveAtmVan` three cases;
  `toAtmPlan` content rule (a new van-less row with only a shift is not content; a saved one is),
  `keys`, and `filedAs` sent back as the board answered it; `rebaseAtmDraft` (untouched → next; touched kept; another desk's
  evening row added); `atmPlanRefusal` for every detail code — a server detail with `code` and one with
  `code: 'CUSTOM'` and the plan code in `message`, the person named from the row's slot;
  `atmCrewMember` role colours; `atmLooseNumber`; `atmRowShortfall` with its words. Revision 5, the
  block «a pair without a van»: the token's form; «+» ties a van-less row; an orphan token ties nothing
  and is sent as null; saved pairs drawn in order and numbered once; the shift held on a pair; the bin
  on either half; content and the token sent; the van given to both (merged and in place) and refused
  when the van has an evening row; release ties the two again; `atmCardHalves`; the `PAIR_TAKEN` refusal.
- `lib/atm-crew-drag.spec.ts` (S6): the B2 table through `atmResolveDrop`; away; DA-6 row routing.
- `lib/atm-crew-picker.spec.ts` (S6): sections; the leader list offers leaders then specialists; the
  specialist list never a leader.
- `lib/atm-crew-export.spec.ts` (S6): the ten columns; no notes; «الوردية» values; «—».
- `atm-crew-board-page.spec.tsx` (S6; source + `renderToStaticMarkup`, as `control-page.spec.tsx`):
  imports the shared pieces of §10.3 and defines none of them; passes `flagFilters={false}`,
  `capacity={1}`, `offer=`, `model={ATM_SWAP_MODEL}`, `CrewPlanScopeProvider value="atm"`; «الفرع» first
  in the bar; no `notes` anywhere; D11's column order; «+» after the bin with `{{van}}` in its label;
  `data-row-shift`; an evening row with no colour picked is plain (no `ROW_BAR`, no tone — 2026-12-08); the four notices of §10.8 item 4; none
  of the acts of §1.4; every read sends `branchId`; `const REMEMBERED_FILTERS = ['branch'] as const;`
  declared in the page itself (§10.1 step 3). Code review 2026-12-02, revised 2026-12-08: every row —
  a van-less «مسائي» one too — carries the colour picker and wears only its own colour, no night
  tone, no type tint; «+» never on a van no longer ATM nor off the roster in
  the workshop; the shift chip's list (focus on open, `walk`, focus back on a pick, read as source);
  the wrong-slot toast in ATM's words; the swap's `fieldMayGo` for «القطاع». Revision 5: a van's two
  rows drawn as one card (`data-van-pair`, `data-van-card`, the code once on the top half, the van's
  name `sr-only` on the bottom one, the divider hidden in «السيارة» only); «+» on a van-less row; a
  saved pair drawn as one card (in order, no «+» on it, the van picker on the top half only, the
  evening half's shift chip static, the bins' words).
- `atm-crew-roles-page.spec.tsx` (S7): the branch selector, the toggle, the unset badge, view-only
  disabled, search; `const REMEMBERED_FILTERS = ['branch', 'q'] as const;` declared in the page.
- `atm-crew-navigation.spec.ts` (S7; the `settlements-navigation.spec.ts` join): both routes behind
  `atmCrew.view` alone, header lines, `ATM_SHORTCUTS` cards, navigation rows asking the same key.
- `atm-i18n.spec.ts` (exists), cases added: S5 — every `ATM_WORD_KEYS` target exists; S6 — every key of
  App. A.3 and A.2's board keys in both locales, every `ATM_CREW_*` error code has
  `atm.crew.error.<code>`, every detail code of §8.1 and §8.7 steps 3–7 plus `OUT_OF_REACH` has its
  `atm.crew.refusal.*` (`MIN_DATE` is worded by `atm.crew.error.ATM_CREW_DAY_IN_PAST`); S7 — A.2's
  roles keys and A.4's `atm.crewRoles.*` keys in both locales.

*Since §22 (S14.4–S14.6; §22.12):* `atm-crew-board-page.spec.tsx` reads the body's file too (`BODY =
read('./components/crew/AtmCrewPlanBody.tsx')` beside `PAGE`): each source assertion reads the file
that holds its text, a negative one both; its server-rendered cases render the page with the body
inside, and S14.5 adds the standing mark's cases. New: `lib/atm-standing-words.spec.ts` (S14.5),
`lib/atm-standing-plan.spec.ts` and `atm-standing-crew-page.spec.tsx` (S14.6; the latter also holds
the registry cases of §22.10.4 and the hook probe of `useSaveAtmStandingCrew`). Edited:
`lib/atm-crew-plan.spec.ts` (`atmSentRows`, the projection's rows and counts, the stale words),
`lib/atm-crew-export.spec.ts` (the sheet's `name` and `trailer`), `atm-crew-navigation.spec.ts` (the
third route, card and row), `atm-i18n.spec.ts` (§22.11's keys), and the three invalidation pins of
§22.9.4.

### 12.8 Web — shared pieces (S5): one case per opt-in prop

Two new spec files, so no existing piece spec is edited (App. C.4):
`apps/web/src/modules/operations/components/crew-plan-atm-props.spec.tsx` (render cases, P1–P5 and the
`scopedKey` call sites) and `apps/web/src/modules/operations/lib/crew-swap-model.spec.ts` (P6).

P1 `flagFilters={false}` renders no `data-pool-flag` and the search narrows alone; P2 `capacity={1}`
offers no «+» beside a seated chip; P3 an injected `offer` is the list drawn; P4 `scopedKey('atm', …)`
maps the four keys of `ATM_WORDS`, `showsDayFacts('atm')`, `crewReadKey`; P5 no `CardHeld` on atm; the
call sites under `CrewPlanScopeProvider value="atm"`: the leaders pool's empty line reads
`atm.crew.pools.emptyLeaders`, the slot list's empty line for the leader slot the same, and the swap
dialog's leader label `atm.crew.columns.leader` — each reading CIT's words under the default scope; P6
`CIT_SWAP_MODEL` gives today's results on the existing fixtures, a capacity-1 model refuses a second
person, a `sectorId` field crosses.

P7 (2026-12-08, in `crew-plan-atm-props.spec.tsx`): by default «لون النوع» and «بدون لون» stand first
and null draws the type's colour; `byHand` offers «بدون لون» alone, draws null as no colour, presses
«بدون لون» for null and for a row saved as `'none'`, names a swatch by its colour alone, and
`isColourChange('none', null, true)` is false.

### 12.9 Gates (the pull request, and each slice's commit)

The steps CI runs (`.github/workflows/ci.yml`), each of which every commit passes:

| Job | Step | Command (`ci.yml` line) |
|---|---|---|
| static | secrets | `node scripts/check-secrets.mjs` (`:35`) |
| static | contracts build | `npm run build -w packages/contracts` (`:41`) |
| static | lint, incl. the new ATM lint block (§2.3) | `npm run lint` (`:44`) |
| static | typecheck | `npm run typecheck --workspaces --if-present` (`:47`) |
| static | permission matrix | `node scripts/gen-permission-matrix.mjs --check` (`:50`) |
| static | flag expiry | `node scripts/check-flag-expiry.mjs` (`:53`) |
| static | page registry | `node scripts/check-page-registry.mjs` (`:56`) |
| static | automation templates | `node scripts/automation-templates.mjs` (`:59`) |
| static | formal Arabic | `node scripts/check-formal-arabic.mjs` (`:62`; not an npm script) |
| static | build | `npm run build` (`:65`) |
| static | dependency audit | `node scripts/dependency-audit.mjs` (`:72`) |
| test — contracts and web | tests | `npm run test -w packages/contracts` (`:98`), `npm run test -w apps/web` (`:101`) |
| test — api unit | tests | `npm run test:unit -w apps/api` (`:135`) |
| test — api integration | tests, four shards | `npm run test:integration -w apps/api -- --shard=N/4` (`:175`) |

---

## 13. Rollout, CHANGELOG and documentation

### 13.1 Data checks before deploy (read-only; no data was read for this document)

1. **The cash classification (K-1) — a deploy gate.** List every live item of the Fleet `operation`
   catalog (`/fleet/catalogs`, «التشغيل», archived items included) with the kind Fleet's rule gives it
   (`operationKind`, `dashboard-kinds.ts:22-34`: cash when the Arabic name contains «نقل» or the English
   contains "cash"; else ATM when either contains "ATM"; else none). **Gate:** if any item that is not a
   cash-transfer operation reads as cash (a name containing «نقل», such as «نقل موظفين»), set
   `operations.cashTransferOperationIds` (system «الإعدادات», Operations) to the true cash items before
   deploy. An item that reads as ATM but is not one has no override (G-10): it is renamed in Fleet or
   brought to the owner. The Fleet dashboard's cash / ATM / other counts preview both boards
   (`fleet/dashboard/now.service.ts:756-775`). **Since S8 (§16, S8-1):** an item Fleet reads as ATM
   is never cash, even when the setting names it — if the setting names one, its vans leave every CIT
   screen; list the setting's items with their Fleet kind too.
2. **Unclassified cars (G-1).** How many active cars have `operationId = null`, or Fleet `branchId =
   null`? They appear on no board.
3. **Departments (R-12, F-4, K-10).** Which departments are ticked on `/operations/crew-departments`
   («إدارات العمليات»), and on `/atm/settings` «موظفو الصراف الآلي — قائمة القائد»? Do they overlap? With
   none ticked on «إدارات العمليات», how many requirements-row holders sit in ATM-named departments (the
   fallback drops them, DC-17)? If the ATM card ticks departments, is each branch's ATM department copy
   ticked, so that every branch's board has a crew (raw ids, K-10)? Does the cash department hold
   drivers or other sections? **Since S8 (§16):** every department ATM's card ticks (or, none ticked,
   every active department named for ATM) leaves every CIT screen — confirm the card ticks no cash
   department, or its people disappear from «لوحة التشغيلة», «الطاقم الثابت» and «كشف الأطقم». And
   count the people in a RETIRED department named for ATM (G-23): ATM's list no longer holds them.
4. **Grant scopes (G-7).** Which scopes production grants for `operationsCrew.view` / `.plan`
   (department, section and own holders move from "the whole company" to "home branch", X-3, K-3).
   **Since §17** the `operationsCrew.view` scope also decides which branch's crews «تعيين طاقم
   التسليم», the shipment form and «توزيع المحصنات» offer and accept, and whether the reads that
   name no branch answer the whole company (organization-wide only). Count too: the live CIT rows of
   today and later days filed under no branch (`branchId: null`, G-2) — only an organization-wide
   holder picks them now (CP-8); the captains with no HR branch on such rows; and who places
   محصنات on «توزيع المحصنات» without `operationsCrew.view` (G-25).
5. **Fleet's roster for ATM vans.** Does «تعيين السيارات» save rows for ATM vans? Those vans open as ATM
   rows (D8); without them the ATM board starts with its free-car list only.
6. **Day size (K-9).** Over the last 90 days: the largest number of live CIT crew rows on one day, of
   van-less rows on one day, and of active cars.
7. **The marks (§20; §18's job-title check is gone with its rule).** Count, per branch, the people of
   «كشف الأطقم» ticked «قائد», «أخصائي» or both, and those ticked neither (they leave the board's pools
   until ticked; anybody already on a row stays there); and the ATM people of each branch with and
   without a role on «القادة والأخصائيون». Give the counts to the owner before the deploy, so the marks
   are set before the boards are used (§13.2 item 6).
8. **The crew's job titles (§21).** Before the titles are ticked: §21.10's three counts.
9. **The standing crew (§22).** None needed: its two collections are new and empty, and no existing
   row changes meaning (§22.13).

### 13.2 Deploy, in order

1. **One pull request.** S0–S7 are commits of one pull request, merged once: a merge to `develop`
   deploys staging (`docs/09-guides/development-workflow.md:58`), and the release pull request takes it
   to production. A CIT tab opened before the deploy keeps saving (§7.2). Kept as one pull request,
   not two (§2.4): the owner asked for both boards now and to merge when CI is green (§3.1); a revert
   of the squash commit is the rollback; a CIT-only rollback, if ever needed, is a targeted revert
   pull request of the CIT hunks. It is not a revert of the S2–S3 files: they share files with S0, S1
   and S4–S7 (§15, "Files more than one slice edits"), and the squash merge leaves no S2 or S3 commit
   on `develop` to revert (`docs/09-guides/development-workflow.md:45`).
2. **Boot:** `migrateCrewRowBranches` fills `branchId` on the existing CIT rows (§7.4) and logs how many
   it filed and how many it left unattributed.
3. **Indexes:** `node apps/api/dist/sync-indexes.cli.js` (report), then `--apply` (or
   `INDEX_SYNC_MODE=apply`, `sync-indexes.cli.ts:1-8`): `operations_sectors.ux_name`,
   `ux_date_vehicle_slot`, `ix_branch_date`, `ix_date`, `ux_branch_date`, `ux_employee`. The boot steps
   build them too (§11.4). New collections: no duplicates possible.
4. **Grants:** super-admin gets `atmCrew.view` / `atmCrew.plan` at boot (`atm.seed.ts:30-41`). An
   administrator grants them to the ATM desks' roles — `view` to whoever reads the board, `plan` to
   whoever plans it and sets roles — at branch scope for a branch desk, organization for HQ; never `own`
   (it reads nothing, R-2). Grant `plan` at branch or organization scope only: a department-,
   section- or own-scoped `atmCrew.plan` plans no branch, because `keyReachesBranch` asks for the
   whole branch (`keyCoversUnit`, `shared/types/index.ts:157-181, 205-209`), whereas the same grant
   shape on CIT plans its holder's home branch (`cashCrewPlansInBranch`, K-3; re-run Z6).
   `operationsCatalog.manage` (existing) maintains «القطاعات». CIT grants are
   unchanged; their scopes now matter (§13.1 item 4).
5. **Settings:** nothing new (since §21, one — item 9). On `/atm/settings`, the existing card «موظفو الصراف الآلي — قائمة القائد»
   now also chooses the ATM board's and «القادة والأخصائيون»'s people, each in their branch (R-5). Leave
   the name rule if each branch's ATM department is named «الصراف الآلي»; if departments are ticked,
   tick each branch's copy — a branch whose copy is not ticked has no crew, and its board says so
   (K-10). The card shows how many people the list offers.
6. **Data prerequisites:** Fleet: every ATM van's «التشغيل» names an item read as ATM, its branch is
   right, and it is `active`; every cash van's item is read as cash (or the setting names it).
   «القطاعات»: entered on «البيانات المرجعية» (no seed). **Roles, before the boards are used (§20):**
   mark each person «قائد», «أخصائي» or both on «كشف الأطقم» (cash transfer), and set each ATM person
   «قائد» or «أخصائي» on «القادة والأخصائيون» (ATM) — until then a person is in neither pool of his
   board, and the saves refuse him newly placed (K-8, intended since §20). «كشف الأطقم» shows each
   person's ticks, «القادة والأخصائيون» its «لم يُحدَّد» count; a pool empty for want of marks says so
   with a link to its screen. No job title is asked of anybody. *(§18 said here that every crew member
   must hold one of the owner's seven job titles and that the ATM roles came from them; §20 replaced
   it.)*
7. **Checks on staging:** the ATM board at the four text sizes, bold, both themes, three widths
   (§10.15); the CIT bar at 1280 px with the selector (K-6); the branched CIT board's response time
   against the unbranched one (K-9); and (§17) the three crew-picking screens as a branch desk and as
   an organization-wide one — «الفرع» on each, a branch change, a crew saved from another branch, and
   the shipment form still fitting a laptop screen with its one more box.
8. **Rollback:** revert the merge and redeploy. The old code ignores what the new code wrote:
   `branchId` on CIT rows is not in its schema, and the three ATM collections and `operations_sectors`
   have no reader; the ATM card's setting is the one it always was. The old permission sync deletes the `atmCrew.*`
   keys (`platform/rbac/rbac.service.ts:627`), so the two ATM navigation rows the new seed added reach
   nobody; a lasting rollback retires them (`retireApplications`, `apps/api/src/seed-navigation.ts:1733`).
9. **§21 (S13):** deploy, then tick the titles on «طاقم الصراف الآلي — الوظائف» and set the reserves on
   «القادة والأخصائيون» (§21.10); its rollback is §21.10's.
10. **§22 (S14):** deploy (the two indexes report missing, and boot builds them), then **reload every
    open board tab** before the first standing save; on staging, time an unsaved day's read against a
    saved day's (K-13); no grant; then fill the standing crew per branch on «الطاقم الثابت للصراف
    الآلي», after §21's titles and roles (§22.13); its rollback is §22.13's.

### 13.3 CHANGELOG and documents

`CHANGELOG.md` `[Unreleased]` (`CHANGELOG.md:10-12`). **The rule:** an entry is written in the commit
that makes it true for a user, so the mapping is S0 → the first entry, S1 → the second, **S3** → the
two CIT entries (the board a user sees changes only when S3 lands; S2's API changes are announced
with it), **S7** → the ATM entry (the last ATM commit), **S8** → one more CIT entry under «Fixed», right after
the CIT fix (§16), which also amends that fix's words on ATM, **S9** → one CIT entry under «Changed»,
right after the board's (§17), **S10** → one entry under «Changed» (§18), which also amends the ATM
entry's words on the leaders' pool, **S11** → one entry under «Changed» (§19), which also amends the
S9 entry's words on where its screens open, and the S10 entry's on the settings' words (§18.5),
**S12** → the S10 entry REPLACED by the final behaviour (§20: the roles set by hand; the day box's words
kept), which amends the ATM entry's words on the leaders' pool again; the S11 entry kept; **S13** → one
entry under «Changed» (§21.10); **S14** → one entry under «Added», in S14.7 (§22.13). S2, S4, S5
and S6 add no entry, and their file lists name no `CHANGELOG.md` (§15).

> **Changed** — `branchChoices` (shared): what a one-branch page offers, with each board's plan rule
> passed in. Fleet's `vehicle-kinds.ts`: the one active-vehicle walker and facts reader. The ATM
> department-name test, the attendance decision and the uncoded-car helpers move to `@ecms/contracts`,
> re-exported where they were. (S0)
>
> **Added** — «القطاعات», a new list on «البيانات المرجعية», its last tab (`/operations/sectors`,
> `operations_sectors`), read by the ATM crew board. Run `db:sync-indexes`. (S1)
>
> **Changed** — «لوحة التشغيلة» shows one branch at a time, chosen in «الفرع»; a branch desk sees only
> its branches. Every crew row is filed under a branch (back-filled at boot from its van, else its first
> crew member). The two dialogs that read the board, and every screen after it, still read the whole
> day. (S3)
>
> **Fixed** — «لوحة التشغيلة» offered every car and every crew department's staff: it now offers only
> cash vans (Fleet's «التشغيل»: the setting when set, else Fleet's own classification) and only the
> branch's staff of the departments ticked on «إدارات العمليات» — or, with none ticked, never anyone
> in a department named for ATM; a row already saved on another car stays, marked. (S3; its ATM
> words amended by S8)
>
> **Fixed** — the cash-transfer crew screens could still show ATM's vans and people: on «لوحة
> التشغيلة», «الطاقم الثابت» and «كشف الأطقم» no ATM van (Fleet's ATM «التشغيل», even named by the
> cash setting) and nobody of ATM's staff list (the ATM board's people, even ticked on «إدارات
> العمليات») is listed, offered or accepted; «إضافة سيارة» still offers every other vehicle. (S8)
>
> **Changed** — the three cash-transfer screens that pick a crew («تعيين طاقم التسليم», the shipment
> form, «توزيع المحصنات») show one branch's crews, chosen in «الفرع» as on «لوحة التشغيلة»; their
> saves refuse a crew outside the account's crew reach; the crew board's read that names no branch
> answers an account without company-wide access only its own branches' crews. (S9)
>
> **Changed** — the crew roles are set by hand, and no job title decides anything: the two boards'
> pools hold only those marked «قائد» or «أخصائي» on «كشف الأطقم» (cash transfer) or set on «القادة
> والأخصائيون» (ATM); somebody unmarked is in neither pool until marked, and the saves refuse him newly
> placed; neither bar writes «يوم التشغيلة» beside the date. (S10, replaced by S12)
>
> **Changed** — the crew screens open with their branch's data at once: «لوحة التشغيلة», «لوحة تشغيلة
> الصراف الآلي», «القادة والأخصائيون» and the three crew-picking screens open on the top bar's branch
> when it is offered, else the account's own branch when it is offered, else the first «الفرع» lists;
> «الفرع» stays to switch. (S11)
>
> **Added** — «لوحة تشغيلة الصراف الآلي» (`/atm/crew-board`): one branch and one day; only ATM vans and
> only ATM staff — the people of «موظفو الصراف الآلي — قائمة القائد», the same list the leader pickers
> offer; «القطاع» before «الاتجاه»; no notes; each van opens as its morning row and «+» adds its
> evening row under it, or a row works «صباحي ومسائي»; one person per slot — a specialist may lead, a
> leader may not take a specialist's slot; the pools keep their search only. «القادة والأخصائيون»
> (`/atm/crew-roles`). New keys `atmCrew.view` / `atmCrew.plan` (super-admin only); collections
> `atm_crew_assignments`, `atm_crew_days`, `atm_crew_roles`; run `db:sync-indexes`. (S7, for S4–S7)

Documents (in the slice that makes the change true):
- `docs/12-planning/atm-operations-port.md`: a section «6h. The crew board and its roles (2026-12-01)»
  after §6g (`:865-897`), in the §6e style (`:789-829`): the owner's words, where people and vans come
  from (the leader list's departments, R-5), who reads and writes what, the board's rules, the roles
  screen, and what was not carried (§1.4). (S7)
- `docs/12-planning/fleet-module-design.md` §9.4: one line naming `vehicles/vehicle-kinds.ts`. (S0)
- `docs/12-planning/cross-module-dependency-audit.md` §1.1: the rows of §2.3 (S0 for Operations →
  Fleet's new file; S4 for ATM → Fleet and ATM → Operations).

---

## 14. Risks, gaps and owner questions

### 14.1 Risks

| # | Risk | Mitigation |
|---|---|---|
| K-1 | **The production classification is unknown, and Fleet's rule is a substring test.** If the setting is empty and no «التشغيل» item contains «نقل» / cash, every CIT board shows no van; if none contains «ATM», every ATM board does. An item such as «نقل موظفين» reads as cash and its vans reach the CIT board. | The zero-van notices (DC-14, §10.8); the deploy gate of §13.1 item 1; the over-inclusion cases of §5.1; the Fleet dashboard's counts use the same rule and preview the result. |
| K-2 | Vans with `operationId: null`, or Fleet `branchId: null`, leave both boards' free-car lists. | Intended by C1, A4 and D1. Count them before deploy (G-1). |
| K-3 | CIT grants at `department`, `section` or `own` change from "the whole company" to the home branch — and, for a delegate, the branches their department copies sit in (`cashCrewPlansInBranch`, R-2). ATM's keys are new and follow the shared write rule, so no ATM grant changes meaning. | Check production scopes before deploy (§13.1 item 4, G-7). |
| K-4 | A large spec update: 35 `POST /operations/crew-board` call sites across 4 API specs need a branch and cash fixtures, plus the web head spec's render helper (App. C). | Shared helpers in each spec; the unbranched reads keep their assertions. |
| K-5 | Legacy cross-branch crews at deploy: today's and tomorrow's rows staffed across branches. | `seated` names them; moving them is refused with `OTHER_BRANCH`; Q11 answers 409 for a cross-branch race. |
| K-6 | The CIT bar grows by one control; it fits one line from 1280 px today (`crew-board-head.spec.tsx:199-212`). | The selector is `sm:w-36`; with one branch it is a disabled label; the head spec rechecks the widths. **As built (S3):** the six boxes fit at 1280 (1032px of 1134), the count «المعروض N من M» beside them does not (214px more), so below 1536 it stands at the end of the totals' line (§10.2.1). |
| K-7 | The ATM board under `AtmDisplayScope` at 125–140 % text (§10.15). | The staging check (§13.2 item 7, G-15). |
| K-8 | The ATM leaders' pool is empty until roles are set (no row = specialist, D7). §18 (JT-7) closed it with the job title's role; **since §20 it is the intended behaviour, on both boards:** a board waits for the marks — nobody unmarked is in either pool until his role is set on «كشف الأطقم» or «القادة والأخصائيون» (RM-2, RM-5). | The roles screen's «لم يُحدَّد» count and its line; the pools' hints with their links (RM-8); the release note and §13.2 item 6 say to set the roles first (§14.5). |
| K-9 | **Performance.** Sizes: CIT live van rows per day ≤ active cars (`ux_day_vehicle`: one live row per van and day), plus van-less rows, which no index bounds (the 500-row cap is per save); "a fleet is a few hundred cars" (`operations/fleet-boundary.ts:33`), walked a page of `MAX_PAGE_SIZE` at a time. ATM: at most two rows per ATM van per day (`ux_date_vehicle_slot`) plus van-less rows. A branched CIT read adds one cash-ids read and, on an install with no CIT crew department ticked, one department-names read, each once per request; the back-fill removes attribution reads. An organization-wide desk refetches board and pool on any branch's save, as today. | Memoize the cash ids and the department sets per request (§5.2, §5.4, §5.5); the day-size count (§13.1 item 6); target: the branched board within the unbranched board's time plus those two reads, measured on staging (§13.2 item 7). |
| K-10 | **ATM departments ticked, a branch's copy not ticked:** the leader list's setting is read raw (R-5), so a branch whose ATM department copy is not ticked gets an empty ATM board and roles screen. | The notice `atm.crew.roster.emptyBranch` names the card «موظفو الصراف الآلي — قائمة القائد» and links `/atm/settings` (§10.8); §13.1 item 3; §13.2 item 5. With none ticked, the name rule covers every branch. |
| K-11 | **History is attributed at back-fill time:** a past CIT row is filed under its van's Fleet branch (else its first member's HR branch) as of the deploy, not as of its day, so a van moved between branches files its old rows under its new branch. | Past days are read-only records and nothing downstream reads `branchId`; the back-fill logs its counts (§13.2 item 2). Accepted. |
| K-12 | **Security — the unbranched reads.** Any `operationsCrew.view` holder, branch-scoped included, read every branch's crews by leaving out `branchId`: the board, and the pool with each member's phone and branch (`crew-requirements.service.ts:311-312`; `crew.routes.ts:30-53`). Today's exposure, kept because D2 left the two dialogs and four screens that read them unchanged. | **Closed by §17 for the board (2026-12-02):** without `branchId` only an organization-wide holder reads the whole company's board; anyone else his readable branches (CP-10), and the three screens' saves check the reach (CP-8). **Open for the pool:** `/directory` and `/attendance` without `branchId` still answer every branch's people, with phone and branch, to any holder (CP-11) — the screens that read them were not in the owner's question; §14.3 question 15. What else still reaches every branch's crews: G-25, G-26. |
| K-13 | **§22 (S14) — the read of an unsaved ATM day.** Every read of a day the branch never saved computes the standing crew's projection: four reads more than a saved day's, and one direction resolver; every standing save signals the branch with no date, so every open board of the branch refetches (§22.6.4). | The facts are read once per request and passed to a pure projection; a branch with no standing row stops after two indexed reads, the heads and the standing rows (as built, §22.17); timed on staging against a saved day (§22.13 deploy step 2, §13.2 item 10). |
| K-14 | **§22 (S14) — read to save.** The save accepts the projection as of the read; a fact it checks that changes in between refuses the save as for any draft, and Fleet's and HR's changes reach no open board (G-37) (§22.6.4). | The refusal lands on its row and box in the save's words; day, role and standing saves signal the branch and an untouched draft takes a fresh projection (SC-16); a reload re-reads every fact. |

### 14.2 Gaps

| # | Gap | What this design does until answered | Who decides |
|---|---|---|---|
| G-1 | How many active cars have no «التشغيل», or no Fleet branch? They are on no board. | Left out; the zero-van notices cover a branch with none. | Data check, then owner |
| G-2 | A CIT row with no van and nobody on it has no branch the back-fill can find. | Shown only to organization-wide holders, tagged «بلا فرع»; a save files it (DC-6). | Owner |
| G-3 | «بدون سيارة (n)» on CIT numbers the whole day, so branch A's first such row may read «(3)». | Day-wide, so the board, secured distribution and the day board agree (DC-11). | Owner |
| G-4 | **Closed for the board (2026-12-02, §17); open for the pool.** The unbranched reads: the two downstream dialogs (shipment form, «تعيين طاقم التسليم») read every branch's crews through `GET /operations/crew-board`, and `GET /operations/crew-board/directory` answered every branch's people with phone and branch to its four screens (K-12). | The owner: «يتقسموا بالفرع في نفس الشغل ده». The three screens read one branch's crews in «الفرع», their saves check the reach, and the unbranched board answers the whole company only to an organization-wide holder (CP-1–CP-12). `/directory` and `/attendance` without `branchId` are unchanged (CP-11): narrowing them is §14.3 question 15. | Owner (the pool) |
| G-5 | Branch-scoped CIT desks get no live update: the audit chokepoint forwards no branch (`audit.service.ts:180-186`). | Unchanged; they refetch. A platform change forwarding `branchId` would fix every module at once; F-5 is the CIT-only fix. | Platform follow-up |
| G-6 | Neither board's Excel file name names the branch: two branches' exports of one day share a name (R-11). | Unchanged (not asked). | Owner |
| G-7 | Which scopes production grants for `operationsCrew.view` / `.plan`. | The X-3 rule. | Data check |
| G-8 | A van whose Fleet branch changes after a CIT row was saved stays on its old branch's board that day; the new branch sees it as taken. | Unchanged per row (DC-7). | Owner |
| G-9 | A person held on another branch's CIT row is left out of this branch's pool. For people away, the owner asked for "listed last, faded" («يظهر تحت الكل … باللون الباهت», `crew-requirements.service.ts:81-82`). | Left out (DC-10). Listing them faded with «في فرع آخر» is a follow-up. | Owner |
| G-10 | Fleet's name rule tests «نقل» before «ATM» (`dashboard-kinds.ts:30-31`): an item named «نقل ATM» counts as cash. No ATM setting overrides it (D8 asked for none). | The name rule; §13.1 item 1 lists the items. | Owner |
| G-11 | Does the sector narrow the direction list (sector → areas)? | **Answered 2026-12-22: yes.** «الاتجاه» is one of the sector's lines ([atm-crew-lists.md](atm-crew-lists.md) L-2, L-4). | Closed |
| G-12 | «النوع» on ATM uses Operations' «أنواع التشغيل», whose list includes CIT-only types («محصنة», «مسائي») — the latter now overlaps the evening row. | The whole list, as D5 says. | Owner |
| G-13 | «الطاقم الثابت» for ATM (D11: not in v1). **Reopened by the owner and decided** (2026-12-08, ST-req…ST-alone; 2026-12-09, ST-past, ST-off, ST-colour): like Fleet's, a page of its own, shown by itself on every day not yet saved (§22, SC-1). | **Closed:** built in §22 (S14; as built, §22.17). | Decided by the owner (§3.1, §22.1) |
| G-14 | Does anything downstream read the ATM plan (Control's free-text route leader, `atm-settlements.ts:1453-1464`; the maintenance leader pickers)? | Nothing reads it — *since §25 (2026-12-23) each crew member reads their own row of a day gone out; Control and the leader pickers still do not*. | Owner |
| G-15 | A text size or width at which the ATM board's layout breaks (§10.15). | Found by the staging check. | Manual check |
| G-16 | The `operationsCatalog.manage` label still says «إدارة البنوك والفروع والعملات» (`operations.module.ts:59-62`). | Unchanged. | Housekeeping |
| G-17 | Should «القطاع» be required on a crewed row, or a sector filter be added to the bar? Not asked. | Optional; no filter. | Owner |
| G-18 | The same person on a CIT row and an ATM row of the same day: neither board checks the other (R-12). | New seats are disjoint while the two boards' departments do not overlap (R-12, §13.1 item 3); a CIT seat held from before (before this work, or before HR moved the person into an ATM department) can double-book. Not built. **Since S8 (§16):** CIT refuses ATM's own staff list on every install, so new seats are disjoint by construction; only a seat held from before could double-book (S8-7; the owner: none exists). | Owner |
| G-19 | Retired in revision 3 (Review log): the CIT board no longer reads ATM's departments (DC-17), so a tick on the ATM card cannot take anyone off a CIT board. **History since S8 (§16, S8-4):** the CIT screens read ATM's departments again, by the owner's request — through `platform/settings` by the contracts key, `isSettingDeclared` first, no exception probe — and a tick on the ATM card now does take its people off every CIT screen: that is what he asked for, not a gap. | — | — |
| G-20 | ATM's cross-branch person check (DA-18) is a read inside the save's transaction; two branches' concurrent saves each pass it. | Best-effort: a new seat is offered only to the board's own people and a linked source's rows are read on the target's board, so a clash needs a seat kept from before — kept across an HR move (DA-14), or filed under a branch while a link pointed elsewhere (a link removed or re-pointed since). A per-date claims collection unique on (date, employee, shift) would guard it; not built. As built (S4, §8.10): the cross-branch van check keys on the van slot as `ux_date_vehicle_slot` does, so another branch's «صباحي ومسائي» row and an evening row on one van are not refused across branches (one plan refuses them). | Owner |
| G-21 | The branch move «نقل البيانات» (`ATM_BRANCH_MOVE_COLLECTIONS`, `packages/contracts/src/modules/atm-settings.ts:313-331`, 17 collections pinned at `atm-settings.spec.ts:356-357`) does not carry `atm_crew_assignments` or `atm_crew_days`, and its preview does not count crew rows. | The rows stay readable on the target's board through `branchesFiledAs` (§8.6), and a save of the target's board keeps them filed where they are: only a new row is filed under the target (§8.7; re-run Z2). The move is the one way filed rows change branch, as everywhere in ATM (`atm/branch-links/link-context.ts:10-21`). Adding the crew collections to the move, with blockers for a clash on (date, van, slot) or on the day head, is F-6. | Follow-up |
| G-22 | **Closed (code review 2026-12-02).** «حضور الطاقم» read the company pool, which may hold ATM's staff. The owner's S8 words cover every cash-transfer screen («ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm»), so it now reads the crew list without ATM's staff, as «كشف الأطقم» does (§16.3). | `attendance()` → `directory(day)`, which since the same review never holds ATM's staff (S8-8). | — |
| G-24 | «والعكس» after a reclassification (code review 2026-12-02): a van Fleet moves from an ATM «التشغيل» to a cash one, or a person HR moves out of ATM's staff list, while an ATM row of a day holds it stays on that row — shown with DA-14's mark, kept by the save — and the CIT board of that day now lists and accepts the same van or person (cash, of the branch, not ATM). Neither board reads the other's rows, so both can crew it that day. CIT's S8-7 keeps a held van or person that has since become ATM the same way. | Unchanged; DA-14 stands (§12.4 case 17, `crew-people.spec.ts`). Two paths, neither chosen: (a) mirror S8-7 on ATM — leave off the board a held van Fleet now runs under a non-ATM «التشغيل» and a seated person no longer on ATM's list, keep such rows out of the save's deletes, and carry a hidden holder over on the save; this hides the van or person but does not stop the double booking, and keeps rows nobody sees; (b) a cross-board guard — a contracts-level port (Operations imports no ATM code, §2.3) through which the CIT lists and saves leave out, or refuse with their own code, a van or person a live ATM row holds that day, and the reverse. Not guessed: it changes DA-14 and what the owner was told in §16.1 item 4. | Owner |
| G-23 | A person in a retired department named for ATM is ATM's on neither side (S8-5). | Counted before the deploy (§13.1 item 3; §16.8). | Data check, then owner |
| G-25 | §17: a reader without `operationsCrew.view` who places محصنات on «توزيع المحصنات» sees every branch's vans, and the three crew-picking saves do not ask him the reach (§17.7). | Unchanged for him (CP-7). | Owner |
| G-26 | §17: `GET /operations/secured/distribution` without a branch («تسليم المحصنات»'s read, and any reader of the vault's), `GET /operations/assignments/route` and `GET /operations/standing-crew`, and the saves `POST /operations/assignments/shipments/:id/assign-pickup` and `PUT /operations/assignments/order`, still reach every branch's crews (§17.7). | Unchanged (CP-12, F-1); «توزيع المحصنات» reads its branch on the server (CP-3). | Owner |

*G-27…G-35 are recorded in §18.8, §20.8 and §21.12, and G-36…G-41 in §22.14 (G-36 decided by the
owner on 2026-12-09; G-41 from the code review of §22, closed on the standing page by its second code
review, 2026-12-13). G-42 is in §25.5 and G-43 in §26.4.*

### 14.3 Questions for the owner (one batch)

1. **G-4** — Should «تعيين طاقم التسليم» and the shipment form offer only the branch's crews, and the
   crew pool only the branch's people, or keep the whole day as today? (Today any `operationsCrew.view`
   holder, a branch desk included, reads every branch's crews and pool by leaving out `branchId`, K-12;
   the code review of 2026-12-02 left it so, as this question's to answer. The pool holds nobody of
   ATM's staff list either way, §16.3.) **Answered 2026-12-02** (asked as «تحبهم يتقسموا بالفرع زي
   اللوحة؟», with «توزيع المحصنات»): «يتقسموا بالفرع في نفس الشغل ده» — built, §17.
2. **G-3** — On the CIT board, should «بدون سيارة (n)» keep the day-wide number (as secured distribution
   and the day board print it), or restart at 1 in each branch?
3. **G-2** — An old CIT row with no van and nobody on it: is it right that only HQ sees it, until a
   save files it under a branch?
4. **G-9** — A person already on another branch's CIT row: hide them from this branch's pool (as now),
   or show them faded with «في فرع آخر»?
5. **G-8** — A van moved to another branch in Fleet after its CIT row was saved: keep it on the old
   branch for that day (as now)?
6. **G-6** — Should the Excel file of each board carry the branch's name?
7. **G-10** — Is any Fleet «التشغيل» item named with both «نقل» and «ATM»? If so, which board should
   its vans go to?
8. **G-12** — Should the ATM board's «النوع» list leave out the CIT-only types («محصنة», «مسائي»)?
9. **G-11 / G-17** — Should a sector narrow the directions offered, be required on a crewed row, or be
   a filter on the bar? **The first, answered 2026-12-22: yes** (G-11).
10. **G-14** — Should ATM Control's crew lines or the maintenance leader pickers read the ATM crew
    board's leaders?
11. **G-18 / G-20** — Must the system stop the same person being on a CIT row and an ATM row on the same
    day, or on two branches' ATM boards in the same shift?
11b. **G-24** — When Fleet reclassifies a van, or HR moves a person, out of ATM after an ATM row of the
    day holds them: should the ATM board stop showing that row's van or person (path (a)), or should
    both boards refuse a van or person the other board holds that day (path (b))?
12. **F-5** — Should CIT branch desks get live updates as the ATM desks will?
13. **R-5 (not blocking; the default is applied)** — «هل الموظفين اللي بيظهروا في قائمة القائد في
    الصيانة هما نفسهم اللي يظهروا في لوحة طواقم الـATM؟» (Are the employees the maintenance leader
    list offers the same people the ATM crew board should offer?) **Default: yes** — one setting,
    `atm.maintenanceLeaderDepartmentIds`, feeds both (§8.4). If no, a second setting is a later,
    separate change.
14. **G-25 / G-26** (§17.7) — Should «توزيع المحصنات» need the crews permission to place a محصنة,
    now that its vans are split by branch for those who hold it? And should «تسليم المحصنات»'s read,
    the unused pickup-assign endpoint, the unused captain's-route read and stop reorder
    (`GET /operations/assignments/route`, `PUT /operations/assignments/order`, which take any
    captain by his id) and «الطاقم الثابت»'s rows be split by branch too?
15. **K-12 / G-4, the pool** (§17, CP-11) — The crew pool and «حضور الطاقم» read without a branch
    (`GET /operations/crew-board/directory`, `/attendance`) still answer every branch's people, with
    phone and branch, to any holder of the crews permission. Narrowing them to the account's branches
    would change five screens the question of §17.1 did not name: «كشف الأطقم» would list only his
    branches' people (its flag write stays company-wide, D2) — part of F-1; «الطاقم الثابت»'s people
    picker would offer only his branches' people and a seat held by another branch's person would
    read «شخص غير معروف»; «إدارات العمليات»'s count would count only his branches' people; «حضور
    الطاقم» would list and count only his branches' people — F-3; «تسليم المحصنات»'s captain card
    would name only his branches' captains. Split them too, or keep them company-wide? Built only on
    an explicit yes.
16. **G-30** (§21) — In the list «القائد» opens, should the reserves come last, after the specialists
    (as designed: «فى الاخر خالص»), or right after the leaders?
17. **G-33** (§21) — The reserves' colour is drawn wherever the ATM board draws a reserve — seated
    too, not only in the leaders' pool. Is that what you want?
18. **G-35** (the code review of §21) — You will send cash transfer's own leader and specialist job
    titles («هبقى ابعتهملك»). Until then, a holder of a ticked ATM title whose department is a
    cash-transfer one is offered on the ATM board and on the cash-transfer crew screens alike.
19. **G-36** (§22.15) — A past day nobody saved: show the standing crew, marked, read-only? **Answered
    2026-12-09:** «الطاقم الثابت بعلامة» — the default (ST-past, SC-10).
20. **SC-12** (§22.15) — A van in the workshop that Fleet still rosters that day: withdraw its standing
    crew that day (Fleet's rule), or keep it? **Default applied:** withdraw the crew, keep the row's
    sector, direction, time, type and colour (§22.6.2 row 3).
21. **SC-11** (§22.15) — A van with a standing crew that Fleet did not roster that day: bring it onto
    the board with its crew? **Answered 2026-12-09:** «تظهر بطاقمها» — the default, unless the
    workshop holds it (ST-off).
22. **SC-3** (§22.15) — The colour picked by hand on each row: kept with the standing crew? **Answered
    2026-12-09** (asked again after the board's revision 4): «يحفظ اللون كمان» — kept, on every row,
    evening rows too (ST-colour).

Data checks before the owner sees counts: G-1, G-7 (§13.1).

### 14.4 Follow-ups (recorded, not in this work)

- **F-1.** Split «الطاقم الثابت» and «كشف الأطقم» per branch (D2).
- **F-2.** Apply D3's cash rule to the standing crew's «إضافة سيارة» list (`standing-crew.service.ts:207-216`).
  S8 (§16, S8-9) takes the ATM vans out of it only; the cash-only list is still this follow-up.
- **F-3.** Narrow the CIT attendance page per branch.
- **F-4.** Warn on «إدارات العمليات» when a ticked department is named for ATM
  (`isAtmDepartmentName`): the configured path is not narrowed (DC-17). Since S8 (§16) such a tick
  adds nobody (ATM's list is subtracted), and the page's count says so; the warning stays a follow-up.
- **F-6.** Carry `atm_crew_assignments` and `atm_crew_days` in the branch move «نقل البيانات», and
  count them in its preview (G-21).
- **F-5.** A CIT branch signal (`operations.crewBoard`, the `atm.crewBoard` pattern) so branch desks
  get live updates (R-7).

### 14.5 To say to the owner with the release

Not carried in v1 on the ATM board: the list of §1.4 (colours stay editable on «البيانات المرجعية» →
«أنواع التشغيل»); «الطاقم الثابت» left that list with §22 (S14, built), and is said with its release
in §22.13's words. The Excel has a «الوردية» column. The ATM board's pools hold only the people set on
«القادة والأخصائيون» — the leaders' pool the leaders, the specialists' the specialists — so set the
roles there before the board is used (§20; §18's job-title roles are gone). The ATM board draws its
people from «موظفو الصراف الآلي — قائمة القائد», the same
people the leader pickers offer (question 13 of §14.3). On the CIT board, a desk planning more than
one branch now picks the branch in «الفرع» (since §19 the board opens on one at once); rows saved before on a non-cash van stay, marked, until
cleared. S8 (§16): no cash-transfer crew screen shows an ATM van or anyone of ATM's staff list, and
the ATM board shows nothing of cash transfer; «الطاقم الثابت» and «كشف الأطقم» are still not split by
branch (F-1); «حضور الطاقم», «تعيين طاقم التسليم», the shipment form and «توزيع المحصنات» list nobody
of ATM's staff either (code review 2026-12-02; G-22 closed). A
van or person reclassified out of ATM while an ATM row of the day holds them is still shown there, and
the CIT board may take them too (G-24, a question). §17: «تعيين طاقم التسليم», the shipment form and
«توزيع المحصنات» show one branch's crews in «الفرع», as the board does, and their saves refuse
another branch's crew; a crew saved before from another branch is still named («من فرع آخر» on
«توزيع المحصنات»). «كشف الأطقم», «الطاقم الثابت», «إدارات العمليات», «حضور الطاقم» and «تسليم
المحصنات»'s captain card are unchanged, every branch's people as before (question 15 asks whether
to split them too). Someone placing محصنات without the crews permission still sees every van (G-25). §18: neither
board writes «يوم التشغيلة» beside the date. §20 (replacing §18's job titles): no job title decides
anything; on cash transfer «كشف الأطقم» lists everybody of the ticked departments, and the board and
«الطاقم الثابت» offer only those ticked «قائد» or «أخصائي» there; on ATM the board offers only those set
on «القادة والأخصائيون»; on both, somebody unmarked is in neither pool until marked and the saves
refuse him newly placed (anybody already on a row stays) — so mark the roles on both screens before
use. §19: both boards, «القادة والأخصائيون» and the three crew-picking
screens open with data at once — on the top bar's branch when it is offered, else the user's own
branch, else the first «الفرع» lists — and «الفرع» stays to switch among several; where a page opens
never widens what the user may read. §21 (built, S13): «القادة والأخصائيون» lists the holders of the job
titles ticked on «طاقم الصراف الآلي — الوظائف» (until any is ticked, as before); «احتياطي» is a third
role, listed last among the ATM board's leaders in a colour of its own, in «القائد» only; its colour
is drawn on a reserve's seat too (G-33). Tick the titles, then set the reserves. Cash transfer is
unchanged: until you send its titles, a holder of a ticked ATM title in a cash-transfer department
is offered on both crews (G-35). §22 (built, S14; said with its release): «الطاقم الثابت للصراف الآلي»
shows on «لوحة تشغيلة الصراف الآلي» by itself on every day not yet saved, with its row colours; a day
once saved no longer follows it, and there is no button to put it back (G-38 — *since §24.2 there is*); open board tabs are
reloaded after the release, before the standing crew is filled — the whole of §22.13's words.

---

## 15. Implementation slices, in order

**Gate.** The review is complete (Review log; `.claude/skills/design-review`): stages A–E and the one
re-run of the zoom-out and readiness stages. Revision 3 applies every verified finding, and no
finding is open. Implementation may start. The owner has approved the work («انطلق») and the merge
on green CI («كمّل، ولما الـ CI يخضر أدمجه», §3.1).

**S8** (§16) is a ninth commit, after S7 and the merge of `origin/main`: the owner's request after
S7. Its files, decisions and tests are in §16. **S9** (§17) follows the code review of 2026-12-02,
as two commits (the API, then the web, with the documents): the owner's answer to G-4. Its files,
decisions and tests are in §17. **S10** (§18) and **S11** (§19) follow the merge of PR #859, each the
owner's request of that day; their files, decisions and tests are in §18 and §19. **S12** (§20)
replaces S10 but its day box, the same day, as two commits (the contracts and the API, then the web)
and this text; its files, decisions and tests are in §20. **S13** (§21) follows the merge of PR #869,
the owner's request of 2026-12-08, as three commits (the titles setting, the reserve, the documents;
§21.10) — built; its files, decisions and tests are in §21, and what the build decided in §21.13.
**S14** (§22) follows the merge of PR #883, the owner's request of 2026-12-08 and his answers of
2026-12-09, as seven commits (S14.1–S14.7, §22.12) — built; its files, decisions and tests are in
§22, and what the build decided in §22.12's "As built" notes and §22.17.

The work ships as **one pull request** (§13.2 item 1): the slices are its commits, in this order, so
the history bisects on the pull request's branch before the merge. The merge squashes them into one
commit on `develop` (`docs/09-guides/development-workflow.md:45`), so after the merge there is
nothing left to bisect. Each commit passes the gates of §12.9 and leaves every existing spec green
except those its own list names (Appendix C gives each edit). Nothing deploys between commits.
CHANGELOG entries follow §13.3's mapping. Every slice uses one template — **Does / Files / Depends
on / Tested by** — and lists each file once, by its full repository path, "(new)" on every file that
does not exist at `20418203`; a spec "unedited by this commit" may still be edited by another slice.

### S0 — Shared prerequisites (no change to existing behaviour)

- **Does:** adds `branchChoices` to `shared/base` (§7.1); adds Fleet's `vehicle-kinds.ts` and makes
  Operations' two vehicle reads wrappers over it (§5.1); moves `isAtmDepartmentName` to contracts
  (§5.5), `attendanceBucket` / `crewAvailabilityFrom` and `uncodedOf` / `isUnidentified` /
  `NamedVehicle` to contracts (§8.3), each re-exported where it was.
- **Files:**
  - `apps/api/src/shared/base/branch-scope.ts`
  - `apps/api/src/shared/base/branch-choices.spec.ts` (new)
  - `apps/api/src/modules/fleet/vehicles/vehicle-kinds.ts` (new)
  - `apps/api/src/modules/fleet/vehicles/vehicle-kinds.spec.ts` (new)
  - `apps/api/src/modules/operations/fleet-boundary.ts`
  - `packages/contracts/src/modules/atm-departments.ts` (new)
  - `packages/contracts/src/index.ts`
  - `apps/api/src/modules/atm/leaders/leader-list.ts`
  - `packages/contracts/src/modules/operations.ts`
  - `apps/api/src/modules/operations/crew/crew-requirements.service.ts`
  - `packages/contracts/src/modules/operations-vehicle-codes.ts`
  - `apps/api/src/modules/operations/crew/uncoded-vehicles.ts`
  - `docs/12-planning/fleet-module-design.md` (§9.4)
  - `docs/12-planning/cross-module-dependency-audit.md` (§1.1, Operations → Fleet's new file: the
    existing `operations` → `fleet` row names it, since the edge and its boundary file are the same)
  - `CHANGELOG.md`
- **Depends on:** —
- **Tested by:** §12.2 rows S0 (`branch-choices.spec.ts`, `vehicle-kinds.spec.ts`); unedited by this
  commit and green: `apps/api/src/modules/atm/leaders/leader-list.spec.ts`,
  `apps/api/src/modules/operations/crew/attendance-bucket.spec.ts`,
  `apps/api/tests/integration/operations-crew-round32.spec.ts` (the uncoded cars) and
  `apps/api/tests/integration/operations-crew-plan.spec.ts` (the board and save, the only callers of
  the two wrapped vehicle reads, `crew.service.ts:293, 528`).

### S1 — «القطاعات» (D5)

- **Does:** the new catalog (§6): contracts, the API folder, the manifest (prefix, collection,
  `0.16.0`), the index line in the seed, the realtime topic with its web row (§11.3), the web tab,
  last (X-14).
- **Files:**
  - `packages/contracts/src/modules/operations.ts` (§6.1)
  - `packages/contracts/src/modules/operations-crew-plan.spec.ts` (the sector block, §12.1)
  - `apps/api/src/modules/operations/sectors/sector.model.ts` (new)
  - `apps/api/src/modules/operations/sectors/sector.repository.ts` (new)
  - `apps/api/src/modules/operations/sectors/sector.service.ts` (new)
  - `apps/api/src/modules/operations/sectors/sector.controller.ts` (new)
  - `apps/api/src/modules/operations/sectors/sector.routes.ts` (new)
  - `apps/api/src/modules/operations/sectors/sector-order.spec.ts` (new)
  - `apps/api/src/modules/operations/operations.mappers.ts` (`toSectorDto`)
  - `apps/api/src/modules/operations/operations.module.ts`
  - `apps/api/src/modules/operations/operations.module.spec.ts`
  - `apps/api/src/modules/operations/operations.seed.ts`
  - `apps/api/src/platform/realtime/realtime-registry.ts`
  - `apps/api/tests/integration/operations-sectors.spec.ts` (new)
  - `apps/web/src/modules/operations/pages/CatalogsPage.tsx`
  - `apps/web/src/modules/operations/components/CatalogDialogs.tsx`
  - `apps/web/src/modules/operations/components/CatalogKindCards.tsx`
  - `apps/web/src/modules/operations/lib/catalog-filters.ts`
  - `apps/web/src/modules/operations/api/operations-api.ts`
  - `apps/web/src/modules/operations/api/operations-queries.ts`
  - `apps/web/src/platform/realtime/invalidation-registry.ts` (`operations.sector`)
  - `apps/web/src/platform/localization/i18n.ts` (App. A.4, the catalog keys)
  - `apps/web/src/modules/operations/pages/catalogs-sectors.spec.tsx` (new)
  - `apps/web/src/modules/operations/pages/catalogs-page.spec.ts`
  - `apps/web/src/modules/operations/lib/catalog-filters.spec.ts` (`KINDS` gains `'sectors'` last, and the four `kindStep` cases that took `'shiftTypes'` as the last kind follow it: `:195`, `:201`, `:206` expect `'sectors'`; `:196` wraps from `'sectors'` to `'banks'`. App. C.3 gives each line)
  - `apps/web/src/modules/operations/pages/catalogs-layout.spec.tsx`
  - `apps/web/src/modules/operations/operations-i18n.spec.ts`
  - `CHANGELOG.md`
- **Depends on:** —
- **Tested by:** §12.4 cases 22–23; §12.2 row S1 (`sector-order.spec.ts`); §12.6; the sector block
  of §12.1; App. C.0, C.1 and C.3 rows S1; unedited by this commit and green:
  `apps/web/src/platform/realtime/realtime.spec.ts`,
  `apps/api/src/platform/realtime/realtime-registry.spec.ts` (it derives the topics from the
  source's literal pairs, §11.3).

### S2 — The CIT board per branch, cash only: contracts and API (D1–D4)

- **Does:** §7: the branched reads, the context, the plan rule, the cash and people rules, `branchId`
  on CIT rows and its boot back-fill, the save's additions, the new codes.
- **Files:**
  - `packages/contracts/src/modules/operations.ts` (§7.13)
  - `packages/contracts/src/modules/operations-crew-plan.spec.ts` (the plan helper, `:35-36`)
  - `packages/contracts/src/errors/index.ts` (the four CIT codes)
  - `apps/api/src/modules/operations/crew/crew-branch.ts` (new)
  - `apps/api/src/modules/operations/crew/crew-branch.spec.ts` (new)
  - `apps/api/src/modules/operations/crew/cash-vans.ts` (new)
  - `apps/api/src/modules/operations/crew/cash-vans.spec.ts` (new)
  - `apps/api/src/modules/operations/crew/crew-departments.ts` (`atmNamedDepartmentIds`)
  - `apps/api/src/modules/operations/crew/crew-departments.spec.ts` (new)
  - `apps/api/src/modules/operations/crew/crew-assignment.model.ts`
  - `apps/api/src/modules/operations/operations.migration.ts` (`migrateCrewRowBranches`)
  - `apps/api/src/modules/operations/crew/crew.service.ts`
  - `apps/api/src/modules/operations/crew/crew-requirements.service.ts`
  - `apps/api/src/modules/operations/crew/crew.controller.ts`
  - `apps/api/src/modules/operations/crew/crew.routes.ts`
  - `apps/api/tests/integration/operations-crew-branches.spec.ts` (new)
  - `apps/api/tests/integration/operations-crew-plan.spec.ts`
  - `apps/api/tests/integration/operations.spec.ts`
  - `apps/api/tests/integration/operations-distribution.spec.ts`
  - `apps/api/tests/integration/operations-crew-round32.spec.ts`
- **Depends on:** S0 (`branchChoices`; `vehicle-kinds.ts` through `operations/fleet-boundary.ts`;
  `isAtmDepartmentName` in contracts).
- **Tested by:** §12.3 cases 1–24; §12.2 rows S2 (`crew-departments.spec.ts`, `crew-branch.spec.ts`,
  `cash-vans.spec.ts`); App. C.0 and C.1 rows S2, with C.1's untouched list green.

### S3 — The CIT board per branch: web

- **Does:** §10.1–§10.2: the selector, the branched hooks and keys, the page's changes, the notices,
  the new refusal words.
- **Files:**
  - `apps/web/src/modules/operations/api/operations-api.ts`
  - `apps/web/src/modules/operations/api/operations-queries.ts`
  - `apps/web/src/modules/operations/lib/crew-branch.ts` (new)
  - `apps/web/src/modules/operations/lib/crew-branch.spec.ts` (new)
  - `apps/web/src/modules/operations/lib/crew-plan.ts`
  - `apps/web/src/modules/operations/lib/crew-plan.spec.ts` (the §12.5 cases; `:921` now expects `standingForDay(standingSources, poolMemberOf, { notInPool: 'leave' })`)
  - `apps/web/src/modules/operations/components/CrewCashNotice.tsx` (new)
  - `apps/web/src/modules/operations/pages/CrewBoardPage.tsx`
  - `apps/web/src/platform/localization/i18n.ts` (App. A.1)
  - `apps/web/src/shared/lib/errors.ts` (App. A.1, the four codes)
  - `apps/web/src/modules/operations/components/crew-board-head.spec.tsx`
  - `apps/web/src/modules/operations/components/crew-slot-picker.spec.tsx` (`:604` expects the same new `standingForDay` call; `:619-622` the branched pool line, App. C.2)
  - `apps/web/src/modules/operations/lib/crew-drag.spec.ts` (`:409-411` expects `if (seen !== null && seen.day !== null && sameBoard && !plan.isPending) {`, and one line more pins `const sameBoard = seen?.day === answeredDay && seen?.branch === answeredBranch;`)
  - `apps/web/src/modules/operations/components/crew-round32.spec.tsx` (`:324` expects `const canPlan = mayPlan && branchCanPlan && !isRecord;`; `:323` and `:327-328` stay as written)
  - `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts` (`CrewBoardPage` from EXCLUDED to COVERED as `['modules/operations/pages/CrewBoardPage.tsx', ['date']]`)
  - `apps/web/src/modules/operations/operations-i18n.spec.ts`
  - `CHANGELOG.md` (the two CIT entries)
- **Depends on:** S2 (the DTOs, codes and endpoints).
- **Tested by:** §12.5; App. C.2, with its untouched list green — among them
  `apps/web/src/modules/operations/lib/crew-vehicles.spec.ts`, whose van-cell regex the new tags
  keep to by going first on the second line (§7.10).
- **As built:** §10.2.1 — the build notes, and the one departure (the count «المعروض N من M» at the
  end of the totals' line below 1536px, K-6), with its extra pin edit in App. C.2. No file outside
  this list changed.

### S4 — The ATM board and roles: contracts and API (D6–D9, D11)

- **Does:** §8, §9.1 and §11: the pure rules and the wire, the two boundaries and their lint block,
  the three collections, the board, save, context and roles endpoints, the leader list's source made
  public, permissions, page, routes, navigation rows, realtime topics with their web rows, the
  workforce-reset classification.
- **Files:**
  - `packages/contracts/src/modules/atm-crew.ts` (new)
  - `packages/contracts/src/modules/atm-crew.spec.ts` (new)
  - `packages/contracts/src/index.ts`
  - `packages/contracts/src/errors/index.ts` (the ATM block, §8.8)
  - `apps/api/src/modules/atm/fleet-boundary.ts` (new)
  - `apps/api/src/modules/atm/operations-boundary.ts` (new)
  - `apps/api/src/modules/atm/operations-boundary.spec.ts` (new)
  - `eslint.config.js` (the new ATM lint block, §2.3)
  - `apps/api/src/modules/atm/atm-indexes.ts` (the comment and three models)
  - `apps/api/src/modules/atm/atm-indexes.spec.ts` (one case: `atm_crew_assignments`, `atm_crew_days` and `atm_crew_roles` listed with `rowsInLog: true`)
  - `apps/api/src/modules/atm/crew/crew-assignment.model.ts` (new)
  - `apps/api/src/modules/atm/crew/crew-day.model.ts` (new)
  - `apps/api/src/modules/atm/crew/crew-assignment.repository.ts` (new)
  - `apps/api/src/modules/atm/crew/crew-branch.ts` (new)
  - `apps/api/src/modules/atm/crew/crew-branch.spec.ts` (new)
  - `apps/api/src/modules/atm/crew/crew-people.ts` (new)
  - `apps/api/src/modules/atm/crew/crew-people.spec.ts` (new)
  - `apps/api/src/modules/atm/crew/crew-availability.ts` (new)
  - `apps/api/src/modules/atm/crew/crew-availability.spec.ts` (new)
  - `apps/api/src/modules/atm/crew/crew.service.ts` (new)
  - `apps/api/src/modules/atm/crew/crew-board.spec.ts` (new)
  - `apps/api/src/modules/atm/crew/crew.controller.ts` (new)
  - `apps/api/src/modules/atm/crew/crew.routes.ts` (new)
  - `apps/api/src/modules/atm/crew/crew-snapshot.ts` (new)
  - `apps/api/src/modules/atm/crew/crew-plan-checks.ts` (new)
  - `apps/api/src/modules/atm/crew/crew-plan-checks.spec.ts` (new)
  - `apps/api/src/modules/atm/crew/crew-signals.ts` (new)
  - `apps/api/src/modules/atm/crew-roles/crew-role.model.ts` (new)
  - `apps/api/src/modules/atm/crew-roles/crew-role.repository.ts` (new)
  - `apps/api/src/modules/atm/crew-roles/crew-roles.service.ts` (new)
  - `apps/api/src/modules/atm/crew-roles/crew-roles.controller.ts` (new)
  - `apps/api/src/modules/atm/crew-roles/crew-roles.routes.ts` (new)
  - `apps/api/src/modules/atm/leaders/leaders.service.ts` (`source()` public, §5.5)
  - `apps/api/src/modules/atm/atm.settings.ts` (the leader setting's description names the crew board, §8.4)
  - `apps/api/src/modules/atm/atm.module.ts`
  - `apps/api/src/modules/atm/atm.module.spec.ts`
  - `apps/api/src/platform/realtime/realtime-registry.ts`
  - `apps/web/src/platform/realtime/invalidation-registry.ts` (the three ATM rows, §11.3)
  - `apps/api/src/seed-navigation.ts`
  - `apps/api/src/seed-navigation.spec.ts`
  - `apps/api/tests/integration/auth-seed-login.spec.ts`
  - `apps/api/src/workforce-reset/targets.ts`
  - `apps/api/src/workforce-reset/targets.spec.ts`
  - `apps/api/tests/integration/atm-crew-board.spec.ts` (new)
  - `apps/api/tests/integration/atm-crew-roles.spec.ts` (new)
  - `docs/12-planning/cross-module-dependency-audit.md` (§1.1, ATM → Fleet and ATM → Operations)
- **Depends on:** S0 (`branchChoices`, `vehicle-kinds.ts`, `crewAvailabilityFrom` and `uncodedOf` in
  contracts), S1 (the sector repository, `toSectorDto`, `OperationsSectorDto`).
- **Tested by:** §12.4 cases 1–21; §12.1 (`atm-crew.spec.ts`); §12.2 rows S4; App. C.1 row S4;
  unedited by this commit and green: `apps/web/src/platform/realtime/realtime.spec.ts`,
  `apps/api/src/platform/realtime/realtime-registry.spec.ts` (literal pairs, §11.3),
  `apps/api/src/sync-indexes.models.spec.ts` (the deploy CLI's model loader, not the boot).
- **As built:** §8.10 — the build notes (signatures, the details the text left open, step 9 over the
  plan's end state, the role PUT's no-op). No file outside this list changed.

### S5 — Opt-in props on the shared crew pieces (no change to existing behaviour)

- **Does:** §10.4: P1–P6 and the `scopedKey` call sites, each defaulting to today's behaviour; the
  four `atm.crew.*` keys `ATM_WORDS` points to.
- **Files:**
  - `apps/web/src/modules/operations/components/CrewPlanPools.tsx`
  - `apps/web/src/modules/operations/components/CrewPlanSlot.tsx`
  - `apps/web/src/modules/operations/components/CrewSlotPicker.tsx`
  - `apps/web/src/modules/operations/components/crew-plan-scope.tsx`
  - `apps/web/src/modules/operations/components/CrewPlanMemberCard.tsx`
  - `apps/web/src/modules/operations/components/CrewSwapDialog.tsx`
  - `apps/web/src/modules/operations/lib/crew-swap.ts`
  - `apps/web/src/modules/operations/lib/crew-swap-window.ts` (as built: the window's `quick` and
    `press` actions carry the model, §10.4.1)
  - `apps/web/src/platform/localization/i18n.ts` (`atm.crew.columns.leader`, `atm.crew.pools.emptyLeaders`, `atm.crew.pools.emptySpecialists`, `atm.crew.viewOnly`; ar + en)
  - `apps/web/src/modules/atm/atm-i18n.spec.ts` (the `ATM_WORD_KEYS` case)
  - `apps/web/src/modules/operations/components/crew-plan-atm-props.spec.tsx` (new)
  - `apps/web/src/modules/operations/lib/crew-swap-model.spec.ts` (new)
- **Depends on:** —
- **Tested by:** §12.8; App. C.4's unedited list, green; `apps/web/src/modules/atm/atm-i18n.spec.ts`
  edited (the `ATM_WORD_KEYS` case).

### S6 — The ATM board: web

- **Does:** §10.3, §10.5–§10.12: the row model and its libraries, the page, its route and card, the
  API client, the catalog invalidations.
- **Files:**
  - `apps/web/src/modules/atm/lib/atm-crew-plan.ts` (new)
  - `apps/web/src/modules/atm/lib/atm-crew-plan.spec.ts` (new)
  - `apps/web/src/modules/atm/lib/atm-crew-drag.ts` (new)
  - `apps/web/src/modules/atm/lib/atm-crew-drag.spec.ts` (new)
  - `apps/web/src/modules/atm/lib/atm-crew-picker.ts` (new)
  - `apps/web/src/modules/atm/lib/atm-crew-picker.spec.ts` (new)
  - `apps/web/src/modules/atm/lib/atm-crew-export.ts` (new)
  - `apps/web/src/modules/atm/lib/atm-crew-export.spec.ts` (new)
  - `apps/web/src/modules/atm/components/crew/SectorPicker.tsx` (new)
  - `apps/web/src/modules/atm/components/crew/atm-crew-look.ts` (new)
  - `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx` (new)
  - `apps/web/src/modules/atm/atm-crew-board-page.spec.tsx` (new)
  - `apps/web/src/modules/atm/routes.tsx` (the board's route and header line)
  - `apps/web/src/modules/atm/pages/AtmOverviewPage.tsx` (the board's card)
  - `apps/web/src/modules/atm/api/crew-api.ts` (new)
  - `apps/web/src/modules/atm/api/crew-queries.ts` (new)
  - `apps/web/src/platform/realtime/invalidation-registry.ts` (`['atm','crewBoard']` on the three catalog rows)
  - `apps/web/src/modules/operations/api/operations-queries.ts` (the sector, type and area hooks also invalidate `['atm','crewBoard']`)
  - `apps/web/src/platform/localization/i18n.ts` (App. A.2's board keys; App. A.3 without the four keys S5 added)
  - `apps/web/src/modules/atm/atm-i18n.spec.ts` (the S6 cases)
  - `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts` (the board's entry, `['modules/atm/pages/AtmCrewBoardPage.tsx', ['date']]`)
- **Depends on:** S1 (the sector hooks), S3 (`lib/crew-branch.ts`), S4 (the contracts and
  endpoints), S5 (the props and `ATM_WORDS`).
- **Tested by:** §12.7 entries marked S6; App. C.5 row S6.
- **As built:** §10.16 — the build notes: the module's steady-column rule on the board's table
  (`atm/steady-tables.spec.tsx`, unedited and green), what was drawn where the shared pieces had no
  place (the other-shift seat in the slot list, DA-14's person mark), the helpers and signatures the
  table left open. No file outside this list changed.

### S7 — «القادة والأخصائيون»: web, and the documents

- **Does:** §10.13 and §10.14: the roles page, its route and card, its hooks; the existing card's
  words and its save's invalidation; the port document's §6h; the ATM CHANGELOG entry.
- **Files:**
  - `apps/web/src/modules/atm/pages/AtmCrewRolesPage.tsx` (new)
  - `apps/web/src/modules/atm/atm-crew-roles-page.spec.tsx` (new)
  - `apps/web/src/modules/atm/routes.tsx` (the roles route and header line)
  - `apps/web/src/modules/atm/pages/AtmOverviewPage.tsx` (the roles card)
  - `apps/web/src/modules/atm/api/crew-api.ts` (the roles calls)
  - `apps/web/src/modules/atm/api/crew-queries.ts` (`useAtmCrewRoles`, `useSetAtmCrewRole`)
  - `apps/web/src/modules/atm/api/settings-queries.ts` (`useSaveAtmLeaderDepartments` also stales the crew keys)
  - `apps/web/src/modules/atm/settings-leaders.spec.tsx` (`:219-221` expects `[['atm', 'leaders'], ['atm', 'crewBoard'], ['atm', 'crewRoles']]`)
  - `apps/web/src/platform/localization/i18n.ts` (App. A.2's roles keys; App. A.4's roles keys and its two changed values)
  - `apps/web/src/modules/atm/atm-i18n.spec.ts` (the S7 cases)
  - `apps/web/src/modules/atm/atm-crew-navigation.spec.ts` (new)
  - `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts` (the roles entry, `['modules/atm/pages/AtmCrewRolesPage.tsx', []]`)
  - `docs/12-planning/atm-operations-port.md` (§6h)
  - `CHANGELOG.md` (the ATM entry, for S4–S7)
- **Depends on:** S4 (the roles endpoints), S6 (the context hook, `crew-api.ts`, `crew-queries.ts`,
  the selector wiring).
- **Tested by:** §12.7 entries marked S7; App. C.5 row S7.
- **As built:** §10.17 — the build notes: the key App. A.4 did not list («م»'s), the view-only words
  through the ATM scope, the counts and the search, the press and its hook (optimistic, one person
  rolled back, the board staled). No file outside this list changed.

### Files more than one slice edits

| File | Slices, and each one's part |
|---|---|
| `packages/contracts/src/modules/operations.ts` | S0 (`attendanceBucket`, `crewAvailabilityFrom`), S1 (§6.1), S2 (§7.13) |
| `packages/contracts/src/modules/operations-crew-plan.spec.ts` | S1 (the sector block), S2 (the plan helper's `branchId`) |
| `packages/contracts/src/errors/index.ts` | S2 (the CIT codes), S4 (the ATM block) |
| `packages/contracts/src/index.ts` | S0 (`atm-departments.ts`), S4 (`atm-crew.ts`) |
| `apps/api/src/modules/operations/crew/crew-requirements.service.ts` | S0 (the re-exports), S2 (the branched pool) |
| `apps/api/src/platform/realtime/realtime-registry.ts` | S1 (`operations.sector`), S4 (the three ATM topics); its spec is edited by neither (§11.3) |
| `apps/web/src/platform/realtime/invalidation-registry.ts` | S1 (`operations.sector`), S4 (the three ATM rows), S6 (`['atm','crewBoard']` on three catalog rows) |
| `apps/web/src/modules/operations/api/operations-api.ts` | S1 (the sector calls), S3 (the branched calls) |
| `apps/web/src/modules/operations/api/operations-queries.ts` | S1 (the sector hooks), S3 (the branched hooks), S6 (the crew-board invalidation) |
| `apps/web/src/platform/localization/i18n.ts` | S1 (A.4 catalog), S3 (A.1), S5 (the four `ATM_WORDS` keys), S6 (A.2 board, A.3 less S5's four), S7 (A.2 roles, A.4 roles and the two changed values) |
| `apps/web/src/modules/operations/operations-i18n.spec.ts` | S1 (the tab label), S3 (A.1) |
| `apps/web/src/modules/atm/atm-i18n.spec.ts` | S5, S6, S7 (§12.7) |
| `apps/web/src/modules/atm/routes.tsx`, `apps/web/src/modules/atm/pages/AtmOverviewPage.tsx` | S6 (the board), S7 (the roles screen) |
| `apps/web/src/modules/atm/api/crew-api.ts`, `apps/web/src/modules/atm/api/crew-queries.ts` | S6 (new: context, board, save), S7 (roles) |
| `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts` | S3 (`CrewBoardPage`), S6 (the board), S7 (the roles screen) |
| `docs/12-planning/cross-module-dependency-audit.md` | S0 (Operations → Fleet), S4 (ATM → Fleet, ATM → Operations) |
| `CHANGELOG.md` | S0, S1, S3, S7 (§13.3) |

**Files with one owner** (others only import or call them): `fleet/vehicles/vehicle-kinds.ts` (S0;
S2 and S4 import it), `shared/base/branch-scope.ts` (S0; S2 and S4 call `branchChoices`),
`packages/contracts/src/modules/atm-departments.ts` (S0; S2 calls it, and ATM through the
`leader-list.ts` re-export), `operations/operations.migration.ts` (S2), `eslint.config.js` (S4),
`operations/operations.module.ts` (S1; S2 makes no manifest change), `seed-navigation.ts` (S4), the
shared crew pieces of S5 (S5 only; S3 does not touch them), `CrewBoardPage.tsx` and
`lib/crew-plan.ts` (S3 only; ATM never edits them).


## 16. S8 — CIT/ATM separation

**Built** after S7 and the merge of `origin/main`, as one commit (S8). It answers the owner's request
of §16.1, made after he saw S0–S7, and builds exactly what he was told would be built. It was not run
through the design-review method; every rule below cites the code that holds it and the test that
pins it (§16.6). Where it changes an earlier statement of this document, that statement now says so
and points here (§16.7).

### 16.1 The owner's words, and what he was told

**Request, 2026-12-01** (also in §3.1):

> «كشف الطاقم والطاقم الثابت متغيروش ليه ؟ انا اصلا عاوز ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة
> منatm والعكس فهمت»

(Why did «كشف الأطقم» and «الطاقم الثابت» not change? I want no way at all for the cash-transfer side
to show anything of ATM, and the reverse.)

**Answer, 2026-12-01**, asked what to do with existing CIT rows or standing crews that hold an ATM van
or person: «مفيش لسه حاجه اتعملت اصلا» — nothing has been entered yet: no old data to handle, no
migration, no leftover display.

**What he was told would be built** (built exactly so; item 5 amended since, see there):

1. On every CIT crew screen — «لوحة التشغيلة» (its roster rows, the held off-roster vans, «بدون
   سيارة», the standing-crew load, the pool, the save), «الطاقم الثابت» (its rows, «إضافة سيارة», its
   people picker, its save) and «كشف الأطقم» (its roster and its flag write `PUT
   /operations/crew-board/requirements/:employeeId`) — an ATM van is never listed, offered or
   accepted, and an ATM person is never listed, offered or accepted. The server refuses either on
   every CIT save, with a code of its own and formal-Arabic words.
2. **ATM van** = a Fleet vehicle whose «التشغيل» Fleet classifies as ATM
   (`fleetOperationIdsOfKind('atm')`), even if `operations.cashTransferOperationIds` names that
   operation. The standing crew's «إضافة سيارة» offers every vehicle except ATM vans — not cash only.
3. **ATM person** = an employee whose HR department is in ATM's staff list — the list the ATM board
   offers (`AtmLeadersService.source()`) — even if «إدارات العمليات» ticks that department, on the
   configured path and the unconfigured one alike.
4. **The reverse («والعكس»):** the ATM board already offers only ATM vans and ATM-list people; with
   CIT subtracting the same list, nothing can be on both sides.
5. The downstream CIT readers keep their behaviour. **Amended by the code review of 2026-12-02**
   (a decision of the implementing session, read from the owner's own words «ميبقاش ف اوبشن ان نقل
   اموال تظهرلها اى حاجة منatm والعكس», which name no screen): every cash-transfer screen that offers
   crew people leaves ATM's staff out — the unbranched pool «تعيين طاقم التسليم», the shipment form
   and «توزيع المحصنات» read, and «حضور الطاقم». The rest keeps its behaviour: the unbranched board, the
   saves of those screens, secured handover, the day board, legs, the captain's app (§16.3).
6. **Not done** (told, not asked): splitting «الطاقم الثابت» and «كشف الأطقم» by branch (F-1).

### 16.2 Decisions

| # | Decision | Reason | Replaces |
|---|---|---|---|
| S8-1 | **ATM van.** A van whose «التشغيل» is in `fleetOperationIdsOfKind('atm')` (Fleet's own name rule, `fleet/vehicles/vehicle-kinds.ts`). The CIT cash rule is (the setting's ids when it names any, else Fleet's cash ids) **minus** Fleet's ATM ids: `cashVanRule()` answers `{ cash, atm }` (`operations/crew/cash-vans.ts`), read once per request. | The ATM board offers exactly Fleet's ATM vans (§5.3); a cash setting that names an ATM operation would otherwise put one van on both boards — «والعكس». | D3's "the setting when it names any" (now less the ATM ids); `cashOperationIds()` (§5.2, App. B.3) |
| S8-2 | **ATM person.** HR places him in a department of ATM's staff list: `atm.maintenanceLeaderDepartmentIds` as saved, or — none ticked — every ACTIVE department `isAtmDepartmentName` reads as ATM. Applied on every install, configured or not, whatever «إدارات العمليات» ticks. **§21 leaves it so (RT-15, RT-cit):** a ticked ATM job title is not asked; a titled ATM person in a cash-transfer department is G-35. | «ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm». | DC-17 (the name test on the unconfigured fallback only); R-4's "a configured CIT crew list is not narrowed" |
| S8-3 | **One resolution.** The list is resolved once, by the pure `atmStaffDepartments(configuredIds, activeDepartments)` in `packages/contracts/src/modules/atm-departments.ts`, beside `isAtmDepartmentName`. `AtmLeadersService.source()` calls it (its answer is pinned unchanged, `leaders-source.spec.ts`), and Operations' `atmStaffDepartmentIds()` (`operations/crew/crew-departments.ts`) calls it. | Two readings of "who is ATM" drift; one function cannot. Operations imports no ATM code (§2.3's fence is unchanged). | `atmNamedDepartmentIds()` (DC-17) |
| S8-4 | **A cross-module setting read.** Operations reads `atm.maintenanceLeaderDepartmentIds` through `platform/settings` by the contracts key `AtmSettingKeys.MaintenanceLeaderDepartmentIds`, at the organization subject — the first module to read another module's setting. When ATM is not loaded the key is undeclared: Operations asks the new non-throwing `isSettingDeclared(key)` (`platform/settings/settings.registry.ts`, exported from `platform/settings/index.ts`) first and falls back to the name rule; a thrown `SETTING_UNKNOWN_KEY` is never used as a probe. Recorded in `docs/12-planning/cross-module-dependency-audit.md` §1.1. | The owner's «ميبقاش ف اوبشن»: the CIT screens must subtract the list the ATM side offers, and that list is ATM's setting; both sides must use one list or they drift. Revision 3 refused this read (§2.4, alternative (c)) because the configured path was then not narrowed; the owner has now asked for it. | R-4's "no ATM setting is read"; §2.4's choice (d) |
| S8-5 | **Active units only on the name path.** ATM's own reading takes active departments (`departmentService.options()`); DC-17 took inactive ones too. A person left in a retired ATM-named unit is not ATM's on either side. | One list (S8-3). He is on no ATM screen either, so nothing is on both sides. §13.1 item 3 counts such people before the deploy. | DC-17's "INACTIVE ones included" |
| S8-6 | **Two codes, one per fact, on every CIT save.** 422 `OPERATIONS_CREW_VEHICLE_ATM` and 422 `OPERATIONS_CREW_MEMBER_ATM` (§16.4). Each is checked FIRST: an ATM van before its branch and its cash (`OTHER_BRANCH`, `NOT_CASH`), an ATM person before his branch. The board's ATM-person refusal moves from `OPERATIONS_CREW_MEMBER_NOT_OFFERED` / `ATM_CREW` to `OPERATIONS_CREW_MEMBER_ATM`, detail code still `ATM_CREW`, so the web reason (`atmCrew`) is one. | "A clear error code and formal-Arabic words": the same fact answers the same code on the board, the standing crew and «كشف الأطقم»; ATM-ness is the hard rule whatever the branch. | §7.13's `ATM_CREW` detail of `NOT_OFFERED`; DC-9 |
| S8-7 | **Newly placed only, and no leftover handling.** As every other rule of the saves, a van a row already holds and a person already on that row (on that vehicle's standing row) are not asked again. A held ATM van is simply not listed. No migration and no leftover notice. | «مفيش لسه حاجه اتعملت اصلا»: nothing has been entered, so there is no old row to clear or show; the saves keep one rule for "new". | — |
| S8-8 | **Every pool without ATM's staff.** As built in S8, an opt-in `withoutAtm` (`GET /operations/crew-board/directory?withoutAtm=true`) gave «كشف الأطقم», «الطاقم الثابت»'s people and «إدارات العمليات»'s count the company pool less ATM's staff list, and the pool without it stayed today's for the dialogs and «توزيع المحصنات». **Since the code review of 2026-12-02** the subtraction is unconditional in `pool()` (`crew-requirements.service.ts`): every read of the pool — a branch's, the unbranched one with a day or without, and `attendance()` — leaves ATM's staff list out, on the configured path and the fallback alike. `withoutAtm` is gone from `OperationsCrewDirectoryQuerySchema` (strict, so it is refused as an unknown key, 400 `VALIDATION_FAILED`); `useOperationsCrewList()` is the pool's read for no day (`useOperationsCrewDirectory(null)`, one cache). | Item 5 as amended: the owner's words cover every cash-transfer screen that offers crew people, so no reader keeps a pool with ATM's staff. «إدارات العمليات» shares «كشف الأطقم»'s read by design (`CrewDepartmentsPage.tsx`), so its count is the list «كشف الأطقم» shows; its card is unchanged (a ticked ATM department adds nobody). | §1.4's "the standing crew screen … unchanged"; DC-1's four unbranched readers (by branch still unchanged); S8's own `withoutAtm` |
| S8-9 | **«إضافة سيارة»: every vehicle but ATM's.** The standing crew's offer keeps its own filter (the setting, or none) and loses Fleet's ATM vans, filtered or not; `availableIsFiltered` keeps its meaning (the setting is set). Its two notices say «عدا سيارات الصراف الآلي». A standing row on an ATM van is not listed. | Item 2: "do NOT make it cash-only — that was not asked" (F-2 stays a follow-up). | F-2's "unchanged"; X-1's "empty = no filter" (now: no filter but ATM) |
| S8-10 | **«كشف الأطقم»'s flag write refuses ATM's staff, any write.** Not only a first row: the roster never lists them, and a flag row would put them on the unconfigured fallback. | Item 1: "its flag write". | D2's "PUT … stays company-wide" (still company-wide; now ATM-free) |

### 16.3 The rules, per screen and endpoint

| Screen | Part | Endpoint | S8 rule (code) |
|---|---|---|---|
| «لوحة التشغيلة» | roster rows | `GET /operations/crew-board?branchId=` → `rows` | A roster van that is an ATM van is never listed, held or not (`crew.service.ts` `read`, `isAtm`). Any other non-cash van keeps DC-13. |
| | held off-roster vans | same → `rows` | Never an ATM van (`listedOffRoster`). |
| | «بدون سيارة» | same → `freeVehicles`, `cash.vehicles`, the «صيانة» figure | The cash rule less Fleet's ATM ids (S8-1), even when the setting names the ATM operation. |
| | the standing-crew load | same → `standingVehicleIds` | Never an ATM van (`standingHere`); standing members not in the pool are left off as before (DC-12), so an ATM person never loads. |
| | the pool | `GET /operations/crew-board/directory?branchId=` | Less ATM's staff list, configured or not (`crew-requirements.service.ts` `pool`). |
| | the save | `POST /operations/crew-board` | A newly placed ATM van → 422 `OPERATIONS_CREW_VEHICLE_ATM` (before `OTHER_BRANCH` / `NOT_CASH`); a newly seated ATM person → 422 `OPERATIONS_CREW_MEMBER_ATM` (before `OTHER_BRANCH`). |
| «الطاقم الثابت» | its rows | `GET /operations/standing-crew` → `rows` | A standing row on an ATM van is not listed (`standing-crew.service.ts` `board`). |
| | «إضافة سيارة» | same → `available` | Today's offer less ATM vans (S8-9). |
| | its people picker | `GET /operations/crew-board/directory` | Less ATM's staff list (S8-8). |
| | its save | `PUT /operations/standing-crew` | A vehicle added that is an ATM van → 422 `OPERATIONS_CREW_VEHICLE_ATM`; somebody of ATM's list newly on a vehicle → 422 `OPERATIONS_CREW_MEMBER_ATM`. `DELETE /:vehicleId` unchanged. |
| «كشف الأطقم» | its roster | `GET /operations/crew-board/directory` | Less ATM's staff list (S8-8). |
| | its flag write | `PUT /operations/crew-board/requirements/:employeeId` | Anyone of ATM's list → 422 `OPERATIONS_CREW_MEMBER_ATM` (S8-10). |
| «إدارات العمليات» | the people count | the crew list's read | Counts the crew list without ATM's staff: a department ticked here that ATM's list holds adds nobody. The card itself is unchanged (F-4). |
| «حضور الطاقم» | its roster and its counts | `GET /operations/crew-board/attendance` | The crew list without ATM's staff (`attendance()` → `directory(day)`), counted once in `summary` — code review 2026-12-02, G-22 closed. |
| «تعيين طاقم التسليم», the shipment form, «توزيع المحصنات» (person card) | the pool they name crew people from | `GET /operations/crew-board/directory?date=` (the shipment form: its collection day, or none) | Less ATM's staff list, every branch still (S8-8 since the code review of 2026-12-02, item 5 as amended; `useOperationsCrewDirectory`). A person on a CIT row who is of ATM's list — only one kept across an HR move (S8-7, G-24) — is named «…» there, as anybody the pool does not hold; «توزيع المحصنات»'s card then shows the screen's own facts. Their saves are unchanged. **Since §17** they read one branch's board and pool (`?branchId=`, CP-3), still less ATM's staff, and their saves check the caller's crew reach (CP-8). |
| The ATM board, «القادة والأخصائيون» | vans, people | `/atm/crew-board`, `/atm/crew-roles` | Unchanged: Fleet's ATM vans, ATM's staff list (`source()`, pinned). |
| «إدارات العمليات»'s card | the departments ticked | `operations.crewDepartmentIds` | Unchanged (F-4): a department ATM's list holds may be ticked; it adds nobody to any pool. |
| Unchanged (item 5) | — | `GET /operations/crew-board` without `branchId` (the two dialogs: every branch's rows, G-4), the saves of the two dialogs and of secured distribution, secured handover, the day board, legs, the captain's app | Today's answers. **Since §17** the unbranched board is the whole company's only to an organization-wide reader (CP-10; the unbranched pool unchanged, CP-11), the dialogs read the branched one, and the three saves check the reach (CP-8); secured handover, the day board, legs and the captain's app are unchanged (CP-12). |

### 16.4 Error codes and words

| Code | Status | Where | Details |
|---|---|---|---|
| `OPERATIONS_CREW_VEHICLE_ATM` | 422 | the board's save (a row newly given the van), the standing crew's save (a vehicle added) | `{ field: 'vehicleId', code: 'ATM_VEHICLE', message: <vehicle id> }`, then `{ field: 'rows', code: 'ROW_INDEX', message: <index> }` |
| `OPERATIONS_CREW_MEMBER_ATM` | 422 | the board's save and the standing crew's save (a person newly on the row) | `{ field: 'employeeId', code: 'ATM_CREW', message: <employee id> }`, then `ROW_INDEX` |
| `OPERATIONS_CREW_MEMBER_ATM` | 422 | «كشف الأطقم»'s flag write | `{ field: 'params.employeeId', code: 'ATM_CREW', message: <employee id> }` |

`OPERATIONS_CREW_MEMBER_NOT_OFFERED` now answers `OTHER_BRANCH` only (S8-6). Documented in
`packages/contracts/src/errors/index.ts`.

| Key | ar | en |
|---|---|---|
| `errors.ts` `OPERATIONS_CREW_VEHICLE_ATM` | السيارة من سيارات الصراف الآلي، ولا تُعيَّن على أطقم نقل الأموال. | The vehicle is an ATM vehicle and cannot be on a cash-transfer crew. |
| `errors.ts` `OPERATIONS_CREW_MEMBER_ATM` | الموظف من موظفي الصراف الآلي، ولا يُعيَّن على أطقم نقل الأموال. | The employee is ATM staff and cannot be on a cash-transfer crew. |
| `operations.crewPlan.refused.vehicle.atm` (new; the board names the van on its row) | السيارة {{code}} من سيارات الصراف الآلي، ولا تُعيَّن على تشغيلة نقل الأموال. | Vehicle {{code}} is an ATM vehicle and cannot be on the cash-transfer crew board. |
| `operations.crewPlan.refused.atmCrew` (changed: ATM's list, not only a department named ATM) | {{name}} من موظفي الصراف الآلي، ولا يُعيَّن على تشغيلة نقل الأموال. | {{name}} is ATM staff and cannot be assigned on the cash-transfer crew board. |
| `operations.standingCrew.unfiltered` (changed) | كل المركبات النشطة عدا سيارات الصراف الآلي معروضة لأنه لم يُحدَّد بعد تشغيل نقل الأموال. … | Every active vehicle except ATM vehicles is offered because no cash-transfer operation is chosen yet. … |
| `operations.standingCrew.picker.unfiltered` (changed) | كل السيارات النشطة عدا سيارات الصراف الآلي — لم يُحدَّد التشغيل بعد | Every active vehicle except ATM vehicles — no operation chosen yet |

The board's page rings the van or the person through `planRefusal` (`lib/crew-plan.ts`: `VEHICLE_CODE`
gains `OPERATIONS_CREW_VEHICLE_ATM: 'atm'`, the person test `OPERATIONS_CREW_MEMBER_ATM` → `crew`); the
standing crew and «كشف الأطقم» say the `errors.ts` words, as they say every other refusal.

### 16.5 Code

- `packages/contracts/src/modules/atm-departments.ts` — `atmStaffDepartments`, `AtmStaffDepartments`.
- `packages/contracts/src/errors/index.ts` — the two codes; `NOT_OFFERED` and `NOT_CASH` reworded.
- `packages/contracts/src/modules/operations.ts` — `withoutAtm` on `OperationsCrewDirectoryQuerySchema`
  (removed again by the code review of 2026-12-02: every pool leaves ATM's staff out); the
  `CashTransferOperationIds` comment.
- `apps/api/src/platform/settings/settings.registry.ts`, `index.ts` — `isSettingDeclared`.
- `apps/api/src/modules/atm/leaders/leaders.service.ts` — `source()` over `atmStaffDepartments`.
- `apps/api/src/modules/operations/crew/cash-vans.ts` — `cashVanRule`, `isAtmVan` (`cashOperationIds`
  is gone).
- `apps/api/src/modules/operations/crew/crew-departments.ts` — `atmStaffDepartmentIds`, `isAtmPerson`
  (`atmNamedDepartmentIds` is gone).
- `apps/api/src/modules/operations/crew/crew.service.ts`, `crew-requirements.service.ts`,
  `crew.controller.ts`; `apps/api/src/modules/operations/standing-crew/standing-crew.service.ts`.
- `apps/web/src/modules/operations/api/operations-api.ts` (`getCrewList`, removed by the code review
  of 2026-12-02), `operations-queries.ts` (`useOperationsCrewList`, now the pool's read for no day), `lib/crew-plan.ts`, `pages/RequirementsPage.tsx`,
  `pages/StandingCrewPage.tsx`, `pages/CrewDepartmentsPage.tsx`; `apps/web/src/shared/lib/errors.ts`;
  `apps/web/src/platform/localization/i18n.ts`.

### 16.6 Tests

| Spec | Seam | Covers |
|---|---|---|
| `packages/contracts/src/modules/atm-departments.spec.ts` (new) | pure | ticked units as saved (a cash unit, a unit gone since); none ticked → every active unit named for ATM, in order; none → `none`; a copy, never the caller's array |
| `apps/api/src/platform/settings/settings-declared.spec.ts` (new) | the registry | declared → true, undeclared → false, never a throw; follows the registry |
| `apps/api/src/modules/atm/leaders/leaders-source.spec.ts` (new) | `vi.mock` of settings, organization, directory | `source()` pinned: the reads (the setting at the organization subject, the active departments), the three paths, the four fields and their order |
| `apps/api/src/modules/operations/crew/crew-departments.spec.ts` (rewritten) | `vi.mock` of `platform/organization`, `platform/settings` | `atmStaffDepartmentIds`: the name rule over ACTIVE units; ATM's ticks exactly; the key probed then read; ATM not loaded → the name rule, the setting never read. `resolveCrewDepartmentIds` unchanged |
| `apps/api/src/modules/operations/crew/cash-vans.spec.ts` (rewritten) | `vi.mock` of settings and the Fleet boundary | the setting, else Fleet's cash ids, less Fleet's ATM ids; the setting naming the ATM operation; `isAtmVan` |
| `apps/api/tests/integration/operations-crew-atm-separation.spec.ts` (new, 20 cases; 22 after the code review of 2026-12-02: «حضور الطاقم», the dialogs' pool, `withoutAtm` refused — the case "the unbranched pool lists whoever it listed before" replaced) | real HTTP, RBAC, database | the board's rows, «بدون سيارة», held off-roster vans (an ATM van hidden, another non-cash van kept), the standing load, the pool (unconfigured; the ATM department ticked on «إدارات العمليات»; ATM's card ticking another department), the save (both codes, with the cash-setting override and the double tick); «الطاقم الثابت»'s offer (every vehicle but ATM's; the setting naming the ATM operation), rows, people and save; «كشف الأطقم»'s roster and flag write; **the reverse**: a department ticked in both settings is offered on the ATM board only, an ATM operation in the cash setting has its vans on the ATM board only; the unbranched board unchanged; **since the code review of 2026-12-02**: «حضور الطاقم» lists and counts no ATM person (unconfigured; the ATM department ticked), the dialogs' and «توزيع المحصنات»'s pool (with a day and without) lists none (unconfigured; ticked; ATM's card ticking another department), and `withoutAtm` is refused (400) |
| `apps/api/tests/integration/operations-crew-atm-separation-no-atm.spec.ts` (new, 3 cases; 4 with «حضور الطاقم», code review 2026-12-02) | boots HR, Fleet and Operations only | ATM's key undeclared; the branch pool, the unbranched pool (the crew list, no day; the dialogs, a day), «حضور الطاقم», the save and the flag write leave out the ATM-named department by the name rule |
| `apps/api/tests/integration/operations-crew-branches.spec.ts` (edited) | — | case 5 (code review 2026-12-02): the unbranched pool holds B's people and none of ATM's staff; the fixture writes the ATM employees' requirements rows straight in (the flag write refuses them); case 7: the setting naming the ATM item gives no cash van; case 10: DC-13 on the no-«التشغيل» van, the ATM van's row not listed; case 13: `VEHICLE_ATM`, for B's ATM van too; case 15: `MEMBER_ATM`, the tick on «إدارات العمليات» no longer rules, the kept seats written straight in |
| `apps/web/src/modules/operations/lib/crew-plan.spec.ts` | pure | `planRefusal` for `OPERATIONS_CREW_VEHICLE_ATM` (`atm`) and `OPERATIONS_CREW_MEMBER_ATM` (`atmCrew`), their words |
| `apps/web/src/modules/operations/operations-i18n.spec.ts` | — | `refused.vehicle.atm` in both catalogs; the two codes' `errors.ts` words |
| `apps/web/src/modules/operations/api/operations-queries.spec.ts` | the query client | the crew list's key rides the pool's prefix; since the code review of 2026-12-02 it is the dialogs' key for no day (`useOperationsCrewDirectory(null)`), and no `withoutAtm` is sent |
| `requirements-page.spec.tsx`, `standing-crew-page.spec.tsx`, `crew-departments-page.spec.tsx` | page render, source | the three screens read `useOperationsCrewList()`, never the dialogs' pool; the standing crew's two notices in both languages |

### 16.7 What S8 changes in this document

Each statement below now carries a pointer here: the Status line; §1.2 item 1; §1.4 (the standing crew
and the crew list are no longer "unchanged"); §2.1's module-crossings note; §2.3's Operations → ATM row;
§2.4's first row; R-4; R-12; DC-8, DC-9, DC-10, DC-13, DC-17; §5.2; §5.4; §7.6 (in T3, 7e, after
T14); §7.7; §7.10; §7.11 step 3; §7.12; §7.13's errors row; G-18; G-19's history; G-22 and G-23
(new); F-2; F-4; §13.1 items 1 and 3; §13.3 (the CHANGELOG mapping); §14.5; §15 (S8 after S7); the
Contents and the ID legend; §3.1 (the owner's words) and §3.2's D4 row.

### 16.8 Gaps and what is still not done

| # | Gap or item | What S8 does | Who decides |
|---|---|---|---|
| — | Splitting «الطاقم الثابت» and «كشف الأطقم» by branch (F-1) | Not done; the owner was told. | Owner |
| G-22 | **Closed (code review 2026-12-02).** «حضور الطاقم» (`/operations/attendance`, `GET /operations/crew-board/attendance`, `CrewAttendancePage.tsx`) read the company pool (`attendance()` → `directory(day)`), which on the unconfigured fallback or with an ATM department ticked on «إدارات العمليات» holds ATM's staff. The owner's words cover every cash-transfer screen, not only the three named. | `attendance()` → `directory(day)`, the pool that since the same review never holds ATM's staff (S8-8); pinned in both separation specs (§16.6). | — |
| G-24 | «والعكس» after a reclassification: a van or person that leaves ATM while an ATM row of the day holds it stays there (DA-14), and the CIT board may crew it too (§14.2). | Unchanged; two paths recorded in §14.2, neither guessed. | Owner |
| G-23 | A person in a RETIRED department named for ATM is ATM's on neither side (S8-5): he may be offered on CIT if a requirements row or a ticked department lists him. | §13.1 item 3 counts them before the deploy. | Data check, then owner |
| — | F-2 (the cash rule on «إضافة سيارة»), F-4 (a warning on «إدارات العمليات» for a department ATM's list holds) | Not done (not asked). | Owner |

---

## 17. The crew-picking screens per branch

**Built** after the code review of 2026-12-02, as two commits (S9: the API, then the web). It
answers the owner's question of §17.1 and closes G-4 (K-12). It was not run through the
design-review method; every rule below cites the code that holds it and the test that pins it
(§17.5). Where it changes an earlier statement of this document, that statement now says so and
points here (§17.6).

### 17.1 The owner's words

**Question, 2026-12-02** (also in §3.1):

> «تلات شاشات في نقل الأموال بتختار من الطواقم («تعيين طاقم التسليم»، شاشة الشحنة، «توزيع
> المحصنات»). النهارده أي حد معاه صلاحية الطواقم بيشوف فيهم طواقم كل الفروع. تحبهم يتقسموا بالفرع
> زي اللوحة؟»

(Three cash-transfer screens pick from the crews. Today anyone with the crews permission sees every
branch's crews in them. Do you want them split by branch, like the board?)

**Answer, 2026-12-02:** «يتقسموا بالفرع في نفس الشغل ده» — split by branch, in this same work.

### 17.2 Decisions

| # | Decision | Reason | Replaces |
|---|---|---|---|
| CP-1 | **The three screens and their crew part.** «تعيين طاقم التسليم» (`components/AssignDeliveryCrewDialog.tsx`): its captain and vehicle lists, read from the crew of the shipment's delivery day — no page opens it since Round 12 made «محصنات الخزينة» view only (it stays for the new screens, `pages/secured-dispatch.spec.tsx`), so it is split all the same and its endpoint is checked (`POST /operations/secured/:id/assign-delivery`). The shipment form (`components/ShipmentFormDialog.tsx`), on create only: its collection crew's two boxes; an edit shows the saved crew read only, as before. «توزيع المحصنات» (`pages/SecuredDistributionPage.tsx`): the vans column (its cards, the drop targets, «نقل إلى…», the proposals by direction) and the captain's card on a van. | The owner names these three (§17.1); they are the screens that offer a crew to pick. | DC-1's "the two dialogs read today's answer"; X-2 |
| CP-2 | **«الفرع», chosen exactly as the board chooses it.** The context `GET /operations/crew-board/context` (the branches `operationsCrew.view` reads, narrowed by the top bar) and the board's own `pickBoardBranch` (`lib/crew-branch.ts`): the choice when offered, else the context's default — the top bar's branch when offered, else the only one — else none, and the screen asks. **Since §19** (OB-1, OB-3; the owner: «أيوه اعمل نفس الكلام في نقل الأموال») the default is the top bar's branch, else the caller's own HR branch, else the first listed, and the screen never asks while a branch is offered: it opens with that branch's crews. One shared piece, `components/CrewBranchPick.tsx` (`useCrewPickBranch`, `CrewBranchSelect`, `CrewBranchPrompt`, `CrewBranchCleared`): one branch offered is shown held, several are listed by code with «اختر الفرع» while none is shown, none offered says `operations.crewPlan.branchNone`. The choice lives in the screen's state: a dialog has no address, and on «توزيع المحصنات» the day is the address's only state (the census keeps the page EXCLUDED, `remembered-filters-coverage.spec.ts`); a dialog mounted once per page keeps the last branch chosen while the page is open. The context is asked only for a reader of the crew board (`useOperationsCrewContext(enabled)`). | «زي اللوحة»: one rule for every one-branch crew screen (§10.1, R-1); the server decides the reach («لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية»). | — |
| CP-3 | **The data: the branch's board and pool.** The dialogs read `useOperationsCrewBranchBoard(day, branch, on)` and `useOperationsCrewBranchDirectory(day, branch)` (`GET /operations/crew-board?branchId=` and `/directory?branchId=`, 400 `OUT_OF_REACH` outside the reach). A row without a van keeps the board's day-wide «بدون سيارة (n)» (`dispatchCrewOptions(rows, vehicleless, looseNumbers)`, DC-11); a captain is named from the pool's `members` and `seated`. «توزيع المحصنات» reads its own read for the branch (`useOperationsSecuredDistribution(date, …, branch)`, `GET /operations/secured/distribution?branchId=`): the server checks the branch against the caller's crew reach (400 `OUT_OF_REACH`; a caller without `operationsCrew.view` names no branch) and answers the vans whose crew row is on that branch's board (`onBranchBoard`, `secured/distribution-reach.ts`), then another branch's a listed shipment is saved on, marked `otherBranch` (CP-5); no shipment's `directionCrewAssignmentIds` names a van it does not list. Sent without a branch — while none is shown, it still gives the shipments on no van — it answers every branch's vans as before to a reader of the vault, an organization-wide holder of the crew grant and a reader without it (G-25), and any other holder of the crew grant only his readable branches' (and the carrying ones, marked), so leaving it out never widens it; while the context is out nothing is read. «تسليم المحصنات» sends no branch (CP-12). Its captain's card reads the branch's pool (`VanCard`'s `directoryBranch`), the vault's screen the company's. *Code review of §17, 2026-12-02:* the screen had filtered the company's read in the browser by the branch board (`branchCrewIds`, `vansOfBranch`, removed). | The branched reads apply the board's rules (§7.5, §7.11) and the server's reach check; a second filter on the client would be a second rule, and «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية» — the server decides what a caller may read. | — |
| CP-4 | **A branch change clears a crew picked on the branch left, and says so.** A dialog: what its boxes SHOW is cleared (`pickAfterBranchChange(shown, held)`) and, when they showed a crew, `operations.crewBranch.cleared` stands under the boxes until the next pick; the lists go back to the crew the row rides, shown only where the new branch's board holds it (CP-5) — the row's crew of another branch, kept while the boxes showed «اختر», is never said cleared (code review of §17). «توزيع المحصنات»: the unsaved placements onto the vans of the branch left are taken back — from the draft and from every step of its history, as a refused move is (`keepPlacementsOn` through `rebaseHistory`) — and a toast says so (`operations.distribution.branchCleared`); every other move stays, a move off a van included. The day's opening proposals are made once, over the branch's vans, when they are first known; a later change proposes nothing by itself («توزيع تلقائي» does). | The task's rule; a crew of the branch left must never be saved from a screen showing another branch. Keeping the other moves follows the screen's own rule that only what the person did is changed (Round 24's one-step «تراجع»). | — |
| CP-5 | **A crew saved before from another branch still shows, and nothing breaks.** The dialogs: the crew the row rides now is said in its own line, from the row's own names (`row.crew`), whatever its branch; the lists open on it only when the branch's board holds it, else on no crew, and «حفظ» waits for a pick. The shipment form's edit: unchanged (read only). «توزيع المحصنات»: a van of another branch — or filed under none, for a reader who is not organization-wide — that a listed محصنة is SAVED on is listed after the branch's vans, marked «من فرع آخر» (`data-van-other-branch`), with its names — the server lists and marks it (`otherBranch`, CP-3); like Round 25's kept row it takes back only what is saved on it (`takesShipments`, `resolveShipmentDrop`'s `otherBranch`), is never proposed onto, is greyed in «نقل إلى…» and offers there no switch to its other captain, a new placement its save refuses (`switchableCaptains`, code review of §17). Its captain's card, absent from the branch's pool, shows the screen's own facts (the existing rule). | Nothing silently disappears (D3's rule): a محصنة on another branch's van would otherwise read as on no van. | — |
| CP-6 | **No branch shown.** Several offered and no default — **never since §19** (OB-3): the screen opens on the default, and the line `operations.crewBranch.choose` is gone; what follows still holds for no branch shown (the context still out or refused, or none offered): the crew part shows «الفرع» and one line — no crew box, and on «توزيع المحصنات» no van and no act (`canEdit` asks `!branchMissing`), and to a holder of the edit grant no «للعرض فقط» note, which would name a permission he holds (code review of §17); the shipments on no van are still those on no van of the day. An empty branch says it is the branch's: `operations.shipment.noCrewForDay`, `operations.secured.dispatch.noCrew` (reached only with a branch shown) and «توزيع المحصنات»'s `operations.distribution.noVansBranch` (the day's `noVans` stays for «تسليم المحصنات» and an unsplit reader). The context loading or refused: a spinner, or its words with «إعادة المحاولة». «توزيع المحصنات»'s read for the branch refused or failed (a stale context, a 5xx): the page's error with «إعادة المحاولة», «الفرع» still drawn over it so another branch can be chosen — no spinner is left waiting (code review of §17: the screen had waited for ever on a failed branch board). | §10.1 step 4, on these screens. | — |
| CP-7 | **A reader without `operationsCrew.view` (G-25).** The dialogs already offer him no crew (`assignNoAccess`, `crewNoAccess`). «توزيع المحصنات» lists him its vans today; he cannot read the context or a branch's board (the crew grant's), so his screen is not split. The saves do not ask him the reach: no grant of his names the crews' branches. Not guessed: G-25. | The owner's question is about holders of the crews permission («أي حد معاه صلاحية الطواقم»). | — |
| CP-8 | **The save check.** `crewPickReach(ctx)` (`operations/assignments/crew-pick-reach.ts`): for a holder of `operationsCrew.view`, the branches `crewReadableBranches(ctx)` answers (DC-3; the top bar narrows an organization-wide grant, so the save agrees with the context) and, for an organization-wide holder only (`seesUnattributed`), a row filed under no branch (DC-6). A crew row passes when its stored `branchId` is one of them, or is none and the caller is organization-wide; else 422 `OPERATIONS_CREW_ROW_OUT_OF_REACH` (detail codes `OTHER_BRANCH` / `NO_BRANCH`). The captain is one of the row's (each save proves it first: `isCaptainOf`, `resolveCrew`), so the row's reach is asked whenever the save newly takes the row or a captain on it — a row the shipment's leg does not already ride, or a captain it does not already have on that row (`assertLegCrewInReach`); HR's branch of the captain is not asked: a captain seated on an in-reach row is that row's crew, as the board lists him (`seated`), and a captain switch on another branch's row the leg already rides is refused as that row. A row filed under a branch no longer active is outside every reach, as it is on every board. *Code review of §17, 2026-12-02:* the HR captain check (`OPERATIONS_CREW_CAPTAIN_OUT_OF_REACH`) refused the captains the screens offer on the desk's own rows — removed. | «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية»: the id the screen sends is checked against the caller's grants — the row's stored branch, read on the server; the same reach as the screen's, so neither offers what the other refuses. "Newly taken" is every crew save's rule (S8-7). | — |
| CP-9 | **Where each save checks, and what else it asks (unchanged).** See §17.3. A take-off on «توزيع المحصنات» (`crewAssignmentId: null`) and a shipment booked with no crew take no crew id and are not asked. | "Find what each save validates today and add only this check." | — |
| CP-10 | **The unbranched board (G-4 closed for it).** `GET /operations/crew-board` with no `branchId`: an organization-wide holder of `operationsCrew.view` (`ctx.permissions`, before the top bar — this read was never a page's view) reads today's answer; anyone else only his readable branches (`unbranchedReach`, `crew.controller.ts`): the rows whose crew row is filed under one of them, the roster vans no row holds whose Fleet branch is one of them, the rows without a van filed under one of them, never a row filed under none (`boardWithin`, `crew.service.ts`). The board's vehicle lists — the free cars, the workshop, the unidentified count — stay the company's, but a free roster car's drivers are named only when his rows would list that van (`listedDuty`; a van no row holds by its Fleet branch, a blank roster row by its own branch), so the rows and the free list agree on whose drivers he reads. Not narrowed: `/directory` and `/attendance` without `branchId` (CP-11), `GET /operations/standing-crew` and `GET /operations/crew-board/requirements` — their own collections, which F-1 (split per branch, D2, told to the owner in §16.1 item 6) covers. *Code review of §17, 2026-12-02:* the free list named another branch's roster drivers; and the pool and `/attendance` had been narrowed too — restored (CP-11). | «النهارده أي حد معاه صلاحية الطواقم بيشوف فيهم طواقم كل الفروع»: leaving `branchId` out must not read another branch's crews; no screen reads the unbranched board since §17, so narrowing it changes no screen. | DC-1, X-2, G-4 and K-12 (for the board), the governing rule's named exception (for the board) |
| CP-11 | **No change to the screens that read the unbranched pool.** `GET /operations/crew-board/directory` and `/attendance` without `branchId` answer the whole company's people to every reader, as before (`directory(date)`, `attendance(date)`, `crew-requirements.service.ts`): «كشف الأطقم», «الطاقم الثابت»'s people, «إدارات العمليات»'s count, «حضور الطاقم» and «تسليم المحصنات»'s captain card are unchanged. K-12 and G-4 stay open for these two reads; narrowing them is §14.3 question 15 — it would partly split «كشف الأطقم» and «الطاقم الثابت»'s names (F-1) and «حضور الطاقم» (F-3) — built only on an explicit yes. | The owner was asked about the three crew-picking screens only (§17.1), and none of them reads these two since §17 (CP-3); «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية» is met for those screens by their branched, server-checked reads and their saves (CP-8). No behaviour nobody asked for. | — |
| CP-12 | **Downstream readers keep their behaviour** (§7.9): the day board, the legs (`assignPickupLeg`, `POST /operations/assignments/shipments/:id/assign-pickup`; the captain's route read and the reorder, `GET /operations/assignments/route`, `PUT /operations/assignments/order` — none of them called by a screen, G-26), secured handover (`GET /operations/secured/distribution` sent with no branch by a reader of the vault, the dispatch), the captain's app. | The task's item 4; D2. | — |

### 17.3 The saves, and the check each gains

| Save | Endpoint (grant) | What it validated before (unchanged) | The new check, where |
|---|---|---|---|
| «تعيين طاقم التسليم» | `POST /operations/secured/:id/assign-delivery` (`operationsShipment.edit`) | a secured shipment in the vault with a delivery day; the row exists and is of its delivery day; not a past day; a «محصنة» row, or the one its leg rides; the captain is one of the row's | after the captain check, before any write (`secured.service.ts` `assignDeliveryLeg`, `assertLegCrewInReach`); details `shipmentId` first |
| The shipment form's crew | `POST /operations/shipments` with `pickup` (`operationsShipment.create`) | no past day; the references; the pickup row is a van's row (`findVanById`), of the collection day, the captain one of its (`resolveCrew`) | after `resolveCrew` (which proves the captain is the row's), before the shipment is written (`shipment.service.ts` `create`), the row only; field `pickup.crewAssignmentId`; no `pickup` → not asked |
| «توزيع المحصنات» | `POST /operations/secured/distribution` (`operationsShipment.edit`) | per change: the shipment, secured, not dispatched, due on the day or overdue in the vault; the leg's version; a take-off of the day's van; the row exists, of the day, «محصنة» or the one its leg rides; the captain one of its; a started leg holds | per placing change, after the captain check, before the transaction (`distribution.service.ts` `save`); details `shipmentId` first, so the screen's refusal names its card (`refusedShipmentId`); a take-off names no crew and is not asked |

The edit of a shipment (`PATCH /operations/shipments/:id`) takes no crew id. `POST
/operations/assignments/shipments/:id/assign-pickup` is leg assignment, and `PUT
/operations/assignments/order` the reorder of a captain's stops (CP-12, G-26).

### 17.4 Error codes and words

| Code | Status | Details | ar | en |
|---|---|---|---|---|
| `OPERATIONS_CREW_ROW_OUT_OF_REACH` | 422 | [`shipmentId` `SHIPMENT`,] `crewAssignmentId` (or `pickup.crewAssignmentId`) `OTHER_BRANCH` \| `NO_BRANCH`, `message` the row's id | الطاقم المختار من فرع لا تصل إليه صلاحيتك على الطواقم — اختر طاقمًا من فرعك. | The chosen crew is of a branch your crew permission does not reach — choose one of your branch’s crews. |

Documented in `packages/contracts/src/errors/index.ts`; the words in `apps/web/src/shared/lib/errors.ts`, which
every one of the three saves shows — the shipment form too (`shipmentSaveErrorKey` leaves the code to
`errorMessage`, not «راجع القيم»; code review of §17).
The screens' lines (`apps/web/src/platform/localization/i18n.ts`, ar + en): `operations.crewBranch.choose`
«اختر الفرع لعرض طواقمه.» (removed by §19, OB-3), `operations.crewBranch.cleared` «تغيّر الفرع، فأُلغي اختيار الطاقم السابق لأنه
من فرع آخر.», `operations.distribution.otherBranch` «من فرع آخر», `…otherBranchHint`, `…otherBranchDrop`
«هذه السيارة من فرع آخر، فلا تأخذ محصنة جديدة من هذا الفرع.», `…branchCleared` «تغيّر الفرع، فأُلغي ما
لم يُحفظ من توزيع على سيارات الفرع السابق.», `…noVansBranch` «لا توجد صفوف محفوظة من نوع «محصنة» لهذا الفرع
في هذا اليوم، ولا يُعرض هنا غيرها. اجعل نوع الصف «محصنة» في لوحة التشغيلة ثم اضغط «حفظ».»; reworded for one
branch (code review of §17): `operations.shipment.noCrewForDay` «لا توجد تشغيلة مخطَّطة لهذا الفرع في تاريخ
التحصيل هذا بعد — سجّل الشحنة الآن وعيّنها من لوحة التشغيلة.», `operations.secured.dispatch.noCrew` «لا توجد
مركبة لها قائد في هذا الفرع في هذا اليوم.»; «الفرع» and «اختر الفرع» are the board's own
(`operations.crewPlan.branch`, `branchSelect`, `branchNone`).

### 17.5 Code and tests

- API: `apps/api/src/modules/operations/assignments/crew-pick-reach.ts` (new — beside the legs, which
  name the leg's live `captainEmployeeId`; the crew folder may not, `crew-slots.spec.ts`);
  `crew/crew.controller.ts`, `crew/crew.service.ts` (`boardWithin`, scope `within`),
  `crew/crew-branch.ts` (`onBranchBoard`, shared with the distribution read);
  `secured/distribution-reach.ts` (new: the distribution read per branch), `secured/secured.service.ts`,
  `secured/secured.controller.ts`, `secured/distribution.service.ts` (`vanBranch`);
  `shipments/shipment.service.ts`, `shipments/shipment.controller.ts`. Contracts:
  `packages/contracts/src/errors/index.ts` (the code), `src/modules/operations.ts` (the board and
  pool queries' comments; the distribution read's `branchId` and its crews' `otherBranch`). `crew/crew-requirements.service.ts` is unchanged since the code review of
  §17 (CP-11).
- Web: `components/CrewBranchPick.tsx` (new), `lib/distribution-branch.ts` (new),
  `lib/dispatch-crew.ts`, `lib/secured-distribution.ts`, `lib/distribution-drag.ts`,
  `api/operations-api.ts`, `api/operations-queries.ts`, the two dialogs, `pages/SecuredDistributionPage.tsx`,
  `components/SecuredDistributionParts.tsx`; `i18n.ts`, `shared/lib/errors.ts`.

| Spec | Seam | Covers |
|---|---|---|
| `apps/api/tests/integration/operations-crew-pickers.spec.ts` (new, 21 cases) | real HTTP, RBAC, database | the screens' reads: a branch desk's board and pool, B → 400 `OUT_OF_REACH`, the delegate's two branches, the organization-wide holder's row with no branch; the distribution read: every van to a reader of the vault without a branch, the branch's only with `branchId` (B → 400 `OUT_OF_REACH`, no crew grant → 400), a crew desk without the vault grant his branch's without one, the organization-wide holder's row with no branch, another branch's van a listed shipment rides listed last and marked, one carrying nothing not named, no direction pointing at an unlisted van; assign-delivery: own branch ✓, another branch's row → `ROW_OUT_OF_REACH` (nothing written), a row with no branch → `NO_BRANCH` for the desk, ✓ for the organization-wide holder, an own row whose captain HR places in B ✓ (the row is the check), the delegate ✓ on A and B, the organization-wide holder narrowed by the top bar refused B, the same crew of another branch sent again not asked, a captain switch on another branch's row the leg rides → `ROW_OUT_OF_REACH` (nothing written), a caller with no crew grant not asked (G-25); the shipment form's pickup: own ✓, another branch's refused before anything is written, an own row whose captain HR places in B ✓, the delegate ✓, no crew not asked; distribution: own ✓, B and no-branch rows refused with the shipment named first, the organization-wide holder ✓ on B, a take-off ✓ by the desk, the delegate ✓; the unbranched reads: the board unchanged for the organization-wide holder (with the top bar too, a free roster car named with its driver), narrowed for the desk (rows, roster vans, rows without a van; another branch's free roster car without its driver), the delegate's both; the pool for a day and for none and «حضور الطاقم» the same to the desk as to the organization-wide holder (CP-11) |
| `apps/api/tests/integration/operations-crew-branches.spec.ts` (edited) | — | case 5: the unbranched board — the company's to the organization-wide reader, the desk's own branch to the desk; the unbranched pool the company's to both |
| `apps/web/src/modules/operations/lib/distribution-branch.spec.ts` (new) | pure | `pickAfterBranchChange` (what the boxes showed; back to the row's own crew); `keepPlacementsOn`; `switchableCaptains` (none on another branch's van); another branch's van in `takesShipments`, `resolveShipmentDrop`, `proposeByDirection` and `dropRefusalToast` |
| `apps/web/src/modules/operations/lib/dispatch-crew.spec.ts` (cases added) | pure | `dispatchCrewOptions` with the board's `looseNumbers` |
| `apps/web/src/modules/operations/pages/secured-dispatch.spec.tsx` (edited) | render, source | «تعيين طاقم التسليم»: the existing cases on the branch's reads; «الفرع» first and held; several and no default → asks, no list (since §19: opens on the default, §19.5); a crew saved from another branch still named, the lists on no crew; no «الفرع» without the grant; the branch change's clear and line, judged by what the boxes show; the branch board's line, in the branch's words |
| `apps/web/src/modules/operations/components/shipment-form-crew.spec.tsx` (new) | render, source | the form: «الفرع» before the captain's box, held; several → asks, no box (since §19: opens on the default, §19.5); no grant → no «الفرع»; an edit's crew of another branch by its names, no «الفرع»; the branch's reads and the clear; the empty line in the branch's words |
| `apps/web/src/modules/operations/lib/shipment-form.spec.ts` (case added) | pure | a crew out of reach → `shipmentSaveErrorKey` null, `errorMessage`'s words |
| `apps/web/src/modules/operations/pages/secured-distribution.spec.tsx` (edited) | render, source | the harness seeds the context and the server's read for the branch (`branchAnswerOf`); «الفرع» in the vans column, held; only the vans the server answers for the branch; the read names the branch, no branch board, no filter of its own; a failed read for the branch → the error with «إعادة المحاولة» under «الفرع», no spinner; no «للعرض فقط» while no branch is shown (several offered, none offered); the empty column in the branch's words; another branch's van a saved محصنة rides, marked, its names and its load, nothing proposed onto it; several → asks, no van (since §19: opens on the default, §19.5); no grant → not split; the branch change's take-back and toast; the captain's card's pool; the one gate (`!branchMissing`) and the opening proposals over the listed vans |
| `apps/web/src/modules/operations/operations-i18n.spec.ts` (cases added) | — | the seven new keys in both catalogs; the code's words |

### 17.6 What §17 changes in this document

Each statement below now says so and points here: the Status line; the governing rule's named
exception; §1.4 (downstream readers); X-2; DC-1; §7.2's endpoint rows; §7.9's web rows and the
secured distribution rows; §7.11's last paragraph; §12.3 case 5; §13.1 item 4; §13.2 item 7;
§13.3 (the CHANGELOG mapping); K-12; G-4; §14.3 question 1; §14.5; §15 (S9); §16.3's rows for the
three screens and "Unchanged (item 5)"; the Contents, the ID legend; §3.1 (the owner's words).

### 17.7 Gaps

| # | Gap | What §17 does until answered | Who decides |
|---|---|---|---|
| G-25 | A reader without `operationsCrew.view` who places محصنات on «توزيع المحصنات» (`operationsShipment.edit`): the screen lists him every branch's vans, and none of the three saves asks him the reach — no grant of his names the crews' branches (shipments name BANK branches, not company branches). | Unchanged for him (CP-7). Two paths, neither chosen: (a) the screen's vans and the saves need `operationsCrew.view` (he would lose the screen); (b) a branch rule from another grant, which no grant gives today. | Owner |
| G-26 | Three reads and two saves outside the three screens still reach every branch's crews: `GET /operations/secured/distribution` sent with no branch lists every branch's secured vans with their captains to a reader of the vault (`operationsVault.view`), to an organization-wide holder of the crew grant and to a reader without it — «تسليم المحصنات» reads it so; «توزيع المحصنات» sends its branch and the server answers that branch's vans (CP-3), but a reader of the vault who also holds a branch-scoped crew grant still gets the company's when he sends none; `POST /operations/assignments/shipments/:id/assign-pickup` (leg assignment, no screen calls it) takes any branch's crew row; `GET /operations/assignments/route` (`operationsCrew.view`; no screen calls it) answers any captain's day by a `captainEmployeeId` from the client — his crew rows, both specialist slots and every stop's bank branch — with no branch check (`captainRoute`, `assignment.service.ts`, receives no caller); `PUT /operations/assignments/order` (`operationsCrew.reorder`; no screen calls it) rewrites any captain's stop order by a body `captainEmployeeId` (`reorder`, no caller either), and answers with the same route; `GET /operations/standing-crew` lists every branch's standing crews (F-1). | Unchanged: the task keeps the handover and the legs as they are (CP-12), and F-1 is not asked. Narrowing them is a separate decision — for the route and the reorder it would be: pass the caller from `getCaptainRoute` and `reorderCaptainShipments`, and refuse a captain no row of the caller's crew reach holds that day before any read or write. | Owner |


---

## 18. The crew job titles, and the day box without its words (S10)

> **Superseded by §20 except JT-9** (2026-12-06, the same day). The owner replaced the job titles with
> roles set by hand (§20.1): the job-title rule of §18.1 item 2–5, JT-1…JT-8 and JT-10, §18.3, the
> refusals of §18.5 and the code of §18.6 are gone from the code (`crew-job-titles.ts` and its spec,
> `OPERATIONS_CREW_MEMBER_JOB_TITLE`, `atmCrewRoleOfJobTitle`, the title filters of the pools and the
> saves, the fold's own file); G-27 and G-28 are closed as moot. What stays is JT-9: the day box of
> both boards draws no «يوم التشغيلة». The text below is the record of what §18 built, as built.

**Built** after the merge of PR #859, as three commits (S10: the contracts, the API, the web) and this
text. It answers the owner's request of §18.1 and builds exactly what he was told would be built. It
was not run through the design-review method; every rule below cites the code that holds it and the
test that pins it (§18.6). Where it changes an earlier statement of this document, that statement now
says so and points here (§18.7).

### 18.1 The owner's words, and what he was told

**Request, 2026-12-06** (also in §3.1), with two screenshots: the bar of «لوحة التشغيلة», «يوم التشغيلة»
written beside the date; and HR's «الوظيفة» filter searched three times:

> «شيل كلمة يوم التشغيلة دى»
>
> «دى انواع القادة وانواع الاخصائيين اللى انا عاوزخم يظهر فى نقل الاموال و الصراف الالى انت مدخل عدد
> اكبر من اللى المفروض يكون موجود ف عدل الجزائيه»

(Remove the words «يوم التشغيلة». These are the kinds of leaders and of specialists I want shown on
cash transfer and on ATM; you have put in more than there should be, so fix that part.)

**The seven titles of the screenshots**, as the screen shows them — two are cut off by the screen:

| Searched | Title, as shown | Board | Kind |
|---|---|---|---|
| «قائد» | «قائد طاقم» | cash transfer | leader |
| «قائد» | «قائد طاقم صراف الى» | ATM | leader |
| «اخصائى نق» | «أخصائي نقل أموال» | cash transfer | specialist |
| «اخصائى نق» | «اخصائى نقل اموال مندوب خ…» (cut off) | cash transfer | specialist |
| «اخصائى ص» | «اخصائى صراف الى» | ATM | specialist |
| «اخصائى ص» | «اخصائى صراف الى ( تحميل )» | ATM | specialist |
| «اخصائى ص» | «اخصائى صراف الى ( موتوسيـ…» (cut off) | ATM | specialist |

**What he was told would be built** (built so; item 2's specialists narrowed by the code review of
§18, JT-1):

1. The visible words «يوم التشغيلة» leave the day box of both crew boards («لوحة التشغيلة», «لوحة تشغيلة
   الصراف الآلي»). The box is shared with other screens: only the two boards change, and the date keeps
   an accessible name.
2. One pure rule reads a job title's NAME, folded as `isAtmDepartmentName` folds a department's, and
   answers its kind: the cash-transfer leader is exactly «قائد طاقم», the ATM leader exactly «قائد طاقم
   صراف آلي» (any spelling of آلي/الى); a cash-transfer specialist is any title starting with «أخصائي نقل
   أموال», an ATM specialist any title starting with «أخصائي صراف آلي»; anything else is no crew title.
   *(As built since the code review of §18: the three specialist titles shown in full are matched
   exactly too, and only the two cut off on the screen by their start — JT-1.)*
3. The cash-transfer pool keeps its department, branch and ATM rules and offers only a cash-transfer
   leader or specialist title. Its saves refuse a person newly placed without one, with a code and
   formal-Arabic words of their own; somebody already on a row stays.
4. The ATM board and «القادة والأخصائيون» keep ATM's department rule and offer only an ATM leader or
   specialist title; the ATM save refuses anybody else newly placed. The ATM role is the one recorded
   on «القادة والأخصائيون» when there is one, else the title's — so the leaders' pool is no longer empty
   until roles are set. The roles screen shows each person's title-derived role as the default.
5. The names come from the organization catalogue by the employee's job title id, read once per
   request; a person with no job title is not crew.

### 18.2 Decisions

| # | Decision | Reason | Replaces |
|---|---|---|---|
| JT-1 | **The rule** (§18.3): the five titles the screen shows in full EXACTLY — the two leaders, «أخصائي نقل أموال», «اخصائى صراف الى» and «اخصائى صراف الى ( تحميل )»; the two it cuts off by PREFIX, their start as shown — «اخصائى نقل اموال مندوب خ» and «اخصائى صراف الى ( موتوسي» (the cut's tatweel dropped by the fold); the Arabic name only; the fold of `isAtmDepartmentName` and the brackets' spacing. | Item 2, and «انت مدخل عدد اكبر من اللى المفروض»: the owner named seven titles, so a title that only starts with a specialist's name («أخصائي نقل أموال - خزينة», «اخصائى صراف الى ( صيانة )») is not one of them. Prefixes only where the screen cuts a name off: those whole names are not known here, and their start takes them as HR wrote them without inventing the rest. The Arabic name is the one HR's list shows. | The first rule of §18: every title starting with «أخصائي نقل أموال» or «أخصائي صراف آلي», the start ending at a word's end (code review of §18, finding 1) |
| JT-2 | **Where it lives.** `packages/contracts/src/modules/crew-job-titles.ts` (exported), beside the department test; the fold `foldArabic` moved unchanged from `atm-departments.ts` to `arabic-name-fold.ts`, which the package does not export. | Operations and ATM both ask; neither imports the other (§2.3's fence unchanged). One fold, so one spelling cannot read two ways. | — |
| JT-3 | **The names.** By `DirectoryEmployee.jobTitleId` in the organization catalogue (`jobTitleRepository.findByIdsSystem`, the read «الوظيفة» already makes, Round 19), so a title is read as «الوظيفة» shows it, retired or not; an id the catalogue does not have, or none, is no crew title. Read ONCE per request: the pool reads them for the crew list and the board's seated outsiders together (`pool()`, which now draws a seated person from the crew list when he is on it and reads only the others); each cash-transfer save once (`citCrewTitled`, `operations/crew/crew-job-titles.ts`); the ATM people once (`atmCrewPeople`). | Item 5. | — |
| JT-4 | **The cash-transfer pool** (`crew-requirements.service.ts` `pool()`): the crew list (configured or fallback), the branch, ATM's staff list (S8) — then the title (`isCitCrewJobTitle`). Every reader of the pool: the board, «كشف الأطقم», «الطاقم الثابت»'s people, «إدارات العمليات»'s count, «حضور الطاقم», and the pickers' pool (§17). Somebody on a branch board's row without a crew title is named among the seated (`seated`). | Item 3. | — |
| JT-5 | **The cash-transfer saves**: the board's (`crew.service.ts` `plan`) and the standing crew's (`standing-crew.service.ts` `save`). New 422 `OPERATIONS_CREW_MEMBER_JOB_TITLE` (detail `JOB_TITLE`, then `ROW_INDEX`), asked after `…_MEMBER_ATM` and, on the board, before `…_MEMBER_NOT_OFFERED`; newly placed only (S8-7's rule). Not asked: the three picking saves of §17 (they take a crew row, they place nobody) and «كشف الأطقم»'s flag write (no placement: a flag row offers nobody the pool would not, since the pool asks the title after the list). | Item 3: "its own code + formal-Arabic words". | — |
| JT-6 | **The ATM people** (`atm/crew/crew-people.ts`): of the leader list's people in the branch who have not left, only an ATM crew title (`isAtmCrewJobTitle`) is `inCrew`; one of them seated with another title is named, `inCrew: false`, as any outsider (DA-14). The save refuses him newly placed with the existing `ATM_CREW_PERSON_REFUSED` `NOT_CREW`, and so does the roles screen's write — no new code. | Item 4. The ATM save has one "not of the crew" fact, and its words («ليس من طاقم الصراف الآلي في هذا الفرع») stay true. | — |
| JT-7 | **The ATM role**: `atmCrewRoleOf(recorded, atmCrewRoleOfJobTitle(title))` — the one recorded on «القادة والأخصائيون», else the title's (the leader title «قائد», a specialist title «أخصائي»), else a specialist (only a seated outsider is left to it). `roleRecorded` keeps its meaning (a row on the roles screen); a press of the role the title already gives records it, so it stays if the title changes. | Item 4: «so the leaders' pool is no longer empty until roles are set». | D7 for the crew (it stays for a seated outsider); K-8 |
| JT-8 | **The roles screen's words** (no logic changed): the badge «لم يُحدَّد بعد» is «حسب الوظيفة»; the counts say what is set here — «المحدَّد هنا: القادة N · الأخصائيون N · حسب الوظيفة N» (`crewRoleCounts` unchanged); the empty-branch notice names the job title. | Item 4: the badge now means "from the job title". The notice would otherwise blame only the departments. | DA-13's «لم يُحدَّد بعد» |
| JT-9 | **The day box**: `DayBox` (`components/SecuredDistributionParts.tsx`) gains the opt-in `hideLabel` (default: today's words, §10.4's rule for a shared piece); the two boards pass it. The words are not drawn; the date keeps them as its `aria-label` and tooltip, and the calendar button its own name; the box keeps its width (`w-48`, so K-6's sum at 1280 is unchanged). «توزيع المحصنات» and «تسليم المحصنات» keep their words. | Item 1: the words beside the date, on the two boards only. | — |
| JT-10 | **Not changed**: the CIT slot rule (Round 23 reads «كشف الأطقم»'s flags; G-27); the maintenance leader pickers and the count on «موظفو الصراف الآلي — قائمة القائد» (they are not crew screens: the card still counts its departments' people); Fleet's drivers; every reader after the board. | "No behaviour nobody asked for." | — |

### 18.3 The rule — `packages/contracts/src/modules/crew-job-titles.ts`

`crewJobTitleKind(name)` answers `'citLeader' | 'citSpecialist' | 'atmLeader' | 'atmSpecialist' |
null` for a title's Arabic name: one of the five titles shown in full, folded, exactly; or a name that
starts with one of the two cut-off titles as shown (JT-1); `isCitCrewJobTitle`, `isAtmCrewJobTitle` and `atmCrewRoleOfJobTitle`
read it. The name is folded by `foldArabic` (diacritics and tatweel dropped; أ إ آ ٱ → ا; ى → ي; ة →
ه; runs of spaces one; trimmed), then «( x )», «(x)» and «x(y)» are spaced alike.

| Title | Answer | Why |
|---|---|---|
| «قائد طاقم», «قائـد طاقم», «قَائِد طَاقَم» | cash-transfer leader | exactly the title, folded |
| «قائد طاقم صراف الى», «… آلي», «… آلى», «… ألي» | ATM leader | exactly the title, any spelling of آلي |
| «أخصائي نقل أموال», «اخصائى نقل اموال», «إخصائي نقل أموال» | cash-transfer specialist | exactly the title, folded |
| «اخصائى نقل اموال مندوب خ», «… مندوب خزينة» | cash-transfer specialist | starts with the cut-off title as shown |
| «اخصائى صراف الى», «… ( تحميل )», «…(تحميل)», «إخصائي صراف آلى ( تحميل )» | ATM specialist | exactly a title, folded |
| «اخصائى صراف الى ( موتوسيـ», «… ( موتوسيكل )» | ATM specialist | starts with the cut-off title as shown |
| «أخصائي نقل أموال - خزينة», «…(خزينة)», «… متدرب», «اخصائى صراف الى ( صيانة )», «… - مشرف», «إخصائي صراف آلى - تحميل», «… ( تحميل ) مسائي» | none | only starts with a specialist's name — not one of the seven (JT-1) |
| «اخصائى نقل اموال مندوب», «اخصائى صراف الى ( موتو» | none | shorter than the cut-off title |
| «قائد», «قائد طاقم نقل», «قائد طاقم صراف», «قائد طاقم صراف آلي ( تحميل )», «نائب قائد طاقم» | none | a leader is the title exactly; «قائد طاقم نقل» is judged a near miss — the owner's cash-transfer leader is «قائد طاقم» alone |
| «أخصائي», «أخصائي نقل», «أخصائي نقل موظفين», «أخصائي صراف», «أخصائي صراف آلية», «أخصائي صرافات آلية» | none | not the title, or the title's last word continues |
| «أخصائي نقل الأموال», «قايد طاقم» | none | outside the fold (the article; ي for ئ) — G-28 |
| «مشرف أخصائي نقل أموال», «سائق», «سائق نقل أموال», «فني صراف آلي» | none | does not start with a crew title |
| no title, an English name | none | item 5; HR's list shows the Arabic name |

### 18.4 What changes, per screen

| Screen | What changes | Code |
|---|---|---|
| «لوحة التشغيلة» | The bar: no «يوم التشغيلة» beside the date (JT-9). The pool: only «قائد طاقم» and «أخصائي نقل أموال…»; a person seated without one is named among the seated. The save: `OPERATIONS_CREW_MEMBER_JOB_TITLE` on a new seat, the person ringed on his row (`refused.jobTitle`). «تحميل الطاقم الثابت»: a standing member the pool does not offer is left off and counted, as before (DC-12). | `CrewBoardPage.tsx`, `pool()`, `plan()`, `lib/crew-plan.ts` |
| «الطاقم الثابت» | Its people picker: the titled only. Its save refuses a new seat without a title (the `errors.ts` words); one already on the vehicle's row stays. | `standing-crew.service.ts` `save` |
| «كشف الأطقم», «إدارات العمليات»'s count, «حضور الطاقم» | The titled only. The flag write is unchanged (JT-5). | `pool()`, `attendance()` |
| «تعيين طاقم التسليم», the shipment form, «توزيع المحصنات» | Their pool (§17) names the titled; a captain on a row without one is named among the seated, as before for an outsider. Their saves are unchanged. | `pool()` |
| «لوحة تشغيلة الصراف الآلي» | The bar: no «يوم التشغيلة» (JT-9). People: the ATM-titled of ATM's list in the branch; the role is the recorded one, else the title's — the «قائد طاقم صراف آلي» holders lead from the start. The save refuses anybody else newly placed (`NOT_CREW`); one already on a row stays, named «ليس من طاقم الصراف الآلي في هذا الفرع». | `AtmCrewBoardPage.tsx`, `crew-people.ts` |
| «القادة والأخصائيون» | The ATM-titled only, each with the title's role until one is pressed, marked «حسب الوظيفة»; the counts' and the empty notice's words (JT-8). Setting a role for anybody else: `NOT_CREW`. | `AtmCrewRolesPage.tsx`, `crew-roles.service.ts` |
| Unchanged | «توزيع المحصنات»'s and «تسليم المحصنات»'s day box; the maintenance leader pickers and their card; the CIT slot rule; the day board, the legs, the captain's app. | — |

### 18.5 Error codes and words

| Code | Status | Details | ar | en |
|---|---|---|---|---|
| `OPERATIONS_CREW_MEMBER_JOB_TITLE` | 422 | `{ field: 'employeeId', code: 'JOB_TITLE', message: <employee id> }`, then `{ field: 'rows', code: 'ROW_INDEX', message: <index> }` | وظيفة الموظف ليست من وظائف قادة نقل الأموال وأخصائييه، فلا يُعيَّن على أطقم نقل الأموال. | The employee's job title is not a cash-transfer crew leader or specialist title, so he cannot be on a cash-transfer crew. |
| `ATM_CREW_PERSON_REFUSED` `NOT_CREW` | 422 | unchanged; its documentation names the title | (unchanged) | (unchanged) |

| Key (`i18n.ts`) | ar | en |
|---|---|---|
| `operations.crewPlan.refused.jobTitle` (new) | وظيفة {{name}} ليست من وظائف قادة نقل الأموال وأخصائييه، فلا يُعيَّن على تشغيلة نقل الأموال. | {{name}}'s job title is not a cash-transfer crew leader or specialist title, so {{name}} cannot be assigned on the cash-transfer crew board. |
| `atm.crewRoles.unset` (changed) | حسب الوظيفة | By job title |
| `atm.crewRoles.counts` (changed) | المحدَّد هنا: القادة {{leaders}} · الأخصائيون {{specialists}} · حسب الوظيفة {{unset}} | Set here: leaders {{leaders}} · specialists {{specialists}} · By job title {{unset}} |
| `atm.crew.roster.emptyBranch` (changed) | لا يوجد في هذا الفرع موظفون بوظيفة قائد أو أخصائي صراف آلي في الإدارات المحددة في «موظفو الصراف الآلي — قائمة القائد» على «إعدادات الصراف الآلي». حدِّد هناك إدارة الصراف الآلي في هذا الفرع. | This branch has no employees with an ATM crew leader or specialist job title in the departments ticked in "ATM employees — the leader list" on ATM settings. Tick this branch's ATM department there. |
| `operations.crew.departments.hint` (changed by the code review of §18: the crew is the titled, JT-4) | طاقم العمليات هو مَن يحمل من موظفي هذه الإدارات وظيفة «قائد طاقم» أو إحدى وظائف «أخصائي نقل أموال» — كشف الأطقم ولوحة التشغيلة والطاقم الثابت وقادة الشحنات كلها تأخذ منهم. تُختار كل إدارة مرة واحدة فتُحتسب في كل فرع توجد فيه، بما في ذلك الفرع الذي يضيفها لاحقًا، ومَن يُعيَّن في إدارة مختارة بإحدى هذه الوظائف يظهر تلقائيًا دون أن يضيفه أحد. | The operations crew is the employees of these departments who hold a cash-transfer crew leader or specialist job title («قائد طاقم», or one of the «أخصائي نقل أموال» titles) — the crew roster, the crew board, the standing crew and the shipment captains all draw from them. Each department is chosen once and counts in every branch that has it, including a branch that adds it later; someone hired into a chosen department with one of these job titles appears without anyone adding them. |
| `atm.settings.leaders.hint` (changed by the code review of §18: the crew screens offer the titled only, JT-6; the maintenance leader list is unchanged, JT-10) | يظهر موظفو الإدارات المحددة هنا في قائمة القائد عند إغلاق الصيانة وعند تعديل التغذية أو الصيانة. أما لوحة تشغيلة الصراف الآلي و«القادة والأخصائيون» فلا تعرضان منهم إلا مَن يحمل وظيفة قائد أو أخصائي صراف آلي، كلٌّ في فرعه. | The employees of the departments ticked here are offered as the leader when maintenance is closed and when a replenishment or a maintenance is edited. Of them, the ATM crew board and Leaders and specialists offer only those with an ATM crew leader or specialist job title, each in their branch. |
| `systemAdmin.settings.descriptions.operations.crewDepartmentIds` (changed with §19: a leftover of §18 found by its review — it still said the departments' employees ARE the operations crew, JT-4) | طاقم العمليات هو مَن يحمل من موظفي هذه الإدارات وظيفة «قائد طاقم» أو إحدى وظائف «أخصائي نقل أموال»، ويُستخدم في كشف الأطقم ولوحة التشغيلة والطاقم الثابت. وتُحتسب كل إدارة في كل فرع توجد فيه. وإن لم تُحدَّد أي إدارة، يقتصر الكشف على المسجَّلين فيه سابقًا ممن يحملون إحدى هذه الوظائف، ولا يظهر الموظفون الجدد. | The operations crew is the employees of these departments who hold a cash-transfer crew leader or specialist job title («قائد طاقم», or one of the «أخصائي نقل أموال» titles), used by the roster, the crew board and the standing crew. Each department counts in every branch that has it. When none is chosen, the roster keeps only people already on it who hold one of these titles, and new hires do not appear. |
| `systemAdmin.settings.descriptions.atm.maintenanceLeaderDepartmentIds` (changed with §19: a leftover of §18 — it still said the departments' employees appear on the ATM crew board, JT-6; the maintenance leader list unchanged, JT-10) | يظهر موظفو هذه الإدارات في قائمة القائد عند إغلاق الصيانة وعند تعديل التغذية أو الصيانة. أما لوحة تشغيلة الصراف الآلي و«القادة والأخصائيون» فلا تعرضان منهم إلا مَن يحمل وظيفة قائد أو أخصائي صراف آلي، كلٌّ في فرعه. إذا لم تُحدَّد أي إدارة، تُستخدم إدارة الصراف الآلي باسمها. | Employees of these departments are offered as the leader when maintenance is closed and when a replenishment or maintenance is edited. Of them, the ATM crew board and Leaders and specialists offer only those with an ATM crew leader or specialist job title, each in their branch. When none is chosen, the department named ATM is used. |

`operations.crewPlan.day` («يوم التشغيلة») is kept: it is the date's `aria-label` and tooltip.

**The server's own descriptions of the same two settings** (since the code review of §19, finding 3).
`GET /settings` sends each declaration's `description` as `definition.description`
(`platform/settings/settings.service.ts`), and the System settings row prints it whenever the catalog
has no words for the key (`system-admin/settings/components/SettingRow.tsx`). Both declarations still
made the claim the two catalog rows above corrected; they now say the same:

- `operations.crewDepartmentIds` (`apps/api/src/modules/operations/operations.settings.ts`): the
  departments' employees holding a cash-transfer crew leader or specialist job title
  (`isCitCrewJobTitle`) are the operations crew; the fallback keeps whoever already holds a
  crew-requirements row and one of these titles (JT-4).
- `atm.maintenanceLeaderDepartmentIds` (`apps/api/src/modules/atm/atm.settings.ts`): the leader
  pickers unchanged (JT-10); the ATM crew board and «القادة والأخصائيون» only those holding an ATM
  crew leader or specialist job title (`isAtmCrewJobTitle`), each in their branch (JT-6).

### 18.6 Code and tests

- Contracts: `src/modules/crew-job-titles.ts` (new), `src/modules/arabic-name-fold.ts` (new, the fold
  moved), `src/modules/atm-departments.ts` (imports the fold), `src/modules/atm-crew.ts`
  (`atmCrewRoleOf`'s second argument), `src/errors/index.ts`, `src/index.ts`.
- API: `operations/crew/crew-job-titles.ts` (new, `citCrewTitled`), `crew/crew-requirements.service.ts`
  (`pool()`), `crew/crew.service.ts` (`plan`), `standing-crew/standing-crew.service.ts` (`save`);
  `atm/crew/crew-people.ts`, `atm/crew-roles/crew-roles.service.ts` and `atm/crew/crew.service.ts`,
  `atm/crew/crew-plan-checks.ts` (comments); since the code review of §19, the two settings'
  registry descriptions, `operations/operations.settings.ts` and `atm/atm.settings.ts` (§18.5).
- Web: `components/SecuredDistributionParts.tsx` (`hideLabel`), `pages/CrewBoardPage.tsx`,
  `atm/pages/AtmCrewBoardPage.tsx`, `atm/pages/AtmCrewRolesPage.tsx` (comments), `lib/crew-plan.ts`,
  `shared/lib/errors.ts`, `platform/localization/i18n.ts`.

| Spec | Seam | Covers |
|---|---|---|
| `packages/contracts/src/modules/crew-job-titles.spec.ts` (new, 69 cases) | pure | the seven titles as shown; each kind in several spellings (hamza, ى, tatweel, diacritics, spaces, brackets); the two cut-off titles continued; the near misses of §18.3, a title that only starts with a specialist's name among them; nothing, spaces, an English name; the board and the ATM role of each |
| `packages/contracts/src/modules/atm-crew.spec.ts` (case added) | pure | `atmCrewRoleOf`: the title's role when none is recorded, the recorded one over it, else a specialist |
| `apps/api/src/modules/atm/crew/crew-people.spec.ts` (edited, 5 cases added) | `vi.mock` of the directory, the catalogue, the source, the roles | another title, none, or a title the catalogue lacks: not crew; seated without one: named `inCrew: false`, read from the list; the title's role, the leader first; the recorded role over it; the titles read once |
| `apps/api/tests/integration/crew-job-titles.spec.ts` (new, 16 cases) | real HTTP, RBAC, database | the branch pool, «كشف الأطقم», the pickers' pool for a day and «حضور الطاقم»: the three cash-transfer titled only (not «سائق», no title, an ATM title); the fallback asks the title too; the board's save refuses another title, none and an ATM title on the row that placed him, ATM's staff keep `…_MEMBER_ATM`, the titled save; the standing crew's save; somebody already on a board row stays and is named among the seated, moved to another row he is refused; the standing crew keeps him; the ATM board: the four ATM-titled of ATM's department only, the role from the title, the save refusing another title, none and a cash title (`NOT_CREW`) and the title's leader in a specialist slot (`WRONG_SLOT`), somebody already on a row kept and named; «القادة والأخصائيون»: the four with their title's role, a recorded role over it on the screen and the board, a role refused for another title or none |
| `operations-crew-atm-separation.spec.ts`, `operations-crew-atm-separation-no-atm.spec.ts`, `operations-crew-branches.spec.ts`, `operations-crew-departments.spec.ts`, `operations-crew-pickers.spec.ts`, `operations-crew-plan.spec.ts`, `operations-crew-armed.spec.ts`, `operations-distribution.spec.ts`, `operations.spec.ts`, `atm-crew-board.spec.ts`, `atm-crew-roles.spec.ts` (fixtures) | — | their crew people hold one of the owner's titles (synthetic codes): «أخصائي نقل أموال» or «قائد طاقم» on cash transfer, «اخصائى صراف الى» on ATM; the separation spec's both-sides case swaps two people's titles for its run |
| `apps/web/src/modules/operations/components/crew-board-head.spec.tsx` (edited, 2 cases added) | render, source | the bar without «يوم التشغيلة» in both languages, the date's `aria-label`; the shared box: its words by default, none with `hideLabel`, the name kept |
| `crew-round32.spec.tsx`, `atm/atm-crew-board-page.spec.tsx` (edited, 1 case added) | source, render | the pinned `<DayBox … hideLabel />`; the ATM bar without the words, in both languages |
| `operations/lib/crew-plan.spec.ts`, `operations/operations-i18n.spec.ts` (cases added) | pure | `planRefusal` for `OPERATIONS_CREW_MEMBER_JOB_TITLE` (`jobTitle`) and its words; the key in both catalogs; the code's `errors.ts` words; «إدارات العمليات»'s hint in both languages (code review of §18); its System settings description in both languages (with §19) |
| `atm/atm-i18n.spec.ts` (case added, code review of §18; one more with §19) | pure | the leader list card's hint in both languages: the crew screens offer only the ATM crew titles; its System settings description in both languages (with §19) |
| `atm/atm-crew-roles-page.spec.tsx` (edited) | render | the badge «حسب الوظيفة» on a specialist and on a leader by title; the counts' and the empty notice's words in both languages |
| `apps/api/src/modules/operations/operations.settings.spec.ts`, `apps/api/src/modules/atm/atm.settings.spec.ts` (new, code review of §19) | pure, the settings registry | each registry description names its title condition (`isCitCrewJobTitle`, the fallback too; `isAtmCrewJobTitle` for the two ATM crew screens); the old "ARE the operations crew" gone |

### 18.7 What §18 changes in this document

Each statement below now says so and points here: the Status line; §3.1 (the owner's words); §5.4
and §5.5 (the people); §5.6's «No row» row; DA-13; §10.13; App. A.4's two rows; K-8 (closed);
§13.1 item 7 (new); §13.2 item 6; §13.3 (the CHANGELOG mapping); §14.5; the Contents and the ID
legend; and, with §19, App. A.4's description row and the Review log's finding 2 (the two System
settings descriptions, §18.5); since the code review of §19, §18.5's note on the server's own
registry descriptions of the same two settings and §18.6's code and specs.

### 18.8 Gaps

Both closed as moot by §20: no job title decides anything (RM-1, RM-4), so neither the CIT role's
source (G-27: the marks of «كشف الأطقم», now the only role, RM-2) nor a title's spelling (G-28) is a
question any more.

| # | Gap | What §18 does until answered | Who decides |
|---|---|---|---|
| G-27 | **The cash-transfer role does not follow the title.** The CIT slot rule (Round 23) reads «كشف الأطقم»'s «قائد» / «أخصائي» flags (`crewRolesOf`): a «قائد طاقم» with no «قائد» flag is a specialist there, refused in the captain's slot (`OPERATIONS_CREW_MEMBER_WRONG_SLOT`) until his flag is ticked, and a «أخصائي نقل أموال» ticked «قائد» may lead. The owner named the leader kinds of both boards; what he was told for cash transfer (§18.1 item 3) is who appears, and for ATM (item 4) the role too. | Unchanged: the flags decide the CIT slots (JT-10). Two paths, neither chosen: (a) the title sets the CIT role where no flag is recorded, as on ATM; (b) the flags stay the only CIT role. | Owner |
| G-28 | **Spellings outside the fold, and the cut-off titles' reach.** The rule reads names: «قايد طاقم» (ي for ئ) and «أخصائي نقل الأموال» (with the article) are no crew title; and any title starting with one of the two cut-off titles as shown («اخصائى نقل اموال مندوب خ», «اخصائى صراف الى ( موتوسي») is crew, whatever follows (the price of their whole names not being known). A title that only starts with a full specialist name is not crew (JT-1, since the code review of §18). | §13.1 item 7 lists every job title with the rule's answer before the deploy; a title the owner calls crew that the rule refuses is renamed in HR or brought to him, never guessed into the rule. | Data check, then owner |

---

## 19. The crew pages open on a branch (S11)

**Built** on 2026-12-06, after §18, as three commits (S11: the rule with its API cases, the six
screens, and the two System settings descriptions §18 had left) and this text. It answers the
owner's request of §19.1 and builds exactly what he was told. It was not run through the
design-review method; every rule below cites the code that holds it and the test that pins it
(§19.5). Where it changes an earlier statement of this document, that statement now says so and
points here (§19.6). It **supersedes re-run Z3** (§3.2).

### 19.1 The owner's words, and what he was told

**Request, 2026-12-06** (also in §3.1), naming two addresses:

> «atm/crew-board?branch=… atm/crew-roles?branch=… مش عاوز انا لما اختار الفرع يجيب الداتا انا عاوز
> يجيب على طول على حسب الفرع بتاعه مش لما يختار فاهم على حسب اللى مسموح يجيب الداتا لو اكتر من فرع
> يقدر يفلتر»

(I do not want the data to come only when I choose the branch: I want it to come at once, by his
branch, not when he chooses — understood? It brings the data by what he is allowed; with more than one
branch, he can filter.)

**Asked** whether the cash-transfer side should do the same, **2026-12-06:** «أيوه اعمل نفس الكلام في
نقل الأموال» (yes, do the same on cash transfer).

**What he was told would be built** (built so):

1. These pages open WITH DATA at once, without the user choosing a branch: `/atm/crew-board`,
   `/atm/crew-roles`, `/operations/crew-board`, and the three crew-picking screens of §17 («تعيين طاقم
   التسليم», the shipment form, «توزيع المحصنات»).
2. The branch a page opens on, when the address names no offered branch: (1) the top bar's branch when
   it is among the offered branches (as before); (2) else the user's own HR branch when it is offered;
   (3) else the FIRST offered branch — the first entry of «الفرع» as the list shows it. Never none
   when at least one branch is offered; with none offered the page behaves as before.
3. One branch offered: that branch (as before). A branch in the address that is offered still wins
   (as before).
4. «الفرع» stays on every one of these pages, so a user with several branches can switch («لو اكتر من
   فرع يقدر يفلتر»).

### 19.2 Decisions

| # | Decision | Reason | Replaces |
|---|---|---|---|
| OB-1 | **The rule, in one place.** `branchChoices(ctx, readable, canPlan)` (`apps/api/src/shared/base/branch-scope.ts`) answers `defaultBranchId` = `ctx.activeBranchId` when `readable` holds it; else `ctx.branchId` — the caller's organizational placement, his HR branch (`shared/types/index.ts`, `AuthContext.branchId`) — when `readable` holds it; else `readable[0]`; `null` only for `readable: []`. The three contexts call it as before: the ATM board's and roles' (`GET /atm/crew-board/context`), the CIT board's, and the pickers' — the same CIT context (`GET /operations/crew-board/context`, CP-2). `resolveWorkBranch` is not changed. | Items 1–3. One rule for every one-branch crew screen (R-1). | Re-run Z3 (no home step; several and no top bar → none), superseded by the owner: «مش عاوز انا لما اختار الفرع يجيب الداتا انا عاوز يجيب على طول على حسب الفرع بتاعه … لو اكتر من فرع يقدر يفلتر» and «أيوه اعمل نفس الكلام في نقل الأموال». |
| OB-2 | **"The first" is the select's first entry: the server picks, the screen keeps the server's order.** Both contexts list the readable branches in the top bar's order, by code (`branchService.options()` sorts by `code`, unique among live branches — `ux_code`, `platform/organization/shared/org-unit.ts` — so the order is fixed; `crewReadableBranches`, `atmCrewReadableBranches` filter that list), and every screen draws `branches` as they come, unsorted (`CrewBoardPage.tsx`, `AtmCrewBoardPage.tsx`, `AtmCrewRolesPage.tsx`, `CrewBranchSelect`). Each context now picks the default among the branches its answer names (`named`, in `getCrewContext` and `atmCrewService.context`), so the default is always an entry of the select. | Item 2 step 3: the same order on the server and the screen. | — |
| OB-3 | **No screen waits for a choice.** `pickBoardBranch(param, context)` (`apps/web/src/modules/operations/lib/crew-branch.ts`): the address's branch when offered, else `context.defaultBranchId`, else the first offered — the same last step on the same list, for an answer that names no default while it offers branches (the server sends none) — else null. `branch === null` is therefore only the context still out, its refusal, or no branch offered. The lines that asked for a choice were unreachable and are removed with their keys (`operations.crewPlan.branchChoose`, `atm.crew.branchChoose`, `operations.crewBranch.choose`); «اختر الفرع» (`branchSelect`) stays as the select's placeholder in those three states. | Items 1–3. | §10.1 step 4's "`branch === null` with several offered"; CP-2's "else none, and the screen asks"; CP-6's "Several offered and no default" |
| OB-4 | **«الفرع» is unchanged on every screen**: listed by code, held when fewer than two are offered, open when several; a change still goes through the leave dialog on the boards (§10.1 step 7) and clears the pick on the picking screens (CP-4). On the boards the remembered `?branch=` (§10.1 step 3) still restores the branch last shown: an offered branch in the address wins (item 3). | Item 4. | — |
| OB-5 | **Never a security fact.** Where a page opens decides no read: every read and save is still checked against the caller's grants (`requireCrewReadable`, `requireAtmCrewReadable`, the saves of §7.6, §8.7 and §17.3). A home branch the caller may not read is never the default: step 2 asks `readable`. | «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية». | — |
| OB-6 | **ATM's linked branches.** The module's refiner has already moved a caller placed in a linked source to its target on `/atm` (§8.5), so the home step opens on the target, the branch the select lists. | §8.5. | — |
| OB-7 | **Not changed:** `resolveWorkBranch` and every page outside the six (settlements, the map and the register keep their own choice); the reads, the saves and their checks; `resolvePlanBranch` (DC-1: a save that names no branch is filed under the one plannable branch, else refused); D1 as quoted (§3.2) — an organization-scoped user still picks another branch in «الفرع», once the page has opened on one. | The request names these six screens only. | — |

### 19.3 What changes, per screen

| Screen | Before | Now |
|---|---|---|
| «لوحة التشغيلة» (`/operations/crew-board`) | Several branches offered, no top bar branch, no offered `?branch=`: «اختر الفرع» in the select, «اختر فرعًا لعرض تشغيلته.», no grid, pools or acts | Opens on the default (top bar → own branch → first); the grid, the pools and the acts drawn; «الفرع» open to switch |
| «لوحة تشغيلة الصراف الآلي» (`/atm/crew-board`), «القادة والأخصائيون» (`/atm/crew-roles`) | The same, in ATM's words; no table | The same as above; the board's grid, the roles' table |
| «تعيين طاقم التسليم», the shipment form (create), «توزيع المحصنات» | «اختر الفرع لعرض طواقمه.»; no crew box; no van, no act | The default branch's crews listed at once; «الفرع» kept |
| Any of them with one branch offered, an offered branch in the address, or none offered | — | As before |

### 19.4 Code

- API: `apps/api/src/shared/base/branch-scope.ts` (`branchChoices`),
  `apps/api/src/modules/operations/crew/crew.controller.ts` (`getCrewContext`),
  `apps/api/src/modules/atm/crew/crew.service.ts` (`context`). Contracts: the doc comments of
  `defaultBranchId` on `OperationsCrewContextDto` (`packages/contracts/src/modules/operations.ts`) and
  `AtmCrewContextDto` (`packages/contracts/src/modules/atm-crew.ts`).
- Web: `operations/lib/crew-branch.ts` (`pickBoardBranch`), `operations/components/CrewBranchPick.tsx`
  (`CrewBranchPrompt`), the no-branch line of `operations/pages/CrewBoardPage.tsx`,
  `atm/pages/AtmCrewBoardPage.tsx` and `atm/pages/AtmCrewRolesPage.tsx`; comments in
  `AssignDeliveryCrewDialog.tsx`, `ShipmentFormDialog.tsx` and `SecuredDistributionPage.tsx`;
  `platform/localization/i18n.ts` (three keys removed). `operations/lib/distribution-branch.ts` has no
  path that waits for a choice (it rebases a pick after a change) and is not changed.

### 19.5 Tests

| Spec | Seam | Covers |
|---|---|---|
| `apps/api/src/shared/base/branch-choices.spec.ts` (the default block rewritten, 8 cases) | pure | the top bar's branch offered, before the home branch; the top bar's not offered and home offered → home; no top bar, home offered → home, not the first; home not offered → the first in the order given; placed nowhere → the first; one branch → it; none → null; an organization-wide caller reading every active branch → home, else the first |
| `apps/api/tests/integration/operations-crew-branches.spec.ts` case 1 (edited) | real HTTP, RBAC, database | the organization-wide planner placed nowhere → A, the first of [A, B, C]; a new persona, an organization-wide reader placed in B → B (with the top bar C → C); the A+B delegate placed in A → A |
| `apps/api/tests/integration/atm-crew-board.spec.ts` cases 3 and 6 (edited) | real HTTP, RBAC, database | placed nowhere → A (the first of [A, B]); placed in A → A; an organization-wide viewer placed in B → B; the A+B delegate → A, with the top bar B → B; nothing offered → `{ branches: [], defaultBranchId: null }` |
| `apps/api/tests/integration/operations-crew-pickers.spec.ts` case 0 (new) | real HTTP, RBAC, database | the pickers' context: the A+B delegate → A, and A's crews read at once with it; with the top bar B → B; the organization-wide holder placed nowhere → A |
| `apps/web/src/modules/operations/lib/crew-branch.spec.ts` (edited) | pure | the context's default over the first; an answer without a default → the first offered; nothing offered or no answer → null |
| `operations/components/crew-board-head.spec.tsx`, `atm/atm-crew-board-page.spec.tsx`, `atm/atm-crew-roles-page.spec.tsx`, `operations/components/shipment-form-crew.spec.tsx`, `operations/pages/secured-dispatch.spec.tsx`, `operations/pages/secured-distribution.spec.tsx` (edited) | render | several branches, no offered branch in the address: the default branch's grid, table, crews or vans drawn with no choice; «الفرع» open with both, the default selected, no «اختر الفرع»; an answer without a default → the first; the cases that pinned the old "several and none chosen" line replaced |
| `operations/operations-i18n.spec.ts`, `atm/atm-i18n.spec.ts` (cases added) | pure | the three keys that asked for a branch gone from both catalogs |
| `operations/pages/secured-dispatch.spec.tsx`, `operations/components/shipment-form-crew.spec.tsx` (a case each, code review of §19) | source | «تعيين طاقم التسليم»'s header states OB-1 (the top bar's branch, else the caller's own, else the first listed) and no "else the reader chooses"; neither file's §19 note says the default is only the caller's branch |

### 19.6 What §19 changes in this document

Each statement below now says so and points here: the Status line; the Contents; the ID legend; §3.1
(the owner's words); §3.2 (re-run Z3's row, and D1's row of "How this spec applies them" — since the
code review of §19); §7.1 (`branchChoices`); §7.3; §8.5; §10.1 (the rule and step 4); §10.2.1 ("No
branch shown"); §10.8 item 4; §10.17 (the notices); §12.2 (`branch-choices.spec.ts`); §12.3 case 1;
§12.4 case 3; §13.3 (the CHANGELOG mapping); §14.5; §15 (S11); CP-2, CP-6, §17.4, §17.5; App. A.1,
App. A.3; App. B.2; the Review log ("Superseded"). With it, for the two System settings descriptions
§18 had left: §18.5–§18.7, App. A.4 and the Review log's finding 2 of the code review of §18; and,
since the code review of §19, the server's own registry descriptions of the same two settings
(§18.5, §18.6).

### 19.7 Gaps

None new. The request names the six screens; the other one-branch pages (ATM settlements, the map,
the register) keep `resolveWorkBranch` or their own choice (OB-7).

---

## 20. The crew roles set by hand (S12)

**Built** on 2026-12-06, after §19, as two commits (S12: the contracts and the API, then the web) and
this text. It answers the owner's words of §20.1, which replace §18's job titles the same day, and
builds what he was told. It was not run through the design-review method; every rule below cites the
code that holds it and the test that pins it (§20.6). It **supersedes §18 except JT-9** (the day box
keeps no «يوم التشغيلة»), **D7 for the pools**, makes **K-8 intended**, and closes **G-27 and G-28 as
moot**. Where it changes an earlier statement of this document, that statement now says so and points
here (§20.7).

### 20.1 The owner's words, and what he was told

**2026-12-06** (also in §3.1, RH-cit…RH-atm), in this order:

1. Asked whether the cash-transfer role should come from the job title like ATM's:
   > «احنا عاملين ان الاداره اللى يعلم عليها الناس اللى فيها تظهر فى التشغيله عمتا ايا كان الاداره ايه
   > / طب دلوقتى المفروض هو محدد نقل اموال ك اداره انت بقى المفروض تروح تشوف القادة والاخصائيين وتعلم
   > عليهم فى الشاشة عشان يظهر سواء اى ايا كان بقى المسمى اخصائى اول او تانى او اوا او المهم انه
   > اخصائى و لو قائد علم عليها ائ فهمت ؟»

   (We made it so that the department one ticks shows its people on the board, whatever the
   department. Now cash transfer is set as a department: you go to the leaders and specialists and
   mark them on the screen so they show, whatever the title — first or second specialist or whatever;
   what matters is that he is a specialist, and if he is a leader, mark that. Understood?)
2. Asked to confirm a title-prefix reading:
   > «وممكن الادراه مفيهاش قائد ولا اخصاشى بس يظهر بقى operations/requirements / وانا اللى احدد مين قائد
   > ومين اخصائى / فى نقل الاموال بس / قولى انت فهمت ايه»

   (The department may have neither a leader nor a specialist, but it shows on operations/requirements,
   and I am the one who sets who leads and who is a specialist — on cash transfer only. Tell me what
   you understood.)
3. **Told back:** cash transfer — every person of the department ticked on «إدارات العمليات» shows on
   «كشف الأطقم» (`/operations/requirements`) whatever his job title; the owner marks «قائد» /
   «أخصائي» / «قائد أخصائي» by hand; on the board the leaders' column holds those marked leader and
   the specialists' column those marked specialist; an UNMARKED person does not show on the board
   until marked (a change: before, he showed under «الأخصائيين»). Answer:
   > «الصراف الالى برضو عاز شاشة يحدد القائد والاخصائى»

   (ATM too wants a screen to set the leader and the specialist.)
4. **Told** ATM the same, with departments. Answer:
   > «لا بس الصراف الالى مش هيختار ادارات هيعلم على الناس بس اللى عنده ان يكون قائد او اخصائى»

   (No — ATM will not choose departments; it will only mark the people it has as leader or
   specialist.) ATM's people stay its own staff, exactly as resolved before §18 (`atmStaffDepartmentIds`
   / the leader list's source, «موظفو الصراف الآلي — قائمة القائد», unchanged); he only marks each on
   «القادة والأخصائيون».

**What he was told would be built** (the final message; built so): no job title anywhere on either
side; cash transfer — the ticked department decides who is in «كشف الأطقم», and he marks the roles
there; ATM — its people as they are, and he marks the roles on «القادة والأخصائيون»; on both boards an
unmarked person does not show until marked; the removal of «يوم التشغيلة» (§18 JT-9) and the default
branch (§19) stay.

### 20.2 Decisions

| # | Decision | Reason | Replaces |
|---|---|---|---|
| RM-1 | **No job title, anywhere.** §18's rule is removed whole: `packages/contracts/src/modules/crew-job-titles.ts` (and its spec and export), `apps/api/src/modules/operations/crew/crew-job-titles.ts`, the title filters and refusals in `crew-requirements.service.ts` `pool()`, `crew.service.ts`, `standing-crew.service.ts`, `atm/crew/crew-people.ts`, `crew-plan-checks.ts`, `atm/crew/crew.service.ts`, `crew-roles.service.ts`; `OPERATIONS_CREW_MEMBER_JOB_TITLE` and its words; `atmCrewRoleOfJobTitle` and `atmCrewRoleOf`'s title argument. Each file §18 changed only for the title is back to its pre-§18 code. The fold goes back into `atm-departments.ts` (nothing else needs it) and `arabic-name-fold.ts` is gone. | Items 1–4: «سواء اى ايا كان بقى المسمى». | JT-1…JT-8, JT-10; §18.3 |
| RM-2 | **Cash transfer — the pools hold the marked only.** The pool (`pool()`: «كشف الأطقم», the board, «الطاقم الثابت», «حضور الطاقم», the pickers) is S8's again: the ticked departments (or the fallback), the branch, never ATM's staff. «كشف الأطقم» lists everyone of it, its flags editable as before. On the board's and «الطاقم الثابت»'s pools (`listPool` / `planPoolOf`, `apps/web/src/modules/operations/lib/crew-plan.ts`): «القادة» = ticked «قائد» (the captain-specialists last, Round 23 unchanged); «الأخصائيون» = ticked «أخصائي» and not «قائد»; ticked neither, or no requirements row = neither (`isCrewRoleMarked`). No slot's list offers him (`slotPickList`), and «تحميل الطاقم الثابت» leaves him off as a wrong seat (`standingForDay`). Somebody already seated stays drawn on his seat, and moves to no other seat by any gesture — a drop, a pick, «ضع هنا», «تبديل», a captain's move on «الطاقم الثابت» — nor is his row without a van given one (`mayBeSeatedAnew`, `mayTakeNewSeat`; the code review of §20, finding 3); his held seat in «قائد الطاقم» is worded as his own (`heldWordsOf`, finding 4). The first board's `CrewPools` / `splitPool` (`lib/crew-board.ts`), which no page draws today, follow the same rule. | Items 1–3. | §5.6's «No row» for CIT (Round 23 read him as a specialist) |
| RM-3 | **Cash transfer — the saves.** Round 23's slot rule now reads only the marks (`crewMarksFitSlot`, contracts): nobody marked neither takes a slot newly — `OPERATIONS_CREW_MEMBER_WRONG_SLOT`, `NOT_A_CAPTAIN` in the captain's slot (as before) and `NOT_A_SPECIALIST` in a specialist's. The board's and the standing crew's saves (`crew-roles.ts` `refuseWrongSlots`); somebody already in that slot of that row stays. No new code: the two detail codes are true of him («ليس قائدًا», «ليس أخصائيًا»); the words of `refused.notSpecialist` and `errors.ts`'s `WRONG_SLOT` say so (§20.5). | Item 3: an unmarked person "does not show on the board" — the save agrees with the pools, as S8 and DC-9 do. The build instructions assumed Round 23 already refused him; it did not: `crewRoleOf` reads him as a specialist, and a specialist's slot took him (deviation recorded here). | Round 23's "nobody ticked is a specialist" for a NEW seat |
| RM-4 | **ATM — the people as before §18.** `atmCrewPeople` (`crew-people.ts`) is its pre-§18 self: the leader list's people of the branch, not exited, whatever their title; the roles screen lists every one of them. The role is ONLY the one recorded on «القادة والأخصائيون» (`atmCrewRoleOf(recorded)`, D7's specialist only for a seat he already holds). **Since §21 (RT-4):** while `atm.crewJobTitleIds` holds titles, the people are their holders instead. | Item 4. | JT-6, JT-7 |
| RM-5 | **ATM — the pools.** `atmCrewMember` gives «أخصائي» only when it is recorded, so an unrecorded person holds neither mark: he is in neither pool (the shared `planPoolOf`) and no slot's list offers him (`atmSlotPickList`); seated, he still reads red (D7), and moves to no other seat by a drop, a pick, «ضع هنا» or «تبديل» (`atmResolveDrop`'s `recorded`, the code review of §20, finding 3). B2 stands: the leader's slot takes a leader or a specialist, a specialist's slot a specialist only. **Since §21 (RT-7):** the leader's slot takes a reserve too, a specialist's slot never. | Item 4. | D7 for the pools |
| RM-6 | **ATM — the save.** A person newly placed who is of the crew but has no role recorded is refused: `ATM_CREW_PERSON_REFUSED` with the NEW detail code `NO_ROLE` (`crew-plan-checks.ts` step 5, after `ON_LEAVE`, before `WRONG_SLOT`); somebody already on that seat stays. A new code, because `NOT_CREW` («ليس من طاقم الصراف الآلي في هذا الفرع») and `WRONG_SLOT` («قائد، فلا يوضع في خانة الأخصائي») are not true of him; its words point to «القادة والأخصائيون». | Item 4; the save agrees with the pools. | — |
| RM-7 | **«القادة والأخصائيون»** lists every ATM person of the branch, the counts as before §18 («القادة N · الأخصائيون N · لم يُحدَّد N»), an unrecorded person on «أخصائي» with the badge «لم يُحدَّد بعد» (the pre-§18 words), and — while anybody is not set — the line «مَن لم يُحدَّد دوره بعد لا يظهر على لوحة تشغيلة الصراف الآلي حتى يُحدَّد قائدًا أو أخصائيًا.» **Since §21 (RT-13):** three roles, four counts with «الاحتياطي N», and the line names the reserve. | Item 4; the screen must say what an unset person means now. | JT-8 |
| RM-8 | **The hints.** On cash transfer, a pool of the board or «الطاقم الثابت» that is empty because nobody on the roster is ticked for it says so — «لا يظهر بين القادة إلا مَن عُلِّم «قائد» في «كشف الأطقم»، ولا يوجد أحد كذلك بعد.» and the specialists' own — with a link to «كشف الأطقم» (`CrewPoolMarksHint`, through `CrewPlanPool`'s opt-in `emptyHint`); the first board's `CrewPools` says the same in both columns. On ATM, with the branch's crew but nobody of it recorded, both pools say so and link to `/atm/crew-roles?branch=` («تحديد القادة والأخصائيين»); an empty specialists' pool otherwise says where they are set («لا يوجد أخصائيون — يُحدَّدون في «القادة والأخصائيون»»). | Items 3–4: the boards now wait for the marks (K-8), and a pool empty for that reason must say why. The build instructions named the hint `operations.crew.pools.noCaptainsFlagged` as on the board; it was drawn only by the first board's `CrewPools`, which no page uses — so the live pools gained the opt-in prop to say it (deviation recorded here). | — |
| RM-9 | **Not changed:** the pool's department, branch and ATM rules (S8); «كشف الأطقم»'s flag write; «حضور الطاقم» and the three crew-picking screens (they read the pool, not the pools); the leader pickers of maintenance; the day box (JT-9); where a page opens (§19); every reader after the board. | "No behaviour nobody asked for." | — |

### 20.3 What changes, per screen

| Screen | Now | Code |
|---|---|---|
| «كشف الأطقم» (`/operations/requirements`) | Everybody of the ticked departments in reach, whatever his title (as before §18); the flags as before. | `pool()` |
| «لوحة التشغيلة» | «القادة» the ticked «قائد» (blue last), «الأخصائيون» the ticked «أخصائي» alone; the unmarked in neither, in no slot's list; a pool empty for want of marks says so with a link to «كشف الأطقم». The save refuses the unmarked newly placed in any slot, and so does every gesture (the review's finding 3): seated, he moves to no other slot or row, and his row without a van gets none, said in his own words (`vanNoRoleWho`) whichever slot he holds. The bar keeps no «يوم التشغيلة». | `listPool`, `slotPickList`, `CrewPoolMarksHint`, `refuseWrongSlots`, `resolveDrop` (`marked`), `SwapRules.marked` |
| «الطاقم الثابت» | The same pools and hint; its save the same refusal, and its gestures — a captain's riders included — the same rule. | `StandingCrewPage.tsx`, `refuseWrongSlots`, `mayTakeNewSeat` |
| «تحميل الطاقم الثابت» on the board | Somebody unmarked is left off and counted as a seat that does not fit him. | `standingForDay` |
| «لوحة تشغيلة الصراف الآلي» | People: ATM's staff of the branch, whatever their title (since §21, RT-4: the holders of the ticked titles while any is ticked; the reserves, §21.5). Pools: the recorded only; nobody recorded → both pools say so with a link to «القادة والأخصائيون». The save refuses an unrecorded person newly placed (`NO_ROLE`), and so does every gesture: a drop, a pick or «ضع هنا» in `NO_ROLE`'s words (its toast), «تبديل» in `swap.reason.noRole`'s and the slot under a drag in `wrongSlot.over.noRole`'s (§20.5; the second review of §20's fixes, finding 2). The bar keeps no «يوم التشغيلة». | `atmCrewMember`, `atmSlotPickList`, `personRefusalDetails`, `atmResolveDrop` (`recorded`), `SwapRules.marked` |
| «القادة والأخصائيون» | Every ATM person of the branch; «لم يُحدَّد بعد» for the unrecorded; the counts as before §18; the line that the unset are not on the board. *Since §21: three roles, four counts, the source line (§21.8).* | `AtmCrewRolesPage.tsx` |
| «إدارات العمليات», «موظفو الصراف الآلي — قائمة القائد», System settings | The hints and descriptions say the new rule (§20.5; the leader card's hint and its System settings description reworded again by §21.7). | `i18n.ts`, `operations.settings.ts`, `atm.settings.ts` |

### 20.4 The rule, in code

- Contracts: `isCrewRoleMarked(requirements)` — «قائد» or «أخصائي» ticked; `crewMarksFitSlot(requirements,
  slot)` — `isCrewRoleMarked` and Round 23's `fitsCrewSlot(crewRoleOf(…), slot)`
  (`packages/contracts/src/modules/operations.ts`). `crewRoleOf` is unchanged: it still colours a seat
  (a seated unmarked person reads red, as before).
- API: `crewRolesOf` reads the marks (`{ isCaptain, isSpecialist }`) once per save, `refuseWrongSlots`
  asks `crewMarksFitSlot` (`apps/api/src/modules/operations/crew/crew-roles.ts`) — by the id in
  lower case, the stored ids' own, whatever the case the client sent (the code review of §20,
  finding 2); `personRefusalDetails` asks `roleRecorded`
  (`apps/api/src/modules/atm/crew/crew-plan-checks.ts`).
- Web: `planPoolOf` returns `PlanPool | null`; `slotPickList`, `standingForDay`, `atmSlotPickList`,
  `atmCrewMember`, `poolKindOf` / `splitPool` read the marks; `CrewPlanPool` gains the opt-in
  `emptyHint` (default: today's empty line).
- Web, every gesture that seats somebody anew (the code review of §20, finding 3): CIT —
  `mayBeSeatedAnew(member)` and `mayTakeNewSeat(member, slot)` (`lib/crew-plan.ts`: the save's
  `crewMarksFitSlot` for a member of the roster; somebody it does not name is not judged here, as
  `rowMisfits` and `standingForDay` leave him); `resolveDrop`'s `marked` (any slot but the one he holds
  refuses `noRole`), passed by «لوحة التشغيلة» and «الطاقم الثابت»; «الطاقم الثابت»'s captain's riders
  by `mayTakeNewSeat`; `SwapRules.marked` (`lib/crew-swap.ts`: the other row is a new seat); the
  board's `giveVan` refuses a row holding somebody unmarked (a van makes its seats new,
  `crew.service.ts` `seatedOf`), asked before Round 23's misfit check: in «قائد الطاقم» he reads as
  a specialist, and that check's «انقله إلى خانة تناسبه» is a move refused him (the second review of
  §20's fixes, finding 1). ATM — `atmResolveDrop`'s `recorded` and `SwapRules.marked`, from
  `roleRecorded`. The held seat answers `stay` as before. `heldWordsOf` (`lib/crew-plan.ts`, finding
  4) words a held seat's ring by the slot, or — ticked neither — by his marks.

### 20.5 Error codes and words

| Code | Status | Details | ar | en |
|---|---|---|---|---|
| `OPERATIONS_CREW_MEMBER_WRONG_SLOT` | 422 | unchanged (`NOT_A_CAPTAIN` / `NOT_A_SPECIALIST`, then `ROW_INDEX`); also for somebody marked neither | عُيِّن أحدهم في خانة لا تناسبه — قائد في خانة أخصائي، أو أخصائي في خانة القائد، أو مَن لم يُعلَّم «قائد» ولا «أخصائي» في «كشف الأطقم». | Somebody is in a slot that is not their role’s — a captain in a specialist’s slot, a specialist in the captain’s, or somebody marked neither «Captain» nor «Specialist» on the crew roster. |
| `ATM_CREW_PERSON_REFUSED` `NO_ROLE` (new detail) | 422 | `{ field: 'body.rows.i.<slot>', code: 'NO_ROLE', message: <employee id> }` | (the board's words, below) | |
| `OPERATIONS_CREW_MEMBER_JOB_TITLE` | — | **removed** with §18's rule | — | — |

| Key (`i18n.ts`) | ar | en |
|---|---|---|
| `operations.crewPlan.refused.notSpecialist` (changed: true of a captain-only and of the unmarked) | {{name}} ليس أخصائيًا — أخرِجه من خانة الأخصائي في هذا الصف. | {{name}} is not a specialist — take them out of the specialist’s slot on this row. |
| `operations.crew.pools.noCaptainsFlagged` (changed) | لا يظهر بين القادة إلا مَن عُلِّم «قائد» في «كشف الأطقم»، ولا يوجد أحد كذلك بعد. | Only those marked «Captain» on the crew roster are listed among the captains, and nobody is marked so yet. |
| `operations.crew.pools.noSpecialistsFlagged` / `flagSpecialists` (new) | لا يظهر بين الأخصائيين إلا مَن عُلِّم «أخصائي» دون «قائد» في «كشف الأطقم»، ولا يوجد أحد كذلك بعد. / علِّم الأخصائيين | Only those marked «Specialist» without «Captain» on the crew roster are listed among the specialists, and nobody is marked so yet. / Mark the specialists |
| `operations.crew.departments.hint` (changed) | يُدرَج موظفو هذه الإدارات في «كشف الأطقم» أيًّا كانت وظائفهم، ولا تعرض لوحة التشغيلة والطاقم الثابت منهم إلا مَن عُلِّم في الكشف «قائد» أو «أخصائي». تُختار كل إدارة مرة واحدة فتُحتسب في كل فرع توجد فيه، بما في ذلك الفرع الذي يضيفها لاحقًا، ومَن يُعيَّن في إدارة مختارة يُدرَج في الكشف تلقائيًا دون أن يضيفه أحد. | The employees of these departments are listed on the crew roster, whatever their job title; the crew board and the standing crew offer only those marked «Captain» or «Specialist» there. Each department is chosen once and counts in every branch that has it, including a branch that adds it later; someone hired into a chosen department is listed on the roster without anyone adding them. |
| `systemAdmin.settings.descriptions.operations.crewDepartmentIds` (changed) | يُدرَج موظفو هذه الإدارات في كشف الأطقم أيًّا كانت وظائفهم، ولا تعرض لوحة التشغيلة والطاقم الثابت منهم إلا مَن عُلِّم في الكشف «قائد» أو «أخصائي». وتُحتسب كل إدارة في كل فرع توجد فيه. وإن لم تُحدَّد أي إدارة، يقتصر الكشف على المسجَّلين فيه سابقًا ولا يظهر الموظفون الجدد. | Employees of these departments are listed on the crew roster, whatever their job title; the crew board and the standing crew offer only those marked «Captain» or «Specialist» there. Each department counts in every branch that has it. When none is chosen, the roster keeps only people already on it, and new hires do not appear. |
| `atm.settings.leaders.hint` (changed; the maintenance leader sentence unchanged) | يظهر موظفو الإدارات المحددة هنا في قائمة القائد عند إغلاق الصيانة وعند تعديل التغذية أو الصيانة، ويُدرَجون في «القادة والأخصائيون»، كلٌّ في فرعه، ولا تعرض لوحة تشغيلة الصراف الآلي منهم إلا مَن حُدِّد هناك قائدًا أو أخصائيًا. | The employees of the departments ticked here are offered as the leader when maintenance is closed and when a replenishment or a maintenance is edited, and are listed on Leaders and specialists, each in their branch; the ATM crew board offers only those set there as a leader or a specialist. |
| `systemAdmin.settings.descriptions.atm.maintenanceLeaderDepartmentIds` (changed) | يظهر موظفو هذه الإدارات في قائمة القائد عند إغلاق الصيانة وعند تعديل التغذية أو الصيانة، ويُدرَجون في «القادة والأخصائيون»، ولا تعرض لوحة تشغيلة الصراف الآلي منهم إلا مَن حُدِّد هناك قائدًا أو أخصائيًا. إذا لم تُحدَّد أي إدارة، تُستخدم إدارة الصراف الآلي باسمها. | Employees of these departments are offered as the leader when maintenance is closed and when a replenishment or maintenance is edited, and are listed on Leaders and specialists; the ATM crew board offers only those set there as a leader or a specialist. When none is chosen, the department named ATM is used. |
| `atm.crew.pools.noRoles` / `rolesLink` (new) | لم يُحدَّد بعد قائد ولا أخصائي من طاقم هذا الفرع، ولا تعرض اللوحة إلا مَن حُدِّد دوره في «القادة والأخصائيون». / تحديد القادة والأخصائيين | Nobody of this branch's crew is set as a leader or a specialist yet; the board offers only those whose role is set on Leaders and specialists. / Set the leaders and specialists |
| `atm.crew.pools.emptySpecialists` (changed: an empty pool no longer means no crew) | لا يوجد أخصائيون — يُحدَّدون في «القادة والأخصائيون» | No specialists — they are set on Leaders and specialists |
| `atm.crew.refusal.person.NO_ROLE` (new) | {{name}} لم يُحدَّد دوره بعد في «القادة والأخصائيون»، فلا يُعيَّن على اللوحة حتى يُحدَّد | {{name}} has no role set on Leaders and specialists yet, so they cannot be placed until it is set |
| `atm.crewRoles.unsetNotice` (new) | مَن لم يُحدَّد دوره بعد لا يظهر على لوحة تشغيلة الصراف الآلي حتى يُحدَّد قائدًا أو أخصائيًا. | Anyone not set yet is not offered on the ATM crew board until set as a leader or a specialist. |
| `atm.crewRoles.unset`, `atm.crewRoles.counts`, `atm.crew.roster.emptyBranch` | back to their pre-§18 words (App. A.3, A.4) | |
| `operations.crewPlan.drop.noRole` (new, the code review's finding 3: a drop, a pick or «ضع هنا» refused on the CIT boards) | {{name}} غير مُعلَّم «قائد» ولا «أخصائي» في «كشف الأطقم» | {{name}} is marked neither «Captain» nor «Specialist» on the crew roster |
| `operations.crewPlan.drop.noRoleWhy` (new, finding 3) | لا يأخذ خانة جديدة إلا مَن عُلِّم «قائد» أو «أخصائي»؛ علِّمه في «كشف الأطقم» أولًا. | Only somebody marked «Captain» or «Specialist» takes a new slot; mark them on the crew roster first. |
| `operations.crewPlan.wrongSlot.over.noRole` (new, finding 3: over the slot, on the three boards) | لم يُحدَّد دوره بعد | No role set yet |
| `operations.crewPlan.swap.reason.noRole` (new, finding 3: «تبديل», on both boards) | لم يُحدَّد دوره بعد — لا يأخذ خانة جديدة حتى يُحدَّد | no role set yet — takes no new slot until one is set |
| `operations.crewPlan.vanNoRoleWho` (new, finding 3: a van refused to his row, under `vanWrongSlot`; whichever slot he holds, «قائد الطاقم» included — the second review, finding 1) | {{names}} — غير مُعلَّم «قائد» ولا «أخصائي» في «كشف الأطقم». أخرِجه من الصف أولًا، أو علِّمه في الكشف. | {{names}} — marked neither «Captain» nor «Specialist» on the crew roster. Take them off the row first, or mark them on the roster. |
| `operations.crewPlan.wrongSlot.held.noRole` (new, finding 4: the held seat of somebody ticked neither, in place of `held.notCaptain`'s «انقله إلى خانة أخصائي») | غير مُعلَّم «قائد» ولا «أخصائي» في «كشف الأطقم» — بقي في هذه الخانة من قبل. أخرِجه، أو علِّمه في الكشف. | Marked neither «Captain» nor «Specialist» on the crew roster — kept in this slot from before. Take them out, or mark them on the roster. |
| ATM's refused drop, pick or «ضع هنا» (finding 3), its toast | `atm.crew.refusal.person.NO_ROLE`, as the save's; «تبديل» and the slot under a drag say `swap.reason.noRole` and `wrongSlot.over.noRole` (above), as on cash transfer (the second review of §20's fixes, finding 2) | |
| `operations.crewPlan.refused.jobTitle` | **removed** | |

The server's own registry descriptions say the same (`GET /settings` prints them when the catalog
lacks a key): `operations.crewDepartmentIds` — the departments' employees are listed on «كشف
الأطقم», whatever their job title, and the crew board and the standing crew offer only those marked
«قائد» or «أخصائي» there (`isCrewRoleMarked`); the fallback keeps whoever already holds a
crew-requirements row. `atm.maintenanceLeaderDepartmentIds` — the leader pickers as before, and, each
in their branch, «القادة والأخصائيون»; of them, the ATM crew board offers only those whose role is set
there.

### 20.6 Code and tests

| Spec | Seam | Covers |
|---|---|---|
| `packages/contracts/src/modules/operations-crew-plan.spec.ts` (2 cases) | pure | `isCrewRoleMarked`; `crewMarksFitSlot`: the marked by Round 23, the unmarked and no row in no slot |
| `apps/api/src/modules/atm/crew/crew-plan-checks.spec.ts` (1 case, 1 renamed) | pure | `NO_ROLE` in every slot for the unrecorded; a recorded specialist leads and sits in a specialist's slot |
| `apps/api/src/modules/operations/operations.settings.spec.ts`, `apps/api/src/modules/atm/atm.settings.spec.ts` (rewritten) | the settings registry | each description's new words |
| `apps/api/tests/integration/crew-role-marks.spec.ts` (new, 13 cases; replaces `crew-job-titles.spec.ts`) | real HTTP, RBAC, database | the CIT pool, «كشف الأطقم», the pickers' pool and «حضور الطاقم» return the department's people again, untitled and other-titled included, never ATM's; the board's save refuses a person ticked neither, or with no row, newly placed in each slot (`NOT_A_CAPTAIN`, `NOT_A_SPECIALIST`), naming his row; the marked take their slots whatever their title; the standing crew's save the same; somebody unmarked already on a row stays, moved he is refused; the ATM board lists ATM's staff whatever their title, with what is recorded; the save refuses the unrecorded in each slot (`NO_ROLE`); B2 for the recorded; an unrecorded person already seated stays; the roles screen lists everyone; a role recorded for somebody with no title |
| `operations-crew-plan.spec.ts`, `operations.spec.ts`, `operations-distribution.spec.ts` (fixtures and Round 23's cases) | — | their specialists are ticked «أخصائي»; Round 23's «a specialist's slot takes nobody ticked / nobody with no row» becomes «takes neither» (§20) |
| `atm-crew-board.spec.ts`, `atm-crew-roles.spec.ts` (fixtures) | — | the specialists they seat are recorded; case 9 reads an unrecorded person's `roleRecorded: false`; the roles case seats its person straight in (he is held before any role) |
| §18's fixture edits (`operations-crew-armed`, `-atm-separation`, `-atm-separation-no-atm`, `-branches`, `-departments`, `-pickers`, `atm-crew-board`, `atm-crew-roles`) | — | back as they were before §18 |
| `apps/web/src/modules/operations/lib/crew-plan.spec.ts` (2 cases, 4 edited) | pure | `planPoolOf` null for the unmarked; `listPool`: the unmarked in neither pool nor counted; `standingForDay` leaves the unmarked off as a wrong seat |
| `apps/web/src/modules/operations/lib/crew-board.spec.ts` (`splitPool`, 3 cases) | pure | captains the ticked «قائد», specialists the ticked «أخصائي»; the unmarked in neither; the captain-specialists last (unchanged case) |
| `operations/components/crew-slot-picker.spec.tsx` (1 case, words) | pure | no slot's list offers the unmarked, nor counts him free; the refusal words |
| `atm/lib/atm-crew-plan.spec.ts`, `atm/lib/atm-crew-picker.spec.ts` (a case each) | pure | `atmCrewMember`: the unrecorded in neither pool, red where seated; `atmSlotPickList` offers nobody unrecorded |
| `operations/components/crew-board-head.spec.tsx` (3 cases), `operations/pages/standing-crew-page.spec.tsx` (1 case) | render | the board's pools with nobody marked: both hints, the link to «كشف الأطقم», nobody listed; a captain marked: listed, the specialists' hint; no roster: no hint; the standing crew's specialists' hint |
| `operations/components/crew-plan-atm-props.spec.tsx` (2 cases) | render | `emptyHint`: in place of the empty line; not before the roster answers, not under a search, not beside a list |
| `operations/components/crew-pools.spec.tsx` (the first board's pools, 4 cases) | render | the unmarked in neither column; the specialists' column's hint and link, once and only when nobody is ticked «أخصائي» |
| `atm/atm-crew-board-page.spec.tsx` (3 cases), `atm/atm-crew-roles-page.spec.tsx` (1 case; §18's cases back) | render | the unrecorded in neither pool; nobody recorded → both pools' hint and link to `/atm/crew-roles?branch=`; leaders only → the specialists' empty words; the roles screen's line while anybody is unset |
| `operations/operations-i18n.spec.ts`, `atm/atm-i18n.spec.ts` | pure | every new key in both catalogs; every changed word of §20.5 pinned in both languages; `NO_ROLE`'s words; the pre-§18 badge |
| The code review of §20 (Review log) | pure, render, source, real HTTP | `crew-role-marks.spec.ts` (2 cases: ids in capitals); `apps/api/.../crew/crew-roles.spec.ts` (new: `refuseWrongSlots` with capitals, the model's head); `crew-drag.spec.ts`, `crew-plan.spec.ts`, `crew-swap.spec.ts`, `standing-crew.spec.ts`, `atm-crew-drag.spec.ts` (no new seat for the unmarked or unrecorded); page pins in `crew-drag.spec.ts`, `standing-crew-page.spec.tsx`, `atm-crew-board-page.spec.tsx`; the held words (`heldWordsOf`, a rendered ring, `operations-i18n.spec.ts`); the comments' pins in `operations-crew-plan.spec.ts`, `crew-people.spec.ts`, `atm-crew-roles-page.spec.tsx` |
| The second review of §20's fixes (Review log) | source, pure, real HTTP | `crew-drag.spec.ts` (the van's refusal asks the marks before Round 23); `atm-crew-board-page.spec.tsx` (the ATM board's words per gesture); `crew-role-marks.spec.ts` (the standing crew refuses the unmarked sent in capitals) |

### 20.7 What §20 changes in this document

Each statement below now says so and points here: the Status line; the Contents; the ID legend (RH-…,
RM-…, S12, JT's, G-…); §3.1 (the owner's words, JT-titles marked superseded); §3.2's D7 row; §5.4,
§5.5 and §5.6's «No row»; DA-13; §8.7 step 5, §8.8, §8.10 (`NO_ROLE`); §10.13; §10.14; §13.1 item 7; §13.2 item 6; §13.3 (the CHANGELOG
mapping and the S10 entry); K-8; §14.5; §15's opening; §18 (its head and §18.8); App. A.1 and App. A.4;
the Review log ("Superseded by §20").

### 20.8 Gaps

| # | Gap | What §20 does until answered | Who decides |
|---|---|---|---|
| G-29 | **The roles screen's toggle for an unrecorded person.** «القادة والأخصائيون» draws him on «أخصائي» with «لم يُحدَّد بعد» (D7, as before §18), though since §20 he is on neither pool of the board until a role is pressed. The words under the toolbar and the badge say he is not set; whether the toggle should show neither option pressed was not asked. | Unchanged (the pre-§18 screen, as the owner was told); the line of RM-7 says what it means. | Owner |

---

## 21. The ATM crew by job title, and the reserve (S13)

**Designed** on 2026-12-08, after the merge of PR #869 (§18–§20); **built** the same day as S13's
three commits (§21.10; what the build decided or changed: §21.13). It answers the
owner's request and two answers of §21.1. Its Plan check (the design-review method) ran the same day
and is in the Review log ("Plan check of §21 — 2026-12-08"). Every statement about existing code
cites `file:line`, a symbol or a section on branch `claude/atm-operations-ecms-442l5r` at `ac4ad0a6`
(the merge of `origin/main`), and §21.9 names the test that pins each new rule. It **changes §20's
ATM people source (RM-4) while a title is ticked, and B2 (RM-5) on every install** — the reserve and
his slot rule do not wait for a tick; where it changes an earlier statement of this document, that
statement now says so and points here (§21.11). Cash transfer is unchanged, S8 included (RT-15:
the job-title axis S13 first built was reverted by the code review of §21 on the owner's later words,
RT-cit); «احتياطي» is ATM's only.

### 21.1 The owner's words

**Request, 2026-12-08** (also in §3.1, RT-req), with the HR «الوظيفة» multi-select pasted — fifteen
ATM job titles ticked, «مدير قطاع الصراف الالى» not:

> سائق صراف الى · اخصائى ثان صراف الى · مشرف تشغيل صراف الى · رئيس مجموعة صراف الى · قائد طاقم صراف
> الى · اخصائى صراف الى · اخصائى تشغيل صراف الى · اخصائى صراف الى ( موتوسيكل ) · اخصائى ثان تشغيل صراف
> الى · اخصائى اول تشغيل صراف الى · رئيس قسم تشغيل صراف الى · اخصائى اول صراف الى ( موتوسيكل ) · رئيس
> قسم تشغيل الصراف الالى · اخصائى اول صراف الى · اخصائى صراف الى ( تحميل )

> «atm/crew-roles عاوز ا ى حد الوظيفة بتاعته فى الوظايف دى ما عدا مدير القطاع يظهر فى شاشة /
> وانا احدد قائد ولا اخصائى ولا احتياطى /
> /atm/crew-board دى الاحتياطى يظهر مكان القائد بس فى الاخر خالص لون مختلف عن القادة»

(On atm/crew-roles I want anyone whose job title is among these titles — all but the sector manager
— to show on the screen, and I set leader, specialist or reserve. On /atm/crew-board the reserve shows
in the leader's place, but at the very end, in a colour different from the leaders.)

**Asked** where a reserve may sit — answer: «خانة القائد بس» (the leader's slot only), never «أخصائي 1»
or «أخصائي 2» (RT-slot). **Asked** how the titles are chosen — answer: «أعلّم عليها في الإعدادات» (I
tick them in the settings), so a title added later needs no code change (RT-set).

**Later the same day** (RT-cit; after this section was designed and S13 built, and before its code
review):

> «الصراف الالى له قادة واخصائيين لوحدهم اللى انا بعتهم / نقل الاموال ليه قادة واخصائيين تانيين ملكش دعوة به دلوقتى هبقى ابعتهملك»

(ATM has its own leaders and specialists — the ones I sent; cash transfer has other leaders and
specialists: leave it alone for now, I will send them to you.) So item 6 below is withdrawn: cash
transfer stays exactly as before §21 (RT-15), and what that leaves open is G-35.

**What §21 builds** — this design's reading of the request and the two answers above, which are its
only source (each item's decisions and reasons: §21.2):

1. A new ATM setting, the HR job titles of the ATM crew, ticked on `/atm/settings` beside «موظفو
   الصراف الآلي — قائمة القائد», with a MultiSelect of HR's job titles; registered and described in
   System settings like the other ATM settings.
2. «القادة والأخصائيون» — and so the board — lists, while the setting holds titles, every employed
   person of the branch (HR's probation, active, on leave and suspended; RT-4) whose HR job title is
   one of them, whatever his department; while it is empty, exactly today's people (the leader list's
   departments). Branch scope, the exited left out, and the read checks as today. The screen says
   which source applies.
3. A third role «احتياطي» beside «قائد» and «أخصائي», on the roles screen (three options), its counts
   and its badges.
4. On the board, the leaders' pool lists the leaders, then the reserves at the very end, each reserve
   in a tone of its own (light and dark, not the «مسائي» chip's indigo), with a label so the colour is not the
   only cue (RT-11). The specialists' pool is unchanged; search, counts and Excel keep working.
5. B2 extended: «القائد» takes a leader, a specialist or a reserve; «أخصائي 1/2» a specialist only. A
   reserve newly placed in a specialist's slot is refused by every gesture and by the save, in words
   that name him a reserve (RT-9); somebody already seated stays (§10.10's held seat). Unrecorded
   people keep §20's rule.
6. **Withdrawn (RT-cit; the code review of §21).** As first designed: S8 stays true, a titled ATM
   person in a cash-transfer department included. Now S8 stays as it is, by department (RT-15), and
   such a person is offered on both crews until the owner sends cash transfer's titles (G-35).
7. Cash transfer is unchanged; G-29 stays open.

### 21.2 Decisions

| # | Decision | Reason | Replaces |
|---|---|---|---|
| RT-1 | **The setting.** `atm.crewJobTitleIds` (`AtmSettingKeys.CrewJobTitleIds`, `packages/contracts/src/modules/atm.ts`, beside `MaintenanceLeaderDepartmentIds` `:1357-1367`): `string[]` of HR job-title ids, default `[]`, `allowedScopes: ['organization']`, declared in `apps/api/src/modules/atm/atm.settings.ts` beside the leader list's (`:31-47`). Ticked on a new `/atm/settings` card «طاقم الصراف الآلي — الوظائف», drawn right after `LeaderDepartmentsCard` (`AtmSettingsPage.tsx:28`), behind `atmSettings.manage` at organization scope (`shared/settings-authority.ts:13-19`), saved through the platform settings service with `asSettingsEditor` (`:28-31`), so it is audited `platform.setting` as the leader card's save is (`leaders.service.ts:138-142`). No job-title name is written in code. | RT-set «أعلّم عليها في الإعدادات»: a new title later is a tick, not a release — which a title's name written in code would contradict. One fact for the company, as every `/atm/settings` value (`atm.settings.ts:44-46`). | §8.4 "none added", §10.14 "no new card", the Targets line "No setting is added" |
| RT-2 | **Its own endpoint and validation.** `GET /atm/crew-job-titles` and `PUT /atm/crew-job-titles` (`atmSettings.manage`, `authorize` then `assertAtmSettingsManager`, as `/atm/leaders/departments`, `leaders.routes.ts:36-48`), body `SaveAtmCrewJobTitlesSchema = z.object({ jobTitleIds: z.array(objectId()).max(ATM_CREW_JOB_TITLES_MAX) }).strict()`, `ATM_CREW_JOB_TITLES_MAX = 100`. Each id must be an ACTIVE job title (`jobTitleService.options()`, `job-title.service.ts:228-243`) or one already stored — else 400 `VALIDATION_FAILED` `{ field: 'body.jobTitleIds.<i>', code: 'JOB_TITLE_NOT_ACTIVE' }`, judged in the body's own order; the ids are stored lower-cased, each once, and the GET answers the stored ids lower-cased (a raw write through System settings may hold capitals); `[]` returns to the departments. The declaration's schema is `z.array(objectId()).max(ATM_CREW_JOB_TITLES_MAX)` — what a raw write through System settings (`setting.edit`) is held to, as the leader key's is. | The leader card's rule (`leaders.service.ts:113-143`), applied to job titles: a stored entry retired since may stay, so the card can be saved without unticking it first. 100: a ceiling on a hand-kept list of a flat company-wide catalogue (ADR-015), larger than a department list (the leader list's 50, `atm-settings.ts:760`); the owner ticked fifteen. Lower case: `objectId()` takes A–F (`packages/contracts/src/common/index.ts:10-11`), so an id may arrive in capitals (the code review of §20, finding 2, Review log). | — |
| RT-3 | **Stored titles are read as saved.** A ticked title made inactive or deleted in HR since still counts — its holders stay the ATM crew (HR's lookup asks the employee's title id, not the title's state, `employee.repository.ts:675-686`) — and the card shows it so it can be unticked. The GET's `retired` lists each stored id that is not an active title (`jobTitleService.options()`), named from `jobTitleRepository.findByIdsSystem` (`base.repository.ts:315-322`, which returns deleted and inactive records too): **`inactive`** — a record not deleted whose `status` is `'inactive'` (`job-title.model.ts:23`), with its name, tagged «موقوفة»; **`missing`** — a deleted record (`softDelete`, `job-title.service.ts:190-194`; its name kept) or no record at all (`name: null`, labelled `atm.settings.crewTitles.unknown`), tagged «غير موجودة». An id no title has names nobody. | ATM's staff list reads its ticked departments as saved (`atm-departments.ts:62`) and its card shows a stale one to untick (`LeaderDepartmentsCard.tsx:127-131`); a title retired in HR does not move its holders, and silently dropping them would empty a board. | — |
| RT-4 | **The people.** One function decides who is the branch's ATM crew, `atmCrewPeople` (`atm/crew/crew-people.ts:58-118`), read by the board (`crew.service.ts:321`), the save (`:432`) and both roles endpoints (`crew-roles.service.ts:47, 69`). It reads the titles through `crewJobTitlesService.configured()` (§21.8) beside `atmLeadersService.source()`, and `atmCrewStaff` (`packages/contracts/src/modules/atm-departments.ts`) chooses the path. While `atm.crewJobTitleIds` holds ids: `listDirectoryEmployeesByJobTitles(ids)` (`platform/directory/index.ts:549-556`; HR's employed statuses — probation, active, on leave, suspended — `employee.repository.ts:675-686`, `hr-employee.ts:123-128`), whatever the department, then today's filters unchanged: not exited, HR branch filed as the board's (`:68-69`, `branchesFiledAs`), seated outsiders named `inCrew: false` (DA-14). While it is empty: exactly today's (`atmLeadersService.source()` → `listDirectoryEmployeesByDepartment`, `:64-67`). The leader pickers are NOT changed: they keep the departments (`leaders.service.ts:59-62`). The answer's `peopleSource` becomes `AtmCrewPeopleSource = 'jobTitles' \| AtmLeaderDepartmentsSource` on `AtmCrewBoardDto` and `AtmCrewRolesDto` (`atm-crew.ts:352, 375`). | Item 2. The directory's job-title lookup has one reader already — Fleet's drivers are whoever holds a driving title (`fleet/driver-profiles/driving-seat-roster.ts:33-38`) — and it answers employed people only (`directory/index.ts:123-134`), as the department lookup does (`:112-122`). Empty = today's, so nothing changes until the owner ticks a title. | RM-4 and §5.5's "the leader list's people of the branch", while a title is ticked |
| RT-5 | **The roles screen says which source applies.** One short muted line under the toolbar (§21.7): `atm.crewRoles.source.jobTitles` for `'jobTitles'`, `.departments` for `'configured'` and `'byName'`, and none for `'none'`, which the notice `atm.crew.roster.none` already says; with the `/atm/settings` link for `atmSettings.manage` holders (`AtmCrewRolesPage.tsx:215-223`'s link). With titles ticked and nobody of the branch holding one: the new notice `atm.crew.roster.emptyTitles` (board and roles screen), in place of `emptyBranch`, which stays the department path's (`AtmCrewRolesPage.tsx:424-428`, `AtmCrewBoardPage.tsx:2121-2125`). `none` cannot arise with titles. | Item 2: «the screen says which source applies» — two sources now exist, and the screen alone cannot show which one listed a person. | — |
| RT-6 | *Since §26 «ليس ضمن التشغيلة» is recorded in the same field, and is no role (TW-7, TW-8).* **«احتياطي», a third role.** `ATM_CREW_ROLES = ['leader', 'specialist', 'reserve']` (`atm-crew.ts:39-40`). The model's enum is that list (`crew-role.model.ts:22`) and `SetAtmCrewRoleSchema` takes it (`atm-crew.ts:251-254`), so the roles PUT records `reserve` with no code of its own; audit and signal as today (`crew-roles.service.ts:81-98`). D7 unchanged: no row = specialist, on a seat already held only (`atm-crew.ts:73-74`). **No migration:** every stored row keeps its role; a new enum value invalidates no stored document (reads are `lean`, `crew-role.repository.ts:18-25`); `ux_employee` is unchanged. | RT-req «وانا احدد قائد ولا اخصائى ولا احتياطى». A role is a fact recorded by hand (§20); a reserve is one more such fact. | §5.6's "leader, specialist"; §8.1's two roles; §8.2's `role` |
| RT-7 | **The slot rule — B2 extended** (table §21.5). `atmCrewSlotFits`'s body is UNCHANGED (`atm-crew.ts:77-78`: `slot === 'leader' \|\| role === 'specialist'`), so a reserve fits «القائد» only, as a leader does; its comment names the three roles. A drop on the row (DA-6, `atm-crew-drag.ts:27-28`) seats a reserve in «القائد» (`role === 'specialist' ? specialists : ['captain']`), refused `captainFull` when it is taken (`:88`). | RT-slot «خانة القائد بس»; B2 «وممكن احط اخصائى مكان القائد لكن العكس لا» stands for the leader and the specialist. | RM-5's "B2 stands" (two roles) |
| RT-8 | **Held seats stay.** The rule reaches the newly placed only (`crew-plan-checks.ts:5-9, 87-99`; §10.10): somebody already in a slot keeps it — a person whose role changed to «احتياطي» while he sits in «أخصائي 1/2» included. He is ringed as a leader held there is (`atmWrongSlotOf` → `notSpecialist`, `atm-crew-plan.ts:1021-1022`), with the reserve's words for the ring (RT-9). | Item 5; §10.10's convention (a role change never edits a saved row, `crew-roles.service.ts:10-11`). | — |
| RT-9 | **The reserve's own words.** Wherever the board or the save would call him a leader, the words say reserve: the save answers the NEW detail code `RESERVE_SLOT` (step 5, `crew-plan-checks.ts:178-179`, in place of `WRONG_SLOT` for a reserve; the order: §21.5); a drop, a pick from the list or «ضع هنا» refused by `atmResolveDrop` is toasted with `atm.crew.drop.reserveSlot` and `atm.crew.refusal.person.RESERVE_SLOT` (`sayRefusal`, `AtmCrewBoardPage.tsx:758-783`, when `refusedAsWrongSlot(decision.reason)` and the page's `roleOf(employeeId) === 'reserve'`; anybody else keeps today's words, CIT's «لا يُعيَّن قائد في خانة أخصائي» and ATM's «{{name}} قائد، فلا يوضع في خانة الأخصائي», `i18n.ts:32223, 36186`); his held ring says `atm.crew.wrongSlot.held.reserve` in place of «قائد فقط — …» (`i18n.ts:32239-32240`, through P9). The short words that say only «not a specialist» are true of him and stay: the slot under a drag «للأخصائيين فقط», the ring's badge «ليس أخصائيًا», «تبديل»'s reason «ليس أخصائيًا — خانتا الأخصائيين للأخصائيين فقط», and a van refused to his row («… من يجلس في خانة لا تناسبه», `i18n.ts:32228-32236, 32252-32253, 32482`). A specialist's slot list never lists him (RT-12), so the list has nothing to refuse. | Item 5 (words that name him a reserve); §20's precedent (RM-6: a new code where the old one's words are not true of him). `WRONG_SLOT`'s words say «قائد». | — |
| RT-10 | **The leaders' pool: the leaders, then the reserves, at the very end.** New pure `atmPoolListing(crew, pool, rows, query, isReserve)` (`atm/lib/atm-crew-plan.ts`), `isReserve: (employeeId: string) => boolean` (the page passes `roleOf(id) === 'reserve'`), returns `AtmPoolListing = { listed; reserves: { listed; total }; total; free }` (members are `OperationsCrewMemberDto`). For «القادة», `listed` is CIT's `listPool` (`operations/lib/crew-plan.ts:735-751`) over the non-reserves and `reserves.listed` the same over the reserves — so every reserve, free or not, comes after every leader, the placed and the away ones included; inside each part the pool's own order (free, placed, away; `POOL_TAILS`, `:689-694`). `total` and `free` («متاح N») add both parts and are counted before the search, as `listPool`'s are (`:747-748`) and as CIT's «القادة» counts its captain-specialists (the blue chips, `dual`) with its captains (`planPoolOf`, `:624-629`). `reserves.total` is every reserve in the pool, before the search. The search narrows both parts. For «الأخصائيون» it is `listPool` as today, with `reserves: { listed: [], total: 0 }`. The page passes P8's `tail` only while `reserves.listed` is not empty, headed «الاحتياطي · N», N = `reserves.total`: no reserve in the branch, or a search that leaves none, draws no heading. The pool's empty line, or §20's hint, shows only when both parts list nobody (P8). | RT-req «الاحتياطى يظهر مكان القائد بس فى الاخر خالص»: after every leader, not where CIT puts its captain-specialists (free blue before placed green, `:680-688`), and ATM-only — CIT's `listPool` is not edited. N counts as the pool's own total does: everybody, before the search. | — |
| RT-11 | **The reserve's tone** (the tokens, and the colours it is not: §21.6): purple, new tokens in light and dark. Drawn wherever the board draws him — his pool chip and his seat, the slot list's avatar and its «يعرض» strip, «تبديل»'s dot, his card's role pill — through one opt-in context (P9) whose default draws today's colours. Never colour alone: the pool's heading «الاحتياطي · N», his chip's accessible name ending « — احتياطي», and his card's role word «احتياطي». | Item 4 «لون مختلف عن القادة»; one person, one colour on one board — a reserve seated green would read as a leader. The owner asked for the pool; the seats, the lists, «تبديل» and the card are this design's extension, open as G-33. | — |
| RT-12 | **The slot's list.** «القائد»'s list (`atmSlotPickList`, `atm/lib/atm-crew-picker.ts:42-91`) offers the leaders, then the specialists, then the reserves last in each part (free, on the board, away; `roleRank`, `:81-82`, gains a third rank), and its strip says so: `atmSlotRoles` unchanged, plus P3's `offer.extraLast`, which the page sets for «القائد»'s list while the branch's crew holds a reserve (`crew.some` of `isReserve`), so «ثم الاحتياطي» is never said of nobody. «أخصائي 1/2» list the specialists only (`atmCrewSlotFits`). The list takes the page's `roleOf` (`AtmCrewBoardPage.tsx:600-601`) instead of `atmRoleOfMember` (`atm-crew-plan.ts:1009-1011`), which cannot tell a reserve from a leader and goes. | «فى الاخر خالص» read literally; whether a reserve should come before the specialists in «القائد»'s list is G-30. | — |
| RT-13 | *Since §26 four options and five counts, from `ATM_CREW_ROLE_CHOICES` (TW-7).* **«القادة والأخصائيون».** Three options «قائد» / «أخصائي» / «احتياطي» (`ATM_CREW_ROLES.map`, `AtmCrewRolesPage.tsx:236`), the reserve checked in its tone; an arrow moves the choice and the focus to the next or the previous option in the drawn order — ArrowDown and the reading direction's forward key (ArrowLeft in Arabic, ArrowRight in English) the next, ArrowUp and the other the previous — round at either end, as the WAI-ARIA radio group and `kindStep` (`operations/lib/catalog-filters.ts:181-201`) go; the direction is the store's (`state.locale.dir`, as `CatalogsPage.tsx:316` reads it), through a new pure `roleStep(current, key, dir)` the page exports for its spec; each arrow is a press, saved at once as today (`press`, `:172-187`) — today it flips to "the other" (`:189-199`); counts «القادة N · الأخصائيون N · الاحتياطي N · لم يُحدَّد N», disjoint and adding up to the list (`crewRoleCounts`, `:89-96`, gains `reserves`); the rule line and the unset line reworded (§21.7); a saved press says «تم: {{name}} احتياطيًا» (`SAVED_KEY`, `:73-76`). The server's order is kept (`byRoleThenName`, `crew-people.ts:47-50`: leaders first, then the name). **G-29 is unchanged:** an unrecorded person still shows «أخصائي» pressed, with «لم يُحدَّد بعد». | RT-req «وانا احدد قائد ولا اخصائى ولا احتياطى». | RM-7's counts |
| RT-14 | **Excel and the board's counts.** Unchanged. The sheet exports names, not roles (`atm-crew-export.ts:13-23, 43-45`): a reserve in «القائد» is his name in «القائد», and no column is added. The counts strip counts rows (§10.9), not people. | The sheet exports no role today, so a reserve needs no column; one added would be behaviour nobody asked for (the governing rules at the head of this document). | — |
| RT-15 | **S8 — unchanged, by department only** (the code review of §21, 2026-12-08, on RT-cit). Every cash-transfer crew screen leaves out the people of ATM's staff list by HR department (S8-2), exactly as before §21: Operations' `atmStaffDepartmentIds()` (`operations/crew/crew-departments.ts:50-57`) reads `atm.maintenanceLeaderDepartmentIds` alone — never `atm.crewJobTitleIds` — and its four callers ask the person's department only: the pool (`crew-requirements.service.ts:285-287`), «كشف الأطقم»'s flag write (`:139`), the board's save (`crew.service.ts:835, 1118`) and the standing crew's save (`standing-crew.service.ts:335-342`). The codes are unchanged: `OPERATIONS_CREW_MEMBER_ATM`, detail `ATM_CREW`. `atmCrewStaff` (`packages/contracts/src/modules/atm-departments.ts`) is ATM's alone (RT-4). As first designed and built (commit `5a439414`), S8 also took away the holders of a ticked ATM title (`readAtmStaff()`, `isAtmStaffPlacement`); the review reverted it (commit `eb3a928f`). | RT-cit «نقل الاموال ليه قادة واخصائيين تانيين ملكش دعوة به دلوقتى هبقى ابعتهملك»: nothing of cash transfer changes now — his later, more specific words over item 6's reading of S8's «والعكس». So a titled ATM person in a cash-transfer department is offered on both crews until he sends cash transfer's titles (G-35). A person of an ATM department whose title is not ticked stays off every cash-transfer screen by his department and off the ATM crew by his title (G-31). | — (S8-2 and S8-3 stand) |
| RT-16 | **Shared pieces, opt-in** (§10.4's rule, defaults today's). **P9** (named P7 until the merge of `origin/main`, 2026-12-08, whose `byHand` took that number in §10.4) — `operations/components/crew-plan-tone.tsx` (new): `CrewPlanExtraRoleProvider value={{ has(employeeId), look: { fill, pale, flat, dot, mark, pill }, wordKey, heldKey }}` and `useCrewPlanExtraRole()`, default none; read by `CrewPlanChip.tsx` (the fill and pale where the chip applies them `:202-204`, the flat `:296`, its maps `:55-103`; `data-role-tone="extra"`; the accessible name `:225-231` ends « — {word}» in each of its three branches — away, wrong slot, plain), `CrewPlanMemberCard.tsx` (the role pill `ROLE_PILL` `:52-56, 115` → `look.pill`, its word `:118` → `wordKey`, `data-role-tone="extra"`; `data-plan-member-card` and `data-plan-member-role` keep CIT's `captain`, what CIT's rules read), `CrewSlotPicker.tsx` (the avatar `:378`; the strip `:250-289` ends «ثم {word}» when P3's `offer.extraLast` is true), `CrewSwapDialog.tsx` (the dot `:370-374`), `CrewPlanSlot.tsx` (a held ring's words `:163`: `heldKey` for `notSpecialist`) and `CrewPlanPools.tsx` (P8's heading dot, `look.dot`). **P8** — `CrewPlanPool`'s `tail?: { heading: string; listed: readonly OperationsCrewMemberDto[] }` (`CrewPlanPools.tsx:96-273`): drawn after `listed` under the heading (`data-plan-pool-tail`, P9's dot before the words; without P9, no dot), its chips with the pool's own `chips` handlers; the empty line and `emptyHint` only when `listed` and `tail.listed` are both empty (`:247-254`). **P3** gains `extraLast?: boolean`. | CIT never passes them, so «لوحة التشغيلة» and «الطاقم الثابت» draw as today; `OperationsCrewRole`, `crewRoleOf`, `listPool` and `planPoolOf` are not edited — «احتياطي» is ATM's (item 7). The reserve reaches the CIT pieces as a «قائد» (`atmCrewMember`'s `isCaptain`), so CIT's rules read him as §21.5's adapter paragraph says; only his colour and words need the context. | — |
| RT-17 | **Not changed:** cash transfer's roles, pools, words, saves and S8 (RT-15); the maintenance leader pickers and the leader card; §20's unrecorded rule (`NO_ROLE`, neither pool, `noRole` gestures) and G-29; where the pages open (§19); the realtime topics — a role save signals as today (`atm.crewRole`, `atm.crewBoard`; `invalidation-registry.ts:222-233`), and a title save is a settings write (`platform.setting`, `:819`) whose card stales the ATM board and the roles screen in its own tab (`useSaveAtmLeaderDepartments`'s pattern, `settings-queries.ts:182-195`); what other screens read after it is G-34. | Item 7, and the governing rules at the head of this document (no behaviour nobody asked for); RT-11's colour beyond the pool is the one extension, open as G-33. | — |

### 21.3 The setting — `atm.crewJobTitleIds`

| | |
|---|---|
| Key | `atm.crewJobTitleIds` — `AtmSettingKeys.CrewJobTitleIds` (contracts) |
| Shape | `string[]` — HR job-title record ids (`objectId()`), stored lower-cased, each once; answered lower-cased by the GET and by `configured()` |
| Default | `[]` — the leader list's departments decide, exactly as before §21 (RT-4) |
| Scope | `organization` only |
| Max | `ATM_CREW_JOB_TITLES_MAX` = 100 (contracts, `atm-settings.ts` beside `ATM_LEADER_DEPARTMENTS_MAX` `:760`) |
| Validation (the card's PUT) | each id an active job title or already stored, else 400 `JOB_TITLE_NOT_ACTIVE` at `body.jobTitleIds.<i>` (RT-2) |
| Unknown / inactive / deleted ids | read as saved; an id no title has names nobody; the card names a stored one that is not active and tags it `inactive` or `missing` (RT-3) |
| Read by | ATM only: `atmCrewPeople`, through `crewJobTitlesService.configured()` (its own module's key). Operations never reads it (RT-15, G-35) |
| Registry | declared with its description in `atm.settings.ts` (§21.7 gives it word for word); System settings: title, description (ar + en), placed under ATM → a new section «طاقم التشغيلة», right after the leader key's section: `SETTING_SECTIONS.atm` becomes `['maintenance', 'crew', 'mail', 'register', 'more']` (`settings-catalog.ts:29`; an exact rule beside the leader key's `:67`), and `MANAGED_ELSEWHERE` → `/atm/settings` (`:131-142`), so its row counts the entries and links there instead of printing ids |
| Endpoints | `GET /atm/crew-job-titles` → `AtmCrewJobTitlesDto { jobTitleIds: string[]; retired: { id: string; name: LocalizedString \| null; status: 'inactive' \| 'missing' }[]; employees: number }` — `jobTitleIds` the stored ids lower-cased; `retired` per RT-3; `employees` the employed holders of the stored titles company-wide, each once (the leader card's count, `leaders.service.ts:102-105`); `PUT` the same body as answer. Mounted in `atm.module.ts:520-528` beside `/atm/leaders` |
| Card | `components/settings/CrewJobTitlesCard.tsx` (new), the leader card's frame (`LeaderDepartmentsCard.tsx:81-169`): title, hint, then a `MultiSelect` (`shared/ui/MultiSelect.tsx`). **Options:** HR's active job titles from the app's existing source — `useJobTitleReferenceOptions()` (`modules/organization/shared/references.ts:143-150`, `GET /platform/job-titles/options`, any signed-in user, `job-title.routes.ts:37`; ATM already reads `references.ts`, `BranchLinksCard.tsx:33`) — each labelled by its name in the locale and sorted by the Arabic name, as HR's own job-title filter, the list the owner pasted (`HiredEmployeesFilters.tsx:59-65`); then each `retired` entry, labelled by its name or, with `name: null`, `atm.settings.crewTitles.unknown`, with its tag (`MultiSelectOption.tag`, `MultiSelect.tsx:34-50`: «موقوفة» or «غير موجودة»). The ids are compared as the server answers them (lower case), so the card changes no case. **States:** `common.loading` while either query loads; the first failed query's `ErrorState` with its retry (the leader card's `:88-95`). **Lines:** the empty line `atm.settings.crewTitles.empty` while the draft is empty; the count while the stored list holds ids. **Buttons:** «حفظ» (held while the draft equals the stored list); «استخدام موظفي قائمة القائد» (saves `[]`) shown only while the stored list holds ids, as the leader card shows its reset only while `configured` (`:152-156`). A save makes the draft the server's answer (`:63-70`, the leader card's) |

### 21.4 Who is on «القادة والأخصائيون» — the two sources

| `atm.crewJobTitleIds` | Population (`atmCrewPeople`) | `peopleSource` | Notice with nobody in the branch |
|---|---|---|---|
| holds ids | the employed holders of those titles (`listDirectoryEmployeesByJobTitles`), whatever their department | `'jobTitles'` (new) | `atm.crew.roster.emptyTitles` (new) |
| `[]`, departments ticked | the ticked departments' employed people, raw (today) | `'configured'` | `atm.crew.roster.emptyBranch` (today) |
| `[]`, none ticked | the active departments named for ATM (today) | `'byName'` | — |
| `[]`, none ticked, none named | nobody (today) | `'none'` | `atm.crew.roster.none` (today) |

Then, on every path, today's filters (`crew-people.ts:66-74`): not exited; HR branch filed as the board's
(`branchesFiledAs`, linked sources included); everybody seated on the day's rows who is not among them
named `inCrew: false`. The roles each person holds are read as today (`:78-91`). Moving from one path to
the other moves nobody's role: a role row stays with its person (`crew-role.model.ts:4-7`); a person
who leaves the population keeps his stored role, unread until he returns (G-31).

### 21.5 The reserve — the role, the slot rule, the board

**The slot rule** (RT-7, RT-8; `atmCrewSlotFits`, `personRefusalDetails`):

| Person | «القائد» | «أخصائي 1» / «أخصائي 2» | Newly placed where he does not fit → the save | Already seated there |
|---|---|---|---|---|
| «قائد» | yes | no | `WRONG_SLOT` (today) | stays, ringed «ليس أخصائيًا» (§10.10) |
| «أخصائي» | yes (B2) | yes | — | — |
| **«احتياطي»** (new) | **yes** | **no** | **`RESERVE_SLOT`** (new) | **stays, ringed «ليس أخصائيًا», with his own held words** |
| no role recorded (§20) | no | no | `NO_ROLE` (today) | stays (D7 reads him a specialist) |
| not of the crew (DA-14) | no | no | `NOT_CREW` (today) | stays, tagged |

Step 5's order is unchanged (`crew-plan-checks.ts:165-180`): `NOT_CREW`, `EXITED`, `NOT_CREW`,
`ABSENT`, `ON_LEAVE`, `NO_ROLE`, then the slot — `RESERVE_SLOT` for a reserve, `WRONG_SLOT` for anybody
else who does not fit.

**Every gesture** (the page's rule is the save's, §20's code review finding 3):

| Gesture | A reserve aimed at «أخصائي 1/2» | Words |
|---|---|---|
| drag and drop on the slot | `atmResolveDrop` → `refuse 'notSpecialist'` (`atm-crew-drag.ts:68-70`, unchanged) | the slot under the drag «للأخصائيين فقط»; the toast `atm.crew.drop.reserveSlot` + `atm.crew.refusal.person.RESERVE_SLOT` (RT-9) |
| drop on the row (DA-6) | lands in «القائد», or `captainFull` | `operations.crewPlan.drop.captainFull` (today's, true of him) |
| the slot's list | a specialist's list does not list him (RT-12) | — |
| «ضع هنا» | as the drop | as the drop |
| «تبديل» | `SwapRules.roleOf` → `citRoleOf('reserve')` = `captain` (`atm-crew-plan.ts:1014-1015`, changed: today anything but a leader is `specialist`), so `atmFitsForSwap` refuses a specialist's slot on the other row | «ليس أخصائيًا — خانتا الأخصائيين للأخصائيين فقط» (true of him) |
| a van given to his row | `giveVan`'s misfit check (`AtmCrewBoardPage.tsx:1143-1155`) holds the van while he sits in a specialist's slot | `vanWrongSlot` / `vanWrongSlotWho` (true of him) |
| «حفظ» | 422 `ATM_CREW_PERSON_REFUSED` `RESERVE_SLOT`, put on his box (`atmPlanRefusal`, `atm-crew-plan.ts:937-943`, generic over the detail code) | `atm.crew.refusal.person.RESERVE_SLOT` |

**The adapter** (`atmCrewMember`, `atm-crew-plan.ts:975-1006`): a reserve is `isCaptain: true` (today
`role === 'leader'` only), `isSpecialist: false` — so CIT's pieces read him a captain-only: in «القادة»
(`planPoolOf`), marked (`isCrewRoleMarked`), fitting «القائد» only — and P9 gives him his tone and word.
A seated reserve's ring and the page's `roleOf` read his ATM role (`personById`, `AtmCrewBoardPage.tsx:
578-601`), never the adapter's.

**The pools** (RT-10, which says what N counts and when the heading is drawn): «القادة» = the leaders
(free, placed, away), then «الاحتياطي · N» and the reserves (free, placed, away); «الأخصائيون» as
today. The hint of §20 (`nobodyRecorded`,
`AtmCrewBoardPage.tsx:1729`) is unchanged: a recorded reserve is recorded.

### 21.6 The reserve's tone — `RESERVE_LOOK` (`apps/web/src/modules/atm/components/crew/atm-crew-look.ts`)

| Token | Light | Dark | Where |
|---|---|---|---|
| `fill` | `bg-purple-600 hover:bg-purple-700 text-white` | `dark:bg-purple-700 dark:hover:bg-purple-800` | his chip in a pool and on a seat |
| `pale` | `bg-purple-600/[0.12] text-purple-900/70 ring-1 ring-inset ring-purple-600/25` | `dark:bg-purple-400/[0.08] dark:text-purple-100/55 dark:ring-purple-400/20` | away that day, in a pool (`ROLE_PALE`'s pattern) |
| `flat` | `bg-purple-700` | `dark:bg-purple-800` | under the ✕ of a seated chip (`ROLE_FLAT`'s) |
| `dot` | `bg-purple-600` | `dark:bg-purple-500` | the pool's «الاحتياطي» heading, the slot list's strip, «تبديل» |
| `mark` | `bg-purple-600` | `dark:bg-purple-600` | the slot list's avatar (`ROLE_MARK`'s) |
| `pill` | `bg-purple-600` | `dark:bg-purple-700` | his card's role pill (`ROLE_PILL`'s, `CrewPlanMemberCard.tsx:52-56`) |
| `toggle` | `bg-purple-600 text-white shadow-sm` | `dark:bg-purple-600/90` | «احتياطي» checked on «القادة والأخصائيون» |

White text on `purple-600` (#9333ea) is 5.4:1, on `purple-700` (#7e22ce) 7.0:1 and on `purple-800`
(#6b21a8) 8.7:1 — above AA's 4.5:1 at rest and under the hover alike. The hover darkens, unlike the
roles' `ROLE_FILL` (`CrewPlanChip.tsx:56-60`), because `purple-500` under white is 4.0:1. The tone is
not the «مسائي» chip's indigo (`SHIFT_CHIP_TONE.evening`, `atm-crew-look.ts:16-17`; the evening row's
own tone is gone, App. B.7), not a role's
green, blue or red (`CrewPlanChip.tsx:56-60`), and not the roles screen's amber leader or sky
specialist (`AtmCrewRolesPage.tsx:257-258`). The cues beside it: RT-11.

### 21.7 Error codes and words

| Code | Status | Details | When |
|---|---|---|---|
| `ATM_CREW_PERSON_REFUSED` `RESERVE_SLOT` (new detail) | 422 | `{ field: 'body.rows.i.specialist1EmployeeId' \| '…specialist2EmployeeId', code: 'RESERVE_SLOT', message: <employee id> }` | a reserve newly placed in a specialist's slot (step 5, §21.5); documented in `packages/contracts/src/errors/index.ts:623-631` |
| `VALIDATION_FAILED` `JOB_TITLE_NOT_ACTIVE` (new detail) | 400 | `{ field: 'body.jobTitleIds.<i>', code: 'JOB_TITLE_NOT_ACTIVE', message: 'the job title does not exist or is not active' }` | the card's PUT (RT-2) |
| `OPERATIONS_CREW_MEMBER_ATM` | 422 | unchanged (`ATM_CREW`) | unchanged: ATM's staff list by department only, never a job title (RT-15) |

Words (`apps/web/src/platform/localization/i18n.ts`, ar + en; formal Arabic, `scripts/check-formal-arabic.mjs`):

| Key | ar | en |
|---|---|---|
| `atm.settings.crewTitles.title` (new) | طاقم الصراف الآلي — الوظائف | ATM crew — job titles |
| `atm.settings.crewTitles.hint` (new) | يُدرَج في «القادة والأخصائيون» كلُّ موظف يشغل إحدى الوظائف المحددة هنا، كلٌّ في فرعه وأيًّا كانت إدارته، ولا تعرض لوحة تشغيلة الصراف الآلي منهم إلا مَن حُدِّد هناك دوره. وإن لم تُحدَّد أي وظيفة، يُدرَج موظفو «موظفو الصراف الآلي — قائمة القائد». | Everyone holding one of the job titles chosen here is listed on Leaders and specialists, each in their branch and whatever their department; the ATM crew board offers only those whose role is set there. When none is chosen, the employees of "ATM employees — the leader list" are listed. |
| `atm.settings.crewTitles.label` (new) | الوظائف | Job titles |
| `atm.settings.crewTitles.empty` (new) | لم تُحدَّد أي وظيفة، لذلك يُدرَج موظفو «موظفو الصراف الآلي — قائمة القائد». | No job title is chosen, so the employees of "ATM employees — the leader list" are listed. |
| `atm.settings.crewTitles.count` (new) | عدد مَن يشغلون هذه الوظائف الآن: {{count}} | Employees holding these job titles now: {{count}} |
| `atm.settings.crewTitles.inactive` / `missing` (new; the tags, RT-3) | موقوفة / غير موجودة | Inactive / No longer exists |
| `atm.settings.crewTitles.unknown` (new; a `missing` entry with no name) | وظيفة غير معروفة | Unknown job title |
| `atm.settings.crewTitles.reset` (new) | استخدام موظفي قائمة القائد | Use the leader list's employees |
| `atm.settings.crewTitles.saved` (new) | تم حفظ وظائف طاقم الصراف الآلي | ATM crew job titles saved |
| `systemAdmin.settings.keys.atm.crewJobTitleIds` (new) | وظائف طاقم الصراف الآلي | ATM crew job titles |
| `systemAdmin.settings.descriptions.atm.crewJobTitleIds` (new) | يُدرَج في «القادة والأخصائيون» موظفو الفروع الذين يشغلون هذه الوظائف أيًّا كانت إداراتهم، كلٌّ في فرعه، ولا تعرض لوحة تشغيلة الصراف الآلي منهم إلا مَن حُدِّد هناك دوره. وإن لم تُحدَّد أي وظيفة، يُدرَج موظفو إدارات قائمة القائد. | Employees holding these job titles are listed on Leaders and specialists, each in their branch and whatever their department; the ATM crew board offers only those whose role is set there. When none is chosen, the employees of the leader list's departments are listed. |
| `systemAdmin.settings.sections.atm.crew` (new) | طاقم التشغيلة | Crew |
| `atm.settings.leaders.hint` (changed) | يظهر موظفو الإدارات المحددة هنا في قائمة القائد عند إغلاق الصيانة وعند تعديل التغذية أو الصيانة، ويُدرَجون في «القادة والأخصائيون»، كلٌّ في فرعه، ما لم تُحدَّد وظائف في «طاقم الصراف الآلي — الوظائف»، ولا تعرض لوحة تشغيلة الصراف الآلي منهم إلا مَن حُدِّد هناك دوره. | The employees of the departments ticked here are offered as the leader when maintenance is closed and when a replenishment or a maintenance is edited, and are listed on Leaders and specialists, each in their branch, unless job titles are chosen in "ATM crew — job titles"; the ATM crew board offers only those whose role is set there. |
| `systemAdmin.settings.descriptions.atm.maintenanceLeaderDepartmentIds` (changed) | يظهر موظفو هذه الإدارات في قائمة القائد عند إغلاق الصيانة وعند تعديل التغذية أو الصيانة، ويُدرَجون في «القادة والأخصائيون» ما لم تُحدَّد وظائف طاقم الصراف الآلي، ولا تعرض لوحة تشغيلة الصراف الآلي منهم إلا مَن حُدِّد هناك دوره. إذا لم تُحدَّد أي إدارة، تُستخدم إدارة الصراف الآلي باسمها. | Employees of these departments are offered as the leader when maintenance is closed and when a replenishment or maintenance is edited, and are listed on Leaders and specialists unless ATM crew job titles are chosen; the ATM crew board offers only those whose role is set there. When none is chosen, the department named ATM is used. |
| `atm.crewRoles.role.reserve` (new; also P9's word) | احتياطي | Reserve |
| `atm.crewRoles.saved.reserve` (new) | تم: {{name}} احتياطيًا | Done: {{name}} is a reserve |
| `atm.crewRoles.counts` (changed: `{{reserves}}`) | القادة {{leaders}} · الأخصائيون {{specialists}} · الاحتياطي {{reserves}} · لم يُحدَّد {{unset}} | Leaders {{leaders}} · Specialists {{specialists}} · Reserves {{reserves}} · Not set {{unset}} |
| `atm.crewRoles.rule` (changed) | القائد والاحتياطي يوضعان في خانة القائد فقط، والأخصائي في أي خانة | A leader or a reserve takes the leader's slot only; a specialist takes any slot |
| `atm.crewRoles.unsetNotice` (changed) | مَن لم يُحدَّد دوره بعد لا يظهر على لوحة تشغيلة الصراف الآلي حتى يُحدَّد قائدًا أو أخصائيًا أو احتياطيًا. | Anyone not set yet is not offered on the ATM crew board until set as a leader, a specialist or a reserve. |
| `atm.crewRoles.source.jobTitles` (new) | يُدرَج هنا موظفو الفرع الذين يشغلون الوظائف المحددة في «طاقم الصراف الآلي — الوظائف». | Listed here: the branch's employees holding the job titles chosen in "ATM crew — job titles". |
| `atm.crewRoles.source.departments` (new) | يُدرَج هنا موظفو الفرع في إدارات «موظفو الصراف الآلي — قائمة القائد». | Listed here: the branch's employees in the departments of "ATM employees — the leader list". |
| `atm.crew.roster.emptyTitles` (new) | لا يوجد في هذا الفرع موظفون يشغلون الوظائف المحددة في «طاقم الصراف الآلي — الوظائف» على «إعدادات الصراف الآلي». | No employee of this branch holds the job titles chosen in "ATM crew — job titles" on ATM settings. |
| `atm.crew.pools.reserves` (new; the heading, with its count) | الاحتياطي · {{count}} | Reserves · {{count}} |
| `atm.crew.pools.noRoles` (changed) | لم يُحدَّد بعد قائد ولا أخصائي ولا احتياطي من طاقم هذا الفرع، ولا تعرض اللوحة إلا مَن حُدِّد دوره في «القادة والأخصائيون». | Nobody of this branch's crew is set as a leader, a specialist or a reserve yet; the board offers only those whose role is set on Leaders and specialists. |
| `atm.crew.drop.reserveSlot` (new; a refused drop, pick or «ضع هنا», its title) | لا يُعيَّن احتياطي في خانة أخصائي | A reserve does not go in a specialist's slot |
| `atm.crew.refusal.person.RESERVE_SLOT` (new; the save, and the toast's sentence) | {{name}} احتياطي، فلا يوضع إلا في خانة القائد | {{name}} is a reserve and takes the leader's slot only |
| `atm.crew.wrongSlot.held.reserve` (new; P9's `heldKey`) | احتياطي — بقي في هذه الخانة من قبل أن يُحدَّد احتياطيًا. أخرِجه، أو انقله إلى خانة القائد. | A reserve — kept in this slot from before they were set as one. Take them out, or move them to the leader's slot. |

The server's registry descriptions (`atm.settings.ts`; `atm.settings.spec.ts` pins both), word for word.
`atm.maintenanceLeaderDepartmentIds` (`:33-41`): its first sentence becomes the one below; the rest,
from "The legacy hardcoded", is unchanged.

> HR department ids whose employees populate the leader pickers (the maintenance close and both kinds
> of edit dialog) and, while no ATM crew job title is set (atm.crewJobTitleIds), «القادة والأخصائيون»,
> each in their branch; of them, the ATM crew board offers only those whose role is set there.

`atm.crewJobTitleIds` (new; its second sentence reworded by the code review of §21, RT-15):

> HR job-title ids of the ATM crew. While it holds ids, «القادة والأخصائيون» lists every employed holder
> of one of them, each in their branch and whatever their department, and the ATM crew board offers
> only those whose role is set there. Cash transfer does not read it: a holder in a cash-transfer
> department is offered there as before. Empty means the departments of
> atm.maintenanceLeaderDepartmentIds decide, as before. A ticked title made inactive or deleted in HR
> since still counts. Ticked on /atm/settings, «طاقم الصراف الآلي — الوظائف», which shows how many hold
> them.

### 21.8 What changes — per screen, and every file

| Screen | Now | After §21 |
|---|---|---|
| `/atm/settings` | five cards | a sixth, «طاقم الصراف الآلي — الوظائف», right after «موظفو الصراف الآلي — قائمة القائد»; the leader card's hint reworded |
| `/system/settings` | 75 settings; ATM's in maintenance, mail, register, more | 76; `atm.crewJobTitleIds` under ATM → «طاقم التشغيلة», a count and a link to `/atm/settings`; the leader key's description reworded |
| «القادة والأخصائيون» | the leader list's departments' people; two options | titles ticked → the titled people of the branch; three options; four counts; the source line; `emptyTitles` |
| «لوحة تشغيلة الصراف الآلي» | two roles | the reserves at the end of «القادة» in purple, under «الاحتياطي · N»; «القائد» lists them last; a specialist's slot refuses them in words that name them reserves; held seats stay |
| CIT crew screens | less ATM's department staff | unchanged (RT-15); a titled ATM person in a cash-transfer department is offered there too (G-35) |

| File | Change | RT |
|---|---|---|
| `packages/contracts/src/modules/atm.ts` | `AtmSettingKeys.CrewJobTitleIds` with its doc | RT-1 |
| `packages/contracts/src/modules/atm-settings.ts` | `ATM_CREW_JOB_TITLES_MAX`, `SaveAtmCrewJobTitlesSchema`, `AtmCrewJobTitlesDto` | RT-2, RT-3 |
| `packages/contracts/src/modules/atm-departments.ts` | `AtmCrewPeopleSource`, `AtmCrewStaff`, `atmCrewStaff` | RT-4 |
| `packages/contracts/src/modules/atm-crew.ts` | `ATM_CREW_ROLES` + `reserve`; the comments of B2 (`:8-10`), `atmCrewRoleOf`, `atmCrewSlotFits`, `AtmCrewPersonDto.role` (commit 2); `peopleSource: AtmCrewPeopleSource` (commit 1) | RT-4, RT-6, RT-7 |
| `packages/contracts/src/errors/index.ts` | `ATM_CREW_PERSON_REFUSED`'s doc: `RESERVE_SLOT` | RT-9 |
| `apps/api/src/modules/atm/atm.settings.ts` | declare `atm.crewJobTitleIds`; the leader key's description | RT-1 |
| `apps/api/src/modules/atm/crew-roles/crew-job-titles.service.ts` (new) | `crewJobTitlesService`: `configured()` (the stored ids, lower-cased, each once — the one ATM reader of the key), `get(ctx)`, `save(input, ctx)` (RT-2's checks, `asSettingsEditor`), `retired` per RT-3 | RT-1–RT-3 |
| `apps/api/src/modules/atm/crew-roles/crew-job-titles.routes.ts` (new) | `GET /`, `PUT /` (`authenticate`, `authorize(ATM_SETTINGS_KEY)`, `validate`) | RT-2 |
| `apps/api/src/modules/atm/atm.module.ts` | mount `/atm/crew-job-titles` (`:520-528`) | RT-2 |
| `apps/api/src/modules/atm/crew/crew-people.ts` | reads `crewJobTitlesService.configured()` and `atmLeadersService.source()`; the population by `atmCrewStaff`; titles → `listDirectoryEmployeesByJobTitles`; `source: AtmCrewPeopleSource`; its head | RT-4 |
| `apps/api/src/modules/atm/crew/crew-plan-checks.ts` | `RESERVE_SLOT` | RT-9 |
| `apps/api/src/modules/atm/crew-roles/crew-roles.service.ts` | comments (the three roles; the source) | RT-6 |
| `apps/api/src/modules/atm/crew-roles/crew-role.model.ts` | comment (`:1-7`: three roles) | RT-6 |
| `apps/api/src/modules/atm/leaders/leaders.service.ts` | `source()`'s comment (`:40-46`): the crew reads it only while no title is ticked | RT-4 |
| `apps/web/src/modules/atm/api/settings-api.ts` | `getCrewJobTitles`, `saveCrewJobTitles` (`/atm/crew-job-titles`) | RT-1 |
| `apps/web/src/modules/atm/api/settings-queries.ts` | `atmCrewJobTitlesKey`, `useAtmCrewJobTitles`, `useSaveAtmCrewJobTitles` (its answer cached; stales `atmCrewKeys.board`, `atmCrewKeys.roles`); the head's list of invalidations | RT-1, RT-17 |
| `apps/web/src/modules/atm/components/settings/CrewJobTitlesCard.tsx` (new) | the card (§21.3) | RT-1–RT-3 |
| `apps/web/src/modules/atm/pages/AtmSettingsPage.tsx` | the card after `LeaderDepartmentsCard`; the head's list | RT-1 |
| `apps/web/src/modules/atm/components/crew/atm-crew-look.ts` | `RESERVE_LOOK` (§21.6) | RT-11 |
| `apps/web/src/modules/atm/lib/atm-crew-plan.ts` | `atmCrewMember` (reserve `isCaptain`), `citRoleOf` (reserve → `captain`), `atmPoolListing` and `AtmPoolListing` (new, RT-10), `atmRoleOfMember` removed; comments | RT-7, RT-10, RT-12 |
| `apps/web/src/modules/atm/lib/atm-crew-picker.ts` | `atmSlotPickList(…, roleOf)`; `roleRank` leader 0, specialist 1, reserve 2; `atmSlotRoles` unchanged (the page sets `extraLast`, RT-12); its head | RT-12 |
| `apps/web/src/modules/atm/lib/atm-crew-drag.ts` | `atmRowDropSlots` and the full reason by `role === 'specialist'`; the head's B2 line | RT-7 |
| `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx` | P9's provider (`has` = `roleOf(id) === 'reserve'`, `RESERVE_LOOK`, the two keys); the pools by `atmPoolListing` with P8's tail (RT-10); `offer.extraLast` (RT-12); `sayRefusal`'s reserve words (RT-9); `emptyTitles`; `atmSlotPickList`'s `roleOf` | RT-5, RT-9–RT-12 |
| `apps/web/src/modules/atm/pages/AtmCrewRolesPage.tsx` | three options and their tone; `roleStep` and the arrows; counts; `SAVED_KEY`; the source line; `emptyTitles`; head | RT-5, RT-13 |
| `apps/web/src/modules/operations/components/crew-plan-tone.tsx` (new) | P9 | RT-16 |
| `apps/web/src/modules/operations/components/CrewPlanChip.tsx` | P9: fill, pale, flat, `data-role-tone`, the accessible name's last words | RT-11, RT-16 |
| `apps/web/src/modules/operations/components/CrewPlanPools.tsx` | P8 `tail`; P9: the tail heading's dot | RT-10, RT-16 |
| `apps/web/src/modules/operations/components/CrewPlanMemberCard.tsx` | P9: the role pill's colour and word, `data-role-tone` | RT-11, RT-16 |
| `apps/web/src/modules/operations/components/CrewSlotPicker.tsx` | P9: the avatar; P3 `extraLast` in the strip | RT-12, RT-16 |
| `apps/web/src/modules/operations/components/CrewSwapDialog.tsx` | P9: the dot | RT-11, RT-16 |
| `apps/web/src/modules/operations/components/CrewPlanSlot.tsx` | P9: a held ring's `heldKey` | RT-9, RT-16 |
| `apps/web/src/modules/system-admin/settings/lib/settings-catalog.ts` | `SETTING_SECTIONS.atm` = `['maintenance', 'crew', 'mail', 'register', 'more']`; the placement rule; `MANAGED_ELSEWHERE` | RT-1 |
| `apps/web/src/platform/localization/i18n.ts` | §21.7's keys, ar + en | all |
| `CHANGELOG.md` | one entry under «Changed» (§21.10) | — |
| `docs/12-planning/cross-module-dependency-audit.md` | §1.1: one sentence — Operations does not read `atm.crewJobTitleIds` | RT-15 |
| `docs/12-planning/atm-operations-port.md` | §6h (`:898`): one paragraph — the titles setting and the reserve | — |
| `docs/12-planning/atm-crew-board.md` | this section's "as built" note, the statements of §21.11 | — |

Not edited: Operations' API (`operations/crew/*`, `operations/standing-crew/*`; RT-15 — S13's first
commit edited four of its files, and the code review of §21 put them back as on main),
`operations/lib/crew-plan.ts`, `crew-drag.ts`, `crew-swap.ts`, `crew-picker.ts`, the CIT pages,
`platform/directory` (the seam exists), HR, Fleet, the realtime registry, `atm/leaders/*` but the
comment, `/home/user/ATM` and `/home/user/Automation`.

### 21.9 Tests — each written first, seen failing, then green

| Spec | Seam | Covers (failing-first case in **bold**) |
|---|---|---|
| `packages/contracts/src/modules/atm-departments.spec.ts` (edited) | pure | **`atmCrewStaff`: titles → `jobTitles`, the ids lower-cased, the departments still carried**; `[]` → `configured` / `byName` / `none` exactly as `atmStaffDepartments`; copies, never the caller's arrays |
| `packages/contracts/src/modules/atm-crew.spec.ts` (edited) | pure | **`ATM_CREW_ROLES` holds `reserve`**; **`atmCrewSlotFits('reserve', …)`: leader true, specialist1/2 false**; the leader and the specialist as before; `SetAtmCrewRoleSchema` takes `reserve`, refuses another word |
| `packages/contracts/src/modules/atm-settings.spec.ts` (edited) | pure | **`SaveAtmCrewJobTitlesSchema`: 100 ids taken, 101 refused; an extra key refused (`strict`)**; an id in capitals taken (the server lower-cases it) |
| `apps/api/src/modules/atm/crew/crew-plan-checks.spec.ts` (edited) | pure | **a reserve newly in «أخصائي 1» and «أخصائي 2» → `RESERVE_SLOT`**; in «القائد» → nothing; held there → nothing; `NO_ROLE` still before the slot; a leader still `WRONG_SLOT` |
| `apps/api/src/modules/atm/crew/crew-people.spec.ts` (edited) | `vi.mock` of `../crew-roles/crew-job-titles.service` (`configured`) beside today's `../leaders/leaders.service`, directory (+ `listDirectoryEmployeesByJobTitles`), organization (`:60-83`) | **titles ticked → the job-title lookup, not the department one, a holder in a non-ATM department listed**; another branch's holder and an exited one left out; seated outsiders `inCrew: false`; `[]` → the department path, unchanged; `source: 'jobTitles'` |
| `apps/api/src/modules/atm/atm.settings.spec.ts` (edited) | the registry | **`atm.crewJobTitleIds` declared: default `[]`, organization only, `max(100)`, its description**; the leader key's reworded description |
| `apps/api/src/modules/atm/atm.module.spec.ts` (edited) | the manifest | **`/atm/crew-job-titles` among the prefixes** |
| `apps/api/src/modules/operations/crew/crew-departments.spec.ts` (main's, one pin added by the code review of §21) | `vi.mock` of organization, settings | **`atmStaffDepartmentIds()` probes and reads the leader key only — never `atm.crewJobTitleIds`** (RT-15) |
| `apps/api/tests/integration/atm-crew-job-titles.spec.ts` (new) | real HTTP, RBAC, database | the GET and the PUT: 403 without `atmSettings.manage` and for a branch-scoped holder; **an inactive title → 400 `JOB_TITLE_NOT_ACTIVE` at its index**; 101 ids and an extra key → 400; a stored one since deactivated may stay and is answered `retired` `inactive` with its name; **a stored one since deleted → `retired` `missing` with its name; a stored id with no record → `missing`, `name: null`**; ids in capitals stored lower-cased, once; capitals written through System settings answered lower-cased; `[]` → the departments again; the count; the save audited `platform.setting` |
| `apps/api/tests/integration/atm-leaders.spec.ts` (edited) | real HTTP, RBAC, database | **titles ticked → `/atm/leaders/options` still lists the departments' people, not the titles' (RT-4)** |
| `apps/api/tests/integration/atm-crew-roles.spec.ts` (edited) | real HTTP, RBAC, database | **titles ticked → the roles screen lists a titled employee of a cash department and not an ATM-department employee without a ticked title, `peopleSource: 'jobTitles'`**; the PUT records `reserve` (audited, signalled) and refuses the untitled `NOT_CREW`; another branch's titled person not listed; `[]` → today's list |
| `apps/api/tests/integration/atm-crew-board.spec.ts` (edited) | real HTTP, RBAC, database | **a reserve newly in a specialist's slot → 422 `RESERVE_SLOT`, naming the row and slot**; in «القائد» → 200; **a specialist re-set «احتياطي» while seated in «أخصائي 1» stays on a save that keeps him, refused when moved to «أخصائي 2»**; the unrecorded still `NO_ROLE`; the board lists a titled person with his role |
| `apps/api/tests/integration/operations-crew-atm-separation.spec.ts` (edited; its §21 block rewritten by the code review of §21) | real HTTP, RBAC, database | **titles ticked: a titled ATM employee in a cash-transfer department is still in the pool, «كشف الأطقم», «حضور الطاقم» and the dialogs' pool, «إدارات العمليات» ticking his department or not, and the flag write, the board's save and the standing crew's save take him** (RT-15); the ATM board lists him too (G-35); an ATM-department employee without a ticked title still left out (S8 by department); titles `[]` → S8's cases unchanged |
| `apps/web/src/modules/atm/lib/atm-crew-plan.spec.ts` (edited) | pure | **`atmCrewMember`: a reserve is `isCaptain`, not `isSpecialist`**; **`atmPoolListing`: leaders free, placed, away, THEN reserves free, placed, away; `total` and `free` count both parts before the search; `reserves.total` every reserve before the search; the search narrows both — one leaving no reserve gives `reserves.listed` `[]`, one leaving no leader but a reserve gives `listed` `[]` and the reserve; no reserve → `{ listed: [], total: 0 }`; «الأخصائيون» as `listPool`**; `citRoleOf('reserve') === 'captain'`; `atmWrongSlotOf('reserve', 'specialist1') === 'notSpecialist'`; `atmRoleOfMember`'s import and its assertion (`:23, 830`) go with it |
| `apps/web/src/modules/atm/lib/atm-crew-drag.spec.ts` (edited) | pure | **a reserve on a specialist's slot → refuse `notSpecialist`; on the row → «القائد», full → `captainFull`**; held → `stay` |
| `apps/web/src/modules/atm/lib/atm-crew-picker.spec.ts` (edited) | pure | **«القائد»: leaders, specialists, then reserves, in each part; a specialist's slot lists no reserve**; every call passes `roleOf` |
| `apps/web/src/modules/atm/atm-crew-board-page.spec.tsx` (edited) | render | **the leaders' pool draws the reserves after every leader under «الاحتياطي · N», each `data-role-tone="extra"` with the purple fill and an accessible name ending «احتياطي»**; N the reserves before the search; no heading without a reserve, or under a search that leaves none; the specialists' pool unchanged; **a refused drop toasts `atm.crew.drop.reserveSlot` and `RESERVE_SLOT`'s words**; a leader's refused drop keeps today's words (`WRONG_SLOT`); «القائد»'s strip ends «ثم الاحتياطي» only while the branch has a reserve; a held reserve's ring says `atm.crew.wrongSlot.held.reserve`; `emptyTitles` with `peopleSource: 'jobTitles'` and nobody |
| `apps/web/src/modules/atm/atm-crew-roles-page.spec.tsx` (edited) | render, and `roleStep` pure | **three options, «احتياطي» checked in its tone**; the four counts add up; **`roleStep`: next and previous in both directions (RTL: ArrowLeft and ArrowDown next; LTR: ArrowRight and ArrowDown next), round at both ends (next from «احتياطي» is «قائد», previous from «قائد» is «احتياطي»), any other key null**; an arrow saves (one PUT) and moves the focus; the source line per `peopleSource` — none for `'none'` — with the `/atm/settings` link for a holder of `atmSettings.manage` only; `emptyTitles`; **an unrecorded person still on «أخصائي» with «لم يُحدَّد بعد» (G-29 unchanged)** |
| `apps/web/src/modules/atm/settings-crew-titles.spec.tsx` (new) | render, the query client | **the card lists HR's active titles from `useJobTitleReferenceOptions`, by name; a stored retired title shown with its tag, a nameless `missing` one as `unknown`**; loading and either query's error; the empty line while nothing is ticked; the count and «استخدام موظفي قائمة القائد» only while titles are stored; save sends the ticked ids and stales the board and the roles; reset sends `[]` |
| `apps/web/src/modules/atm/settings-page.spec.tsx` (edited) | render | **the new card right after the leader card** |
| `apps/web/src/modules/operations/components/crew-plan-atm-props.spec.tsx` (edited) | render | **P9 absent → every chip, dot, avatar, card and ring as today (CIT); present → the extra look and words for `has` only — the card's pill too, its `data-plan-member-role` still `captain`; the chip's accessible name ends « — {word}» away, in a wrong slot and plain**; **P8 absent → as today; present → the tail after `listed` under its heading with P9's dot; the empty line and `emptyHint` only when both are empty**; P3 `extraLast` |
| `apps/web/src/modules/atm/atm-i18n.spec.ts` (edited) | pure | every new key in both catalogs; every changed word of §21.7 pinned in both languages; the counts' four placeholders; the formal-Arabic guard over the new words |
| `apps/web/src/modules/system-admin/settings/pages/SettingsPage.spec.tsx` (edited) | render | **seventy-six keys** — every total of 75 becomes 76 (`:283-293`; "Showing … of 75" at `:484, 706, 713, 718, 721`); `atm.crewJobTitleIds`'s shape (`[]`); its title and description in both languages; its row links to `/atm/settings` |
| `apps/web/src/modules/system-admin/settings/lib/settings-view.spec.ts` (edited) | pure | **`atm.crewJobTitleIds` → `atm` / `crew`** (`:89`'s table); `crew` right after `maintenance` in `SETTING_SECTIONS.atm` |

Gates, after each commit of §21.10: §12.9's (`node scripts/check-formal-arabic.mjs`; `npm run
lint`; `npm run typecheck`; the contracts' and the API's unit suites); the API integration suite one
shard at a time (`cd apps/api && npx vitest run tests --shard=N/10`, N = 1…10), and the web suite
(`cd apps/web && npx vitest run --shard=N/3`, N = 1…3); the known unrelated failure is
`hr-leave.spec.ts` R12.

### 21.10 Rollout, and the CHANGELOG

**Slice S13**, in three commits, each a whole feature through contracts, API and web, so each builds
and passes §21.9's gates on its own:

1. **The titles setting** (RT-1–RT-5, RT-15): in the contracts the key, `ATM_CREW_JOB_TITLES_MAX`,
   `SaveAtmCrewJobTitlesSchema`, `AtmCrewJobTitlesDto`, `atm-departments.ts`'s four and `peopleSource`'s
   type; in the API the declaration, the endpoint, `atmCrewPeople` and Operations' `readAtmStaff()`
   with its four callers (that Operations half, and `isAtmStaffPlacement`, reverted by the code
   review of §21: RT-15); in the web the card, the settings catalog, the source line and `emptyTitles`
   on both pages, and their words. `AtmCrewRole` is not touched, so no `Record<AtmCrewRole, …>`
   (`AtmCrewRolesPage.tsx:73-76`) breaks.
2. **The reserve** (RT-6–RT-14, RT-16): `ATM_CREW_ROLES` gains `reserve` in the same commit as every
   reader of the widened type — `RESERVE_SLOT`, P9, P8, P3, `atmPoolListing`, the picker, the drag,
   both pages (`SAVED_KEY`, three options, `roleStep`) — and their words, so the API never takes a
   role the web cannot show.
3. **The documents** and `CHANGELOG.md`.

**Data checks before ticking** (read-only; counts only, no names; §13.1 item 8):

1. Per branch, the employed holders of each title the owner pasted, and how many of them are in a
   department that is not of ATM's staff list (they join the ATM crew).
2. Of those, how many hold a «كشف الأطقم» row, a live cash-transfer crew row of today or later, or a
   «الطاقم الثابت» seat (they stay on the cash-transfer crew screens and join the ATM crew: on both,
   G-35).
3. ATM's staff-list people holding none of the ticked titles, per branch, and how many of them hold a
   role or a seat on the ATM board (they leave «القادة والأخصائيون» and both pools; a held seat stays
   with DA-14's tag; the stored role stays, G-31).

**Deploy, in order** (§13.2 item 9): deploy S13 — no migration, no index, no new permission; on
`/atm/settings` «طاقم الصراف الآلي — الوظائف», tick every ATM title the owner pasted (all but «مدير قطاع
الصراف الالى»; HR may hold two records of one title — tick each) and check the card's count; on «القادة
والأخصائيون», set each reserve «احتياطي», and set each newly listed person «قائد», «أخصائي» or
«احتياطي» — until set, they are in neither pool (§20). Rollback: revert and redeploy. The old code
reads a stored `reserve` as neither a leader nor a specialist (`atmCrewMember`: neither pool; the old
save fits him in «القائد» only, `atmCrewSlotFits`'s body being the same); the old PUT refuses
`reserve` (the enum), so each such person is set again by hand; `atm.crewJobTitleIds` stays stored,
undeclared and read by nothing, and the department list answers again.

**CHANGELOG** (`[Unreleased]`, «Changed», in the documents' commit):

> **Changed** — «القادة والأخصائيون» lists the ATM employees by job title once the titles are ticked on
> «إعدادات الصراف الآلي» («طاقم الصراف الآلي — الوظائف», new; until then the leader list's departments,
> as before), and sets each person «قائد», «أخصائي» or «احتياطي». On «لوحة تشغيلة الصراف الآلي» the
> reserves are listed at the end of the leaders' pool, in a colour of their own, and take the leader's
> slot only; somebody already seated stays. Cash transfer is not changed: a holder of a ticked title
> in a cash-transfer department is still offered there, until the owner sends cash transfer's own
> titles. (S13; the last sentence as reworded by the code review of §21)

### 21.11 What §21 changes in this document

Each statement below now carries a pointer here: the Status line; the Targets line ("No setting is
added"); the Contents; the ID legend (RT-…, S13, G-…); §3.1 (the owner's words, RT-req…RT-cit);
§5.5 (the people); §5.6 (the roles and the slot rule); §8.1 (`ATM_CREW_ROLES`); §8.2 (`role`); §8.4;
§8.7 step 5; §8.8 (`RESERVE_SLOT`); §9.2; §10.7 (`atmCrewMember`); §10.10; §10.13; §10.14; §13.1 item
8 and §13.2 item 9 (new); §13.3 (the mapping); §14.3 (questions 16–18); §14.5; §15 (the slices'
paragraph: S13); S8-2 (§16.2); §20's RM-4, RM-5 and RM-7, and §20.3's ATM rows; Appendix A.4 (the
roles screen's keys and the card's two values, whose new words are §21.7's).

### 21.12 Gaps and questions

| # | Gap | What §21 does until answered | Who decides |
|---|---|---|---|
| G-30 | **«القائد»'s list: reserves last, or after the leaders?** The owner placed the reserves «فى الاخر خالص» in the leaders' POOL, which holds no specialist. The slot's list of «القائد» also offers the specialists (B2), and nothing says whether a reserve comes before or after them there. | Last, after the specialists (RT-12): «فى الاخر خالص» read literally. | Owner (§14.3 question 16) |
| G-31 | **ATM-department people without a ticked title** — for example a holder of «مدير قطاع الصراف الالى»; how many there are is §21.10 check 3 — leave «القادة والأخصائيون» and the board's pools once titles are ticked; their seats on the day stay (DA-14's tag), their stored roles stay unread; S8's department axis keeps them off every cash-transfer screen too (S8-2, RT-15), so they are on neither crew. | As described; counted before ticking (§21.10 check 3). | Data check, then owner |
| G-32 | **Folded into G-35** by the code review of §21: S8 no longer takes a titled ATM person off the cash-transfer screens (RT-15), so he is not refused there newly, and what he holds on both boards is G-35's. | — | — |
| G-33 | **The reserve's colour on a seat.** The owner asked for a colour of their own in the leaders' pool; §21 draws it wherever the board draws a reserve — seated, in the slot's list, in «تبديل», on his card — so one person reads one way (RT-11). | Drawn everywhere on the ATM board; nowhere on cash transfer. | Owner (told with the release; §14.3 question 17) |
| G-34 | **The other screens after a title save.** The save is a settings write (`platform.setting`, which refreshes the settings screen only); the card stales the ATM board and the roles screen in its own tab (RT-17). Another desk's open ATM board or roles screen reads the new people on its next read, the same as after a leader-card save today (`useSaveAtmLeaderDepartments`, `settings-queries.ts:182-195`); cash transfer reads nothing of the titles (RT-15). | Unchanged. A crew signal from both cards' saves would close it for both, and for both modules. | Follow-up |
| G-35 | **Cash transfer's own titles, and a titled ATM person in a cash-transfer department.** RT-cit: ATM's leaders and specialists are the titles the owner sent; cash transfer has other titles, which he will send («هبقى ابعتهملك»), and nothing of it changes now. So while titles are ticked, the holder of one whose HR department is a cash-transfer one is the ATM crew's (RT-4) and stays cash transfer's (S8 by department, RT-15): offered on «القادة والأخصائيون» and the ATM board, and on every cash-transfer crew screen — S8's «والعكس» does not hold for him. Pinned by `operations-crew-atm-separation.spec.ts` (§21 block). | Nothing subtracts him on either side; counted before ticking (§21.10 check 2); a person seated on both boards the same day is G-24's class. | Owner — he sends cash transfer's titles; how cash transfer then reads them is designed then |

Not determined from the code, and not guessed: which HR records the owner's fifteen names are (no
data was read; HR may hold two records of one title, as «رئيس قسم تشغيل صراف الى» and «رئيس قسم تشغيل
الصراف الالى» suggest — he ticks them on the card); and how many people each path lists in production
(§21.10's checks).

### 21.13 As built (2026-12-08)

S13 is three commits on `claude/atm-operations-ecms-442l5r`: the titles setting, the reserve, and
these documents (§21.10). Everything of §21.1–§21.12 was built as written, but for the choices below,
which the design left to the build or which the code asked for. None changes the owner's behaviour of
§21.1; nothing is improved beyond it.

**Decided in the build**

| # | What | Where |
|---|---|---|
| B-1 | **The card's field.** The MultiSelect names the ticked titles in its trigger (`showSelectedValues`) and lists them as removable chips in its panel (`chips`), across the card (`fullWidth`): the vocabulary is open (fifteen titles of a long catalogue), so a count alone would not say which are ticked. Its options are a pure, exported `crewJobTitleOptions(active, retired, locale, t)` (the spec reads it: the static renderer cannot open the list); each id is compared lower-cased. | `apps/web/src/modules/atm/components/settings/CrewJobTitlesCard.tsx` |
| B-2 | **The card's states.** While either read is pending, `common.loading`; the first failed read (the setting's, then HR's titles) draws its `ErrorState` with its retry; the field and the buttons only when both answered. | same |
| B-3 | **`retired` classification.** A stored id absent from the active options and with no record → `missing`, `name: null`; a deleted record → `missing` with its name; a record not deleted whose status is `inactive` → `inactive`; a record not deleted and `active` (which the options would have listed) is not listed. The count is the employed holders of the stored titles (the seam answers employed only; an exited one is dropped as well), each once. | `apps/api/src/modules/atm/crew-roles/crew-job-titles.service.ts` |
| B-4 | **S8's comparison** — reverted by the code review of §21 (RT-15). As built: `isAtmStaffPlacement` compared a department id as `isAtmPerson` did and a job title lower-cased; `isAtmPerson(staff, placement)` took both keys; `readAtmStaff()` read the leader key, then the titles key. All three are gone; Operations is as on main (`atmStaffDepartmentIds()`, `isAtmPerson(staff, departmentId)`). | `packages/contracts/src/modules/atm-departments.ts`, `apps/api/src/modules/operations/crew/crew-departments.ts` |
| B-5 | **P9's shape.** `crew-plan-tone.tsx` exports `CrewPlanExtraRoleProvider`, `useCrewPlanExtraRole()` and a helper `useExtraRoleOf(employeeId)` (the extra role when `has` names him, else null). `RESERVE_LOOK.fill` leaves out §21.6's `text-white`, which the chip adds itself to every fill; its `toggle` is the roles screen's (`ROLE_TOGGLE`). P8's `tail` and P3's `extraLast` accept `undefined` explicitly (`exactOptionalPropertyTypes`). | `apps/web/src/modules/operations/components/*`, `apps/web/src/modules/atm/components/crew/atm-crew-look.ts` |
| B-6 | **The refusal toast's order.** `sayRefusal` asks `NO_ROLE` first, then the reserve's words (`refusedAsWrongSlot` and `roleOf(id) === 'reserve'`), then today's words — a reserve is always recorded, so the order never hides one from the other. | `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx` |
| B-7 | **The roles screen's order** stays the server's (`byRoleThenName`: leaders first, then the Arabic name), so a reserve sorts among the specialists by name, as RT-13 says; the toggle's three options are drawn in `ATM_CREW_ROLES`' order, which `roleStep` walks. | `apps/api/src/modules/atm/crew/crew-people.ts`, `AtmCrewRolesPage.tsx` |
| B-8 | **Excel and the counts strip** are untouched (RT-14): a reserve in «القائد» is his name in «القائد»; no column is added. | `apps/web/src/modules/atm/lib/atm-crew-export.ts` (not edited) |

**Deviations from §21.9 (tests and gates), recorded**

- Test-first, as run. Seen failing for the right reason before their code: the contracts' cases
  (both commits), the API's unit cases (`atm.settings`, `atm.module`, `crew-people`,
  `crew-departments`, `crew-plan-checks`), the web libraries' cases and commit 1's page, card and
  System settings cases (missing exports, the old answer). Written after their code, then seen
  failing with it taken out: the titles endpoint's integration spec (the route unmounted: 9 of 9
  fail) and S8's titles-axis cases (the titles read removed from `readAtmStaff`: 2 of 26 fail; those
  cases now pin the opposite, RT-15 as reverted by the code review of §21).
  Written before their code but first run after it: the reserve's integration cases and commit 2's
  page specs (they could not pass before — the role enum refused `reserve`, and `roleStep` and
  `atmPoolListing` did not exist). The i18n keys of commit 1 went in before their pins. Two pins
  cannot fail first by nature, as they guard behaviour §21 keeps: `/atm/leaders/options` unchanged
  while titles are ticked (`atm-leaders.spec.ts`) and the titles key never read with ATM not loaded
  (`operations-crew-atm-separation-no-atm.spec.ts`).
- The roles PUT's reserve case asserts the stored row, the answer and its audit row; the board
  signal is the unchanged code path of every role save (`crew-roles.service.ts`), not asserted again.
- §21.9's gates "after each commit": after commits 1 and 2 the contracts' build and tests, the three
  typechecks, the API's unit suite, the integration specs each commit touched, the web specs of the
  ATM, Operations and System settings modules, lint over the changed files and the formal-Arabic
  guard ran; the ten API shards and the three web shards ran once, before the last commit, with the
  rest of the task's gate list.
- The integration spec writes a raw value "through System settings" with `settingsService.set` (the
  service behind `PATCH /platform/settings/values`) rather than over HTTP.

**Gaps** — none new in the build. G-29 and G-30, G-31, G-33, G-34 stay as §21.12 records them; the
code review of §21 recorded G-35 and folded G-32 into it.

**After the merge of `origin/main` (revisions 4 and 5, 2026-12-08).** Main's `byHand` took the
number P7 in §10.4, so §21's tone context is **P9** (P8, the pool's tail, keeps its number); the code,
its specs and this section say P9. Nothing of §21 changes with the two revisions: the reserve's tone
is a person's (his chip, his seat, the list's avatar, «تبديل»'s dot, his card's pill) and the colour
picked by hand is a row's, so neither paints over the other; a van's two rows drawn as one card, and
a van-less pair tied by «+», seat a reserve in «القائد» only, as any row does (B2 extended reads the
slot, not the row's van or pair), and a van given to a pair is refused while either row holds a
reserve in a specialist's slot, as it is for a leader there (`giveVan`, `atmWrongSlotOf`). The
evening row's hatched tone the purple was first set against is gone (App. B.7); §21.6 names the
«مسائي» chip's indigo instead.

**The card's list, fixed (2026-12-14).** The owner, with fifteen titles ticked and the list open:
«ازاى اضيف تانى الحاجات اللى انا علمت عليها مش مخليانى اعرف احدد حاج تانى». B-1's chips had no
height of their own: the shared `MultiSelect` capped them, and made its panel a column whose list
shrinks, only for a `clearable` or `floating` list, and this card is neither. In a panel capped at
288px, eight chips one per line at the default 14rem left the list 31px and no whole option; fifteen
left it nothing, so no title could be added (measured in Chromium). The shared piece gains an opt-in
prop, as §10.4's rule asks of every shared piece the ATM pages change: `chipsScroll` makes the panel
a column (`panelIsColumn`) whose chips scroll in 6rem of their own, as a clearable panel's always
did. Only this card turns it on; every other list keeps its panel — among them the single-driver
pickers (`DriverPickerFilter` through `RegistryDriverPicker`, `clearable={multiple}`), which show
chips without `clearable` and whose «مسح التحديد» row sits below their list's 13rem, out of the
panel, as before (not changed here). The card's list is also as wide as the card
(`panelWidth="w-full"`), so the titles sit several to a line and a title's end — «( موتوسيكل )»,
«( تحميل )» — is not cut off. With fifteen ticked the list shows two or three whole options,
depending on the width, and scrolls; the search narrows it. Pinned by `shared/ui/MultiSelect.spec.tsx`
(«chips never leave the list no room (opt-in)»); the independent review's finding (the shared rule
at first reached the driver pickers too) is why the rule is opt-in.

---

## 22. The ATM standing crew («الطاقم الثابت»), shown by itself on every unsaved day (S14)

**Designed** on 2026-12-08, revised 2026-12-09; **built** 2026-12-09 to 2026-12-13 — slice **S14**,
seven commits (S14.1–S14.7, §22.12), after the merge of PR #883 (§21); as built: §22.17. Reviewed by
the design-review method (Full preset): stages A–E and the one re-run of Stage E (2026-12-09, against
the code after the merge of main's board revisions 4 and 5), whose fixes are applied below; the
review's record is in the Review log ("Design review of §22 — 2026-12-08 and 2026-12-09"). It answers the owner's request and his
answers of §22.1: four of 2026-12-08, and three of 2026-12-09 — questions 19, 21 and 22, each
answered by the owner; question 20 keeps its default (§22.15). Its IDs continue this document's:
the owner's words ST-…, decisions SC-1…SC-28, risks K-13…K-14, gaps G-36…G-40, owner questions 19–22
(§14.3's batch ran to 18 before §22). Where it changes an earlier statement of this document, §22.16 says
which; since S14.7 every one of them points here.

**References.** A section number «§n» is this document's; §22's own parts are §22.1…§22.17. An ID not
defined in §22 is this document's (its «ID legend»); §22.3.4 glosses the ones §22 leans on. «Save step
n» is a step of the board's save, `POST /atm/crew-board` (§8.7, listed in §22.3.3); «standing step n»
is a step of §22's standing save (§22.7.3).

**The problem.** Every day's ATM board starts empty: a desk drags each van's leader and two specialists
in again, and picks its sector, direction, time and type again, though most vans run the same crew day
after day. Cash transfer's standing crew was built for the same reason
(`apps/web/src/modules/operations/pages/StandingCrewPage.tsx:3-6`).

**What it answers.** The owner's request and four answers of 2026-12-08, and three answers of
2026-12-09 (§22.1). It **reopens G-13 and replaces D11's "NOT carried in v1 (say so to the owner):
standing crew «الطاقم الثابت» (ATM has none yet)"** — and with it DA-11 for this one item, §1.4's
first bullet for this one item, §14.5's line about it, the page's header comment ("NOT CARRIED (§1.4,
told to the owner): «الطاقم الثابت»", `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx:34-36`) and
`docs/12-planning/atm-operations-port.md` §6h's "Not carried in v1 (told to the owner): «الطاقم
الثابت» (ATM has none yet)". §22.16 lists the statements — of this document, the page's header and the
port document — that then point here.

**Code anchors.** Every claim about code cites `file:line` or a symbol on branch
`claude/atm-operations-ecms-442l5r` at `9cf720bb`: after the merge of main (`b8a4d3af`) that brought
the board's revisions 4 and 5. Stages A–E read `f5d2ed26`; the Stage E re-run re-anchored every claim
into a file the merge changed (the Review log, "Design review of §22", its Stage E re-run). Every
anchor holds at `c7406af9` too, where §22 was brought into this document (the branch restarted from
`origin/main` after #883): between the two commits no file under `apps/` or `packages/` changed, and
under `scripts/` only `dependency-audit.waivers.json` (#885). No data was read. Names, codes and ids in
tests are invented (`ATM-T01` …). **After the build** (S14.7): an anchor in §22.1–§22.16 that names
code S14 moved or added to (the board page's body above all, now `AtmCrewPlanBody.tsx`) still reads
at `9cf720bb`, as written; the "As built" notes of §22.12, the sentences marked «as built», and
§22.17 anchor the built code in the branch as it now stands.

**The board's revisions 4 and 5, as §22 reads them** (this document's head, 2026-12-08). Revision 4:
every row's colour is picked by hand, an evening row's too, or none, and the type's colour never
paints an ATM row (DA-10 revised; `colourOfRow`, `AtmCrewBoardPage.tsx:687-692`; the model's comment,
`apps/api/src/modules/atm/crew/crew-assignment.model.ts:47-51`). Revision 5: a van's main and evening
rows are drawn as one card (`atmCardHalves`, `apps/web/src/modules/atm/lib/atm-crew-plan.ts:280-293`);
a row without a van gets «+» too, its evening row tied to it by a pair token (`pairToken`,
`packages/contracts/src/modules/atm-crew.ts:104-110, 142`), which the plan schema refuses on a row with
a van (`PAIR_TAKEN`, `:213-228`). Here: the colour is kept with the standing crew, as the owner
answered on 2026-12-09 («يحفظ اللون كمان», question 22, ST-colour; SC-3); no standing or projected row
carries a pair token (SC-2); the standing page draws a van's two rows as one card (§22.8.2); the
van-less rows, the van picker and the colour picker are the shared body's (SC-26, §22.8.1).

**§21's state, as §22 reads it.** §21 is built: the titles setting (`5a439414`), the reserve
(`ad3ff92e`), and its review's revert of the cash-transfer half (`eb3a928f`; RT-15 now reads "S8 —
unchanged, by department only"). In code: `ATM_CREW_ROLES = ['leader', 'specialist', 'reserve']`
(`packages/contracts/src/modules/atm-crew.ts:44`), `RESERVE_SLOT` in save step 5
(`apps/api/src/modules/atm/crew/crew-plan-checks.ts:181-184`), the people by job title while titles are
ticked (`apps/api/src/modules/atm/crew/crew-people.ts:64-78`). §22 uses §21's ATM half only; a titled
ATM person whose department is a cash-transfer one is G-35's, on the standing page as on the board
(SC-22). Cash transfer is not changed (SC-22; RT-cit).

> **Governing rules** — the head of this document applies unchanged: the server decides which
> branches a caller reads and plans, a branch the browser sends only selects inside that reach; a guard
> an index or a version can hold is checked inside the write's transaction, Fleet's and HR's facts are
> read before it (hints for the wording); the ATM changes stay on ATM, and every shared web piece the
> ATM page changes gains an opt-in prop whose default is today's behaviour; no behaviour nobody asked
> for, no invented data; UI strings ar + en in formal Arabic (`scripts/check-formal-arabic.mjs:50-58`),
> `PageHeader` has no subtitle; `/home/user/ATM` and `/home/user/Automation` are not touched.

**Its parts.** §22.1 the owner's words and answers · §22.2 what this builds, and what it does not ·
§22.3 the model it mirrors (Fleet's overlay), what of cash transfer's load is not taken, and the ATM
board today · §22.4 decisions SC-1…SC-28 · §22.5 data model · §22.6 the projection — what an unsaved
day shows (and its risks, K-13…K-14) · §22.7 API · §22.8 web — «الطاقم الثابت للصراف الآلي», the
standing page · §22.9 web — what changes on «لوحة تشغيلة الصراف الآلي» · §22.10 permissions,
navigation, page registry, realtime, audit, indexes, workforce reset, branch move · §22.11 i18n keys
(ar + en) · §22.12 implementation slices (S14.1–S14.7) · §22.13 rollout and CHANGELOG · §22.14 gaps
(G-36…G-41) · §22.15 questions for the owner (19–22): 19, 21 and 22 answered, 20 with its default
applied · §22.16 what §22 changes in this document · §22.17 as built. Its review: the Review log.

### 22.1 The owner's words and answers

The record of the owner's words for §22 (also in §3.1, ST-req…ST-colour), as §21.1 is for §21's. He
was asked on 2026-12-08 and answered the same day; on 2026-12-09 he answered three of this design's
questions (19, 21 and 22, §22.15). IDs ST-… (as RT-… are §21's).

**ST-req — request, 2026-12-08, verbatim:**

> «/atm/crew-board عاوز اعمل منها الطاقم الثابت برضو»

(From /atm/crew-board I want to make the standing crew too.)

**Answers, 2026-12-08 and 2026-12-09.** Each answer is verbatim in «»; the last column is this
design's reading.

| ID | About | Answer | Recorded meaning |
|---|---|---|---|
| ST-shape | the page's shape — cash transfer's «الطاقم الثابت» (a load button on the board) or Fleet's | «لا عاوزها زى الحركه كدا» ("No, I want it like Fleet.") | Like Fleet's «الطقم الثابت» (`/fleet/fixed-roster`); «الحركة» is the Fleet module. |
| ST-shifts | which of a van's rows are standing | «صباحي ومسائي» ("morning and evening") | Each van has a standing crew for its morning row and, when it has one, its evening row; the day gets both. |
| ST-fields | which fields of a row are standing | «كل حاجة في الصف» ("everything in the row") | The crew (leader, specialist 1, specialist 2), «القطاع», «الاتجاه», «التوقيت», «النوع» and the shift — «صباحي ومسائي» included — and, by ST-colour, the row's hand-picked colour («اللون»). The answer was recorded at the time as all of these but the colour; question 22 asked it again after the board's revision 4, and his answer of 2026-12-09 (ST-colour) supersedes that record (SC-3). |
| ST-alone | how a day gets it | «يظهر لوحده زي الحركة» ("it shows by itself, like Fleet") | This design's reading: a page shaped like «لوحة تشغيلة الصراف الآلي» (drag and drop) where each van's morning and evening rows are set; every day the board opens with the standing crew by itself, with no load button; a day changed and saved changes that day only, and the standing crew stays — Fleet's computed overlay (`apps/api/src/modules/fleet/roster/roster.service.ts:107-123`). |
| ST-past (2026-12-09) | a past day nobody saved — question 19 | «الطاقم الثابت بعلامة» ("the standing crew, with a mark") | Question 19's default, confirmed by the owner: a past unsaved day shows the standing crew as it is now, marked as not what worked that day, read-only (SC-10, G-36). |
| ST-off (2026-12-09) | a van with a standing crew that Fleet did not roster that day — question 21 | «تظهر بطاقمها» ("it shows with its crew") | Question 21's default, confirmed by the owner: the van is brought onto the board with its crew, unless the workshop holds it that day (SC-11). |
| ST-colour (2026-12-09) | the row's hand-picked colour — question 22, asked again after the board's revision 4 (a row's colour is picked by hand only; «النوع» no longer tints an ATM row) | «يحفظ اللون كمان» ("it keeps the colour too") | The standing crew keeps each row's colour, an evening row's too, with the rest of the row; a day changed and saved changes that day only, and the standing crew stays (SC-3, SC-16). It supersedes the earlier record, all but the colour («ما عدا اللون»). |

**Other owner words §22 applies**, each cited where it is used: RT-cit (2026-12-08, §3.1)
«الصراف الالى له قادة واخصائيين لوحدهم اللى انا بعتهم / نقل الاموال ليه قادة واخصائيين تانيين ملكش دعوة
به دلوقتى هبقى ابعتهملك» ("ATM has its own leaders and specialists, the ones I sent; cash transfer has
other leaders and specialists — leave it alone for now, I will send them") — SC-22; Q-scope «كل فرع
لوحده» ("each branch on its own") — SC-4; S8 «ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm
والعكس» ("there must be no way for cash transfer to show anything of ATM, and the reverse") — SC-22;
Q-shifts (a person may repeat on a van's morning and evening rows) — SC-21; A2 (no notes) and A5 (the
pools keep the search only) — SC-3, §22.8.2; the board's revision 4 (2026-12-08, this document's head) «عاوز انا اللى
احدد اللون بتاع مسائى او الصباحى او المسائى والصباحى كل صف فى العربيه لما يكونه مع بعض او محطش الوان
خالص» ("I want to pick the colour myself — the evening's, the morning's or the morning-and-evening's,
each row of the van when they are together — or put no colours at all") — SC-3, ST-colour. No other
answer of 2026-12-08 or 2026-12-09 bears on what the standing crew does (his word of 2026-12-09 on the
mongoose upgrade, «انت بعد الطاقم الثابت», only puts that work after this one). Where
his words are silent, §22.4 decides and §22.15 asks only what is a business question.

### 22.2 What this builds, and what it does not

**Builds:**

1. **A page of its own, «الطاقم الثابت للصراف الآلي»** (`/atm/standing-crew`): one branch («الفرع»,
   §19's default), no date. Every active ATM van of the branch is a row — its standing «صباحي» row
   (or «صباحي ومسائي»), and under it, after «+», its standing «مسائي» row — drawn with the ATM board's
   pieces (§22.8.2): the pools (reserves last, §21), drag and drop, the slot's list, «ضع هنا» (place here),
   «تبديل» (swap), «تراجع» (undo), «القطاع», «الاتجاه», «التوقيت», «النوع», the shift and the row's
   colour («اللون», picked by hand as on the board, SC-3); a van's two rows drawn as one card. No date,
   no van-less row, no absence. «حفظ» saves the whole page under a version (SC-6).
2. **The board shows it by itself.** On a day the branch's board never saved, `GET /atm/crew-board`
   answers the standing crew **projected onto that day** — cut by that day's facts with the save's own
   checks, so that the save accepts it as of the read (§22.6) — and the board draws it as the draft, with a
   small mark «الطاقم الثابت» saying so and what was not carried (§22.9). A saved day is shown as stored,
   even emptied. The projection is computed on each read and never written; the day's save never reads
   the standing crew.
3. **The first save of such a day** writes the rows as the board shows them, under the board's
   existing whole-day save (`POST /atm/crew-board`, unchanged); from then that day is its own.

**Does not build** (each recorded): a load or reset button (ST-shape; G-38 — *asked for on 2026-12-23 and
built: §24.2*); standing van-less rows, and
so no standing pair token (SC-2); a standing crew on cash transfer (cash transfer is unchanged,
SC-22); a reader of the ATM plan downstream (G-14 stays; SC-9 names the one read such a reader must use);
a separate permission (SC-5).

### 22.3 The model it mirrors — Fleet's overlay — what of cash transfer's load is not taken, and the ATM board today

> **Changed 2026-12-22** ([atm-crew-lists.md](atm-crew-lists.md) CL-1): where §22 says a branch "filed
> as" the board's, or that a link source has no page, read the branch alone: every branch has its own
> standing crew.

#### 22.3.1 Fleet («الحركة»), read from the code

| Fleet does | Where |
|---|---|
| The standing crew is dateless, one row per vehicle, the vehicle alone its identity (`ux_fixed_vehicle`, partial on `isDeleted: false`). It stores no branch: the standing board shows the crews of the vehicles in scope, so a crew follows its car's branch. | `apps/api/src/modules/fleet/fixed-roster/fixed-crew.model.ts:1-12, 51-73`; `fixed-roster.service.ts:130-158` |
| The day's board has **two sources, and one test decides which is shown — per vehicle and date**: a duty document for (vehicle, date) exists → that document IS the day, exactly as stored, even with its drivers null; none → the standing crew is what the day starts from. | `apps/api/src/modules/fleet/roster/roster.service.ts:107-123, 262-264` |
| **The overlay is computed, never written**; the day's restrictions shape the projection — a car in the workshop carries nobody that day and keeps its crew in the standing configuration; a driver unavailable that day, already planned on another car, or carried by an earlier car is not carried. | `roster.service.ts:120-123, 246-275` |
| Only a live, active car's crew is a standing crew today. | `roster.service.ts:205-206` |
| The standing mission is carried even when the car is in the workshop (the crew is what the day withdraws); the note is not carried. | `roster.service.ts:335-350` |
| **Every date is projected**: `board(date)` has no date floor; only `plan()` refuses a past day, and the page shows a past day read-only. | `roster.service.ts:125-128, 421-428`; `apps/web/src/modules/fleet/components/roster/RosterTouchBoard.tsx:646, 789` |
| The day's save sends a projected row that holds something as if changed, so the dispatcher can commit it untouched; «حفظ» is live on such a day, and the day counts as unsaved work (`isDirty`, the unsaved marker). | `apps/web/src/modules/fleet/lib/daily-roster-board.ts:310-376` |
| The standing board asks no date: its pool is not narrowed by the day's availability; the workshop is reported, never enforced. | `apps/api/src/modules/fleet/fixed-roster/fixed-roster.service.ts:134-136, 159-163` |
| Its save is a per-row upsert with a per-row version, exclusivity checked against the end state in its transaction. | `fixed-roster.service.ts:185, 316-318` |
| Same grants as the daily board — "a standing crew is that surface, not a new delegable decision". | `apps/api/src/modules/fleet/fixed-roster/fixed-roster.routes.ts:10-11` |
| An Excel button on the standing board. | `apps/web/src/modules/fleet/pages/FixedRosterPage.tsx:17-18` |

#### 22.3.2 Cash transfer's «الطاقم الثابت» — the convention taken, the button not

Cash transfer (CIT, cash in transit) keeps one standing row per vehicle, with no branch
(`ux_standing_vehicle`, `apps/api/src/modules/operations/standing-crew/standing-crew.model.ts:65-68`), on
a page of its own over the board's pieces (`StandingCrewPage.tsx:8-13`). On «لوحة التشغيلة» the standing
crew reaches a day only when a desk presses the toggle (`toggleStanding`,
`apps/web/src/modules/operations/pages/CrewBoardPage.tsx:1106-1200`): it fills empty vans in the draft,
and leaves off — **counted and named in a toast** — somebody away that day, somebody whose standing seat
is not his role's, and somebody the branch's pool does not hold (`standingForDay`,
`apps/web/src/modules/operations/lib/crew-plan.ts:766-817`), plus a direction the save would refuse
(`load.directionsLeftBehind`). **Taken:** that convention — what the save would refuse is left off,
counted and said, never silently dropped and never loaded to be refused. **Not taken:** the button
(ST-shape «لا عاوزها زى الحركه كدا»). *On 2026-12-23 the owner asked for one: §24.2.*

#### 22.3.3 The ATM board today — what this design changes (§8, §10)

- **Rows.** One branch, one day. Each van Fleet rosters that day («تعيين السيارات», `dutyRowsOn`,
  `apps/api/src/modules/atm/fleet-boundary.ts:50-57`) is a **roster van**: the board always draws its
  main row (its saved row, else a blank «صباحي» row) and, after «+», an evening row. A desk can also add
  a **van-less row** («إضافة صف بدون سيارة») and pick into its «بدون سيارة» ("no vehicle") cell a free ATM
  van of the branch that Fleet did not roster; that van becomes an **off-roster van** of the day
  (Round 24). A van holds at most one main row («صباحي» or «صباحي ومسائي») and one evening row
  («مسائي») a day — its **van slot**, `main` / `evening` (`atmVanSlotOf`, X-7) — under
  `ux_date_vehicle_slot`; «صباحي ومسائي» excludes an evening row (D6). Since revision 5 a van-less
  row's «+» adds its evening row too, the two tied by a **pair token** (`pairToken`), and a van's two
  rows — or a pair — are drawn as one card (`atmCardHalves`). Every row takes the colour picked on it,
  or none (DA-10 revised).
- **Saved as a whole.** «حفظ» sends every row with content, the board's `version` (the branch's day
  head in `atm_crew_days`, X-6) and its `filedAs`; a saved row the body does not name is deleted.
- **The save's steps** (`apps/api/src/modules/atm/crew/crew.service.ts:361-652`): **1** the write rule
  and `filedAs` (400 `OUT_OF_REACH` when the branch is outside the caller's read reach, 403 when he reads
  it but does not plan it, 409 stale for another `filedAs`); **2** a past day refused; **3** every `id`
  names a saved row of the board; **4** vans **newly placed** (a new row's van, or a van its saved row did
  not hold): active, ATM, of the branch, and — off the roster — not in the workshop; **5** people newly
  placed: of the branch's ATM crew, not exited, not absent or on leave that day, a role recorded, the
  role fitting the slot; **6** a sector or type newly chosen: active; **7** «الاتجاه» by the store
  rule; **8** the compare-and-set on the day head, inside the transaction; **9** no other branch's live
  row of the date holds a van of the plan in that van slot, or seats a person of it in a clashing shift
  (the person half best-effort, G-20); **10** the writes. Before step 1 the plan schema
  (`atmCrewPlanIssues`, `atm-crew.ts:183`) refuses two rows of a van in one van slot, a pair token on a
  row with a van or on two clashing van-less rows (`PAIR_TAKEN`), one person twice in a row, and one
  person on two rows of one shift. What a saved row already holds where it is — a
  **held** seat, van, sector or type — is never asked again (`crew-plan-checks.ts:5-10`).
- **«الاتجاه»** (direction) is stored as the areas it names, respelled as the areas catalog spells them,
  or else as typed, up to 80 characters; a saved row's own text is kept as written
  (`directionResolver`, `apps/api/src/modules/operations/crew/crew-direction.ts:50-81` — cash
  transfer's rule, which both boards use).
- **The people** (`atmCrewPeople`, `crew-people.ts:64-132`). The branch's ATM crew is, while job titles
  are ticked in «إعدادات الصراف الآلي», every employed holder of one whose HR branch is the branch's;
  while none is, the people of ATM's staff departments (RT-4, §21). Of those, the pools offer only
  people whose role is recorded on «القادة والأخصائيون» (the roles screen, §20): «قائد» leader,
  «أخصائي» specialist or «احتياطي» reserve. Somebody seated who is not of the crew is named on his seat
  (`inCrew: false`) and never offered (DA-14). The slot rule (B2, `atmCrewSlotFits`, `atm-crew.ts:85-86`):
  «القائد» takes a leader, a specialist or a reserve; «أخصائي 1» and «أخصائي 2» a specialist only.
- **Branch links** (`atm.branchLinks`, X-9). A **source** branch works as its **target**: it is never
  offered itself, a request naming it is resolved to the target, and the target's reads cover every
  branch filed as it — `filedAs` = `branchesFiledAs(links, target)` = [the target, its sources]
  (`apps/api/src/modules/atm/shared/atm-context.ts:129-138`). Rows filed under a source before its link
  are the target's. The board's version is the target's head alone.
- **Reach.** Reads follow `atmCrew.view`'s scope — the branches it covers; `own` covers none; a save
  needs `atmCrew.plan` on the whole branch (`keyReachesBranch`,
  `apps/api/src/modules/atm/crew/crew-branch.ts:38-97`).
- **A past day** opens as its **record**: read only, with the record mark «سجل · للعرض فقط» ("record ·
  view only") whose card says the crews are "as they were saved for that day" (`RecordMark`,
  `apps/web/src/modules/operations/components/CrewPlanFrame.tsx:374`). Work left unsaved when midnight
  passes is counted (`lostOnRecord`) and said once by a toast (§10.12).

#### 22.3.4 IDs from the sections above that §22 leans on

| ID | Meaning |
|---|---|
| A2, A5 | the owner's requests: no notes on ATM rows; the pools keep the search only |
| B1, B2 | one person a slot; a specialist may sit in the leader's slot, a leader never in a specialist's |
| D6 | the van and person rules: one main and one evening row a van a day; one person, one row a shift |
| D11 | v1's scope, which left the standing crew out |
| D12 | the ATM board is a page of its own over the cash-transfer board's shared pieces (§10.3) |
| DA-1 | the day is a Cairo date string; the board opens on tomorrow |
| DA-3 | row keys `van:<id>` (a van's main row), `van:<id>:evening` |
| DA-7, DA-8, DA-9 | the shift switch «صباحي» ⇄ «صباحي ومسائي»; the bin; «+» for the evening row (revised: a van-less row's too, tied by a pair token) |
| DA-10 | (revised 2026-12-08) every row, an evening row's too, takes the colour picked on it, or none; the type's colour never paints an ATM row |
| DA-12 | «تبديل» only between two rows of one shift |
| DA-14 | a seated person, or a saved van, no longer of the branch stays on its row, marked, never offered |
| DA-16 | the short-crew mark ⚠ |
| DA-22, OB-1 | «الفرع» first; where a page opens (top bar → own HR branch → first offered) |
| X-6, X-7, X-9, X-13 | the day head; the van slot; branch links; the branch signal topic `atm.crewBoard` |
| RT-4, RT-7, RT-8, RT-10, RT-15 | §21: who is ATM crew; B2 with the reserve; held seats stay; the reserves last in the leaders' pool; cash transfer unchanged |
| G-14, G-20, G-21 | nothing downstream reads the ATM plan; the cross-branch person check is best-effort; «نقل البيانات» moves no crew row |
| K-9 | the board's performance risk |
| Round 24, Round 32 | cash-transfer rounds: a van picked into a van-less row; a van with no code and no plate is not offered |

### 22.4 Decisions SC-1…SC-28

| # | Decision | Reason | Replaces |
|---|---|---|---|
| SC-1 | *Since §26 the page is two standing crews, a tab each.* **Shape.** A page of its own, `/atm/standing-crew` «الطاقم الثابت للصراف الآلي», drawn with the ATM board's pieces (§22.8), one branch, no date; the board shows it by itself (§22.6, §22.9) — and, since §24.2, takes it by a button on any day still planned. | ST-req «/atm/crew-board عاوز اعمل منها الطاقم الثابت», ST-shape (Fleet's board of its own, `/fleet/fixed-roster`), ST-alone. | D11's "NOT carried" line; G-13; DA-11 and §1.4's first bullet for this item; §14.5's line; the page's header comment; `atm-operations-port.md` §6h (§22.16) |
| SC-2 | *Since §26 (van, standing crew, van slot).* **Identity of a standing row: (van, van slot), and nothing else.** A van's main row (shift «صباحي» or «صباحي ومسائي») and its evening row («مسائي»), at most one each **in the company** — `ux_vehicle_slot` `{ vehicleId: 1, vanSlot: 1 }` unique, partial `{ isDeleted: false }`; `vanSlot = atmVanSlotOf(shift)` (`atm-crew.ts:97`), derived, never sent. «صباحي ومسائي» is a main row and excludes an evening row of the same van (D6, `atmCrewPlanIssues`, `atm-crew.ts:183`). **No branch**, no date and **no pair token** on the row; **no van-less standing row** (the schema requires a van). | ST-shifts. Fleet's standing crew is the vehicle alone and stores no branch (`fixed-crew.model.ts:1-8, 66-73`), and so is cash transfer's (`standing-crew.model.ts:65-68`); the day's identity is `ux_date_vehicle_slot` (§8.2) without the date (X-7). A van-less row is a day's makeshift (Round 24), and nothing could project it onto a van. A pair token ties two rows that have no van (revision 5, `atm-crew.ts:104-110`), and the plan schema refuses one on a row with a van (`PAIR_TAKEN`, `:213-228`): every standing row has its van, so the standing schema, both DTOs and the projection leave the field out (§22.7.2). | — |
| SC-3 | **Fields kept:** the shift, «القطاع», «الاتجاه» (stored by the day rows' rule, §22.3.3), «التوقيت», «النوع», the row's colour («اللون»: a palette colour picked by hand on any row, an evening row's too, or none — DA-10 revised), «القائد», «أخصائي 1», «أخصائي 2». The colour by the owner's answer to question 22 (2026-12-09, ST-colour). **Not kept:** notes (none on ATM, A2); the pair token (SC-2). | ST-fields «كل حاجة في الصف»; ST-colour «يحفظ اللون كمان». The colour was recorded on 2026-12-08 as left out; asked again (question 22) after the board's revision 4, the owner answered that it is kept (§22.1). Since the board's revision 4 the colour picked on a row is the only colour an ATM row has: the type's never paints it (`colourOfRow`, `AtmCrewBoardPage.tsx:687-692`). The owner picks it per row of a van («عاوز انا اللى احدد اللون بتاع مسائى او الصباحى او المسائى والصباحى كل صف فى العربيه», the board's revision 4 at this document's head). Left out, every day shown from the standing crew would arrive with no colour at all. Cash transfer's standing crew leaves the colour out with the type, each "a fact about a day's crew" (`StandingCrewPage.tsx:34-36`). ATM keeps the type (ST-fields), so that precedent does not separate the two. Stored and read as the day rows' colour is: `OperationsCrewRowColourSchema` on the wire, and a stored `'none'` read through `canonicalCrewRowColour` (`crew-snapshot.ts:42`), which the web draws as none. | — |
| SC-4 | **Per branch, by its vans.** The page shows one branch («الفرع»): every active ATM van filed as it (`atmVans(filedAs, …)`, `fleet-boundary.ts:30-33`), each with its live standing rows; the board's projection reads the same set (§22.6). A standing row belongs to its van, and its branch is the one Fleet gives the van now: a van Fleet moves to another branch arrives there with its standing rows — a person who is not of the new branch's crew is named on his seat (`inCrew: false`, DA-14) and left off the day (`NOT_CREW`); a van that stops being an active ATM van keeps its rows, unshown and never projected, and shows them again if it comes back. «الفرع» is the bar's first control, `?branch=` remembered, opening on §19's default through the board's `GET /atm/crew-board/context` (`crew.service.ts:200-216`) and `pickBoardBranch` (`apps/web/src/modules/operations/lib/crew-branch.ts:30`). | Q-scope «كل فرع لوحده»; Fleet's model: its standing board shows the crews of the vehicles in scope (`fixed-roster.service.ts:130-158`), and an inactive car's crew is not a standing crew (`roster.service.ts:204-206`). Weighed and rejected: a branch stored on the row — a van moved between branches would have left a row under its old branch that the new branch could neither see nor replace (the key is company-wide) and the old branch could not project. Two pages never show one van: Fleet places a van in one branch, and a branch is filed as exactly one target (X-9). One selector rule on every ATM crew screen (DA-22, OB-1). | — |
| SC-5 | **Permissions: reuse `atmCrew.view` (read) and `atmCrew.plan` (save)**, the board's RBAC exactly: reads in `atmCrewReadableBranches` reach (`own` → nothing), a save needs `keyReachesBranch(ctx, 'atmCrew.plan', b)` (`crew-branch.ts:38-50, 84-97`). No key, no page, no matrix row added; the key's name is not changed. | Fleet's own precedent (`fixed-roster.routes.ts:10-11`) and cash transfer's («الطاقم الثابت» behind `operationsCrew.view`, `apps/api/src/seed-navigation.ts:722-730`). New keys would be grants nobody holds on deploy, and the owner asked for no separate delegation. The current name «تخطيط أطقم الصراف الآلي وتحديد القادة والأخصائيين» (`apps/api/src/modules/atm/atm.module.ts:349-364`) already covers planning a crew. | — |
| SC-6 | *Since §26 one head per page branch and standing crew.* **The standing page's save: the whole page under a version**, like the board — one head per page branch, `atm_standing_crew_heads` (`branchId`, `version`; `ux_branch`), moved by compare-and-set inside the save's transaction; a live row of the page's vans that the body does not name is deleted. **Not** Fleet's per-row upsert. | D6's person rule spans rows (one person, one row a shift), so per-row writes allow write skew — X-6's reason for `atm_crew_days`. One shape lets the page reuse the board's draft, rebase and stale handling. A dateless head in `atm_crew_days` would need a sentinel date — what Fleet's model avoids (`fixed-crew.model.ts:3-8`). | — |
| SC-7 | **The standing save's checks** are the board's newly-placed checks with the day's taken out (§22.7.3): a van newly placed must be one of the page's vans — active, ATM, of the branch — with no workshop refusal; a person newly placed must be of the branch's ATM crew, not exited, with a role recorded, and fit the slot (`NO_ROLE`, `WRONG_SLOT`, `RESERVE_SLOT`; no absence); a sector or type newly chosen active; «الاتجاه» by `directionResolver`; the plan rules by `atmCrewPlanIssues`. Somebody already seated stays (a held seat), ringed as on the board. | The same pure functions as the board's save (`crew-plan-checks.ts:55-215`), so the two pages cannot disagree. Fleet: a standing crew asks no date (`fixed-roster.service.ts:159-163`), and "a car in the workshop today still has a standing crew" (`:12-13`). | — |
| SC-8 | *Since §26 it shows the first of the two.* **An unsaved day** of a board: no day head and no live row of any branch filed as the board's (`branchId ∈ filedAs`) exists for the date — tested on the server, per (branch, day). A head saved empty under a linked source before its link counts: that day was saved. | Fleet's test is per (vehicle, day): a car with no duty document keeps its standing crew after other cars of that day are saved (`roster.service.ts:110-118, 262-264`). Per van does not hold here: the board stores no blank main row (`isAtmContent`, `atm-crew-plan.ts:884-893`) and its save deletes the rows it does not name, so a van a desk emptied for that day would come back with its standing crew on every read — the failure Fleet's comment names (`roster.service.ts:113-116`). So the first save of any part of a day writes every projected row, and from then a standing row added or changed later does not reach that day by itself (G-38; said to the owner, §22.13; since §24.2 a button brings it). The head is created or moved by every save, an emptying one included (save step 8 runs before any write, `crew.service.ts:539-547`; `crew-assignment.repository.ts:95-106`), so "even emptied" holds. The board's version stays the target's head alone (`crew-day.model.ts:11-14`), and rows filed under a source before its link are the target's (§8.6). The link rule is X-9 / §8.5–§8.6, re-run Z1–Z2. | — |
| SC-9 | **The overlay:** on an unsaved day the board read answers `projection` — the branch's standing crew as the day allows it (§22.6); computed on each read, never written; on a saved day `projection` is null and the rows are as stored. **The day's save never reads the standing crew.** The board's read — the rows-or-projection rule in `atmCrewService.read()`, reached through `atmCrewService.board()` (`crew.service.ts:218-226`) — is the one answer to "the day's crew": a later reader of the ATM plan (none today, G-14) asks it, never `atm_crew_assignments` alone, which holds nothing for a day that shows the standing crew. | ST-alone, Fleet's two sources (`roster.service.ts:107-123`). Weighed: (a) writing the standing crew into each day at a fixed point (a scheduled task of the ATM module, as `atm.mailPoll` is, `atm.module.ts:569-575`, when the day becomes today) — every day would keep a record, but rows would be written by no desk, and a change to the standing crew would no longer reach a day already written (against ST-alone); question 19 offered it for past days, and the owner chose the marked standing crew (ST-past, 2026-12-09); (b) computing the overlay in the browser, as cash transfer's load does (`standingForDay`) — the board's answer holds neither the other branches' rows of the date (save step 9) nor the HR facts of a standing seat outside the board's people, so it could not cut what the save refuses; (c) the server's read, chosen: it has every fact the save checks, and it is where Fleet computes its overlay. A save that read the standing crew would make a day's write depend on a template it does not show. | — |
| SC-10 | **Which days: every date** — today, the future and the past. A past unsaved day is read-only as every past day is; it is not shown as a record — no record mark (§22.9.2) — and its standing mark says it shows the standing crew **as it is now, not a record of the day** (`atm.crew.standing.markHintPast`). "Past" is the page's record test (`isCrewRecord`: the server's `past`, or midnight passing on the screen), so a projected today left open past midnight turns to the past words at once. | Fleet projects every date (`roster.service.ts:125-128`; only `plan()` has a floor, `:421-428`). An empty past day would show nothing for every day nobody changed. **The owner's answer to question 19, 2026-12-09: «الطاقم الثابت بعلامة»** (ST-past, G-36). **Its cost**, all of it to keep a read-only view of the standing crew from passing as a record: the record mark withheld on a past day with a projection (§10.12 changed), the chip in its place beside «للعرض فقط», `markHintPast`, the Excel line's past words, S14.3's integration case (P9) and the page-spec cases for it. | §10.12's past-day rule (the record mark), on a past day with a projection |
| SC-11 | **Which vans.** A standing row projects only onto an active ATM van of the board's branch (the set SC-4 reads). On the day's Fleet roster → its van's row. **Off the roster → brought onto the day as an off-roster van** — the van and row a desk makes by adding a van-less row and picking that van into it (§22.3.3, Round 24) — unless the workshop holds it that day. | The save takes such a van on a new row (save step 4 refuses an off-roster van only in the workshop, `crew-plan-checks.ts:130-138`). Fleet writes a duty row only when its dispatcher saves (`dutyRowsOn`, `fleet-boundary.ts:50-57`), so without this a day Fleet has not saved — tomorrow, the board's default (DA-1) — would show no standing crew at all. **The owner's answer to question 21, 2026-12-09: «تظهر بطاقمها»** (ST-off). | — |
| SC-12 | **The day's restrictions** (§22.6.2): the projection asks every standing row the **save's own checks as a new row** — every van and every seat newly placed — and leaves off what they would refuse: the **row** (off the roster and in the workshop; held in that van slot by another branch's saved row), a **seat** (`NOT_CREW`, `EXITED`, `ABSENT`, `ON_LEAVE`, `NO_ROLE`, `WRONG_SLOT`, `RESERVE_SLOT`; another branch's saved row seating him in a clashing shift), a **field** (an archived or deleted sector or type; a direction the store rule refuses). A roster van in the workshop keeps its row and fields and **loses its crew** that day. Then `atmCrewPlanIssues` runs over the result as the last guard. Each thing left off is counted and said (§22.9.2). | The save's own pure checks (`crew-plan-checks.ts`) and its own direction rule (`directionResolver`, called by the read, §22.6.1): as of the read, the save accepts what is shown. Cash transfer's convention (§22.3.2) and Fleet's ("the day's restrictions shape the projection", `roster.service.ts:120-123`; the workshop withdraws the crew, keeps the mission, `:343-347`). Owner question 20 for the workshop. | — |
| SC-13 | **What the board says.** While `projection` is not null the bar's actions (`AtmCrewBoardPage.tsx:1958-2073` today; the board page's `marks` slot from S14.4, §22.8.1) show a chip **«الطاقم الثابت»** with its description (today/future, or past), and «لم يُنقل N» ("N not carried") when something was left off, the list of what in its description (§22.9.2); before «للعرض فقط» (view only), and on a past day where the record mark stands on a saved one. Gone once the day is saved. | ST-alone «يظهر لوحده» — the desk must see that what it shows is not a saved day. The workshop chip's pattern (a focusable chip, its words in `title` and an `sr-only` description, `:1929-1948`): no new piece. | — |
| SC-14 | **The first save of a projected day** writes the rows as the board shows them — the existing whole-day save, unchanged: every projected row is sent without an `id` (a new row), the board's `version` is 0 (no head yet), so the head is created at 1; a concurrent first save meets `ux_branch_date` → 409 `ATM_CREW_PLAN_STALE`, and the board rebases (`rebaseAtmDraft`). A projected seat is newly placed: the save asks it save step 5's checks. | The save's "newly placed" rule (`crew-plan-checks.ts:5-10, 88-100`) has no notion of a projection, and must not: a seat nobody saved is held by nobody. A seat that stops fitting between the read and the save is ringed with the held seat's words, as any new row's is today (G-40). | — |
| SC-15 | **«حفظ» on an untouched projection** is enabled, without a count, with the hint «حفظ هذا اليوم كما يظهر، فلا يتغيّر إن تغيّر الطاقم الثابت» ("save this day as shown, so it no longer follows the standing crew"); the untouched day is **not** "dirty" (no leave dialog, no «حفظ (n)» count). Removing a projected row is a change (§22.9.1). The success toast counts the rows written (`changedCount`), not the desk's edits. | Fleet lets an untouched projected day be committed (`daily-roster-board.ts:365-376`) but counts it as unsaved work (`isDirty`, the unsaved marker); this design does not, and departs from Fleet there: nothing is lost by leaving, since the projection is computed again, and a leave dialog on every unsaved day would ask on every exit. Counting `pending` would say «(0)» for a save that wrote every row. | — |
| SC-16 | **Editing the standing crew while a day is unsaved:** the day follows. The standing save signals the branch (`signalCrewBoard(branchId, null)`, every date); every open board that receives the signal refetches — an untouched draft takes the new projection, a touched draft keeps its own edits and takes the rest (`rebaseAtmDraft`, `apps/web/src/modules/atm/lib/atm-crew-plan.ts:949-972`), its version still 0 — and any other board takes it on its next read (the signal is best-effort, `crew-signals.ts:8`). **A saved day never changes.** | ST-alone, as §22.1 reads it: a day changed and saved changes that day only, and the standing crew stays — and the converse, Fleet's: an unplanned day is the standing crew. | — |
| SC-17 | **Realtime:** a standing save audits each row as `atm.standingCrew` and then sends the branch signal `atm.crewBoard` (date null) — the topic branch-scoped desks hear (X-13). Web: `'atm.standingCrew'` → `['atm','standingCrew']`, `['atm','crewBoard']`; `'atm.crewBoard'` and `'atm.crewRole'` also refresh `['atm','standingCrew']`; the three catalogs' topics too (§22.10.4). | Audit signals carry no branch (§11.3); the board's own signal reaches the branch's rooms. One more refetch of the standing page after a day save is the cost of one topic. | — |
| SC-18 | **Audit:** one row per created, updated or deleted standing row (`{ moduleId: 'atm', entityType: 'standingCrew' }`, a literal pair), the snapshot `vehicleId`, `shift`, `sectorId`, `direction`, `plannedTime`, `shiftTypeId`, `rowColour`, the three slots; an unchanged row is neither written nor audited; the head is not audited. A projected day's first save audits ordinary `atm.crewAssignment` creates (G-39). | §11.3's shape; a literal pair keeps `realtime-registry.spec.ts`'s source scan green (its `EXPECTED_DYNAMIC_SITES` untouched). | — |
| SC-19 | **Excel.** The board exports what it shows, projection included; a projected day's sheet carries one line under the table with the mark's words (`markHint`, or `markHintPast` on a past day; `XlsxSheet.trailer`, `apps/web/src/shared/lib/xlsx-writer.ts:53-63`). The standing page exports its rows with the board's columns (`atmCrewSheet`, «الوردية» included), sheet named «الطاقم الثابت». | Fleet's standing board has Excel (`FixedRosterPage.tsx:17-18`); the sheet is the board's (`apps/web/src/modules/atm/lib/atm-crew-export.ts:13-51`). A projected future day can change after its sheet is handed on, and a past one shows today's standing crew: the line keeps the sheet from passing as a saved plan (the governing rules: no invented data). | §10.12's "the sheet marks nothing", on a projected day |
| SC-20 | **Counts.** The board's strips count the draft's rows, projection included (unchanged code). The standing page keeps the type strip (rows by «النوع») and the short-crew mark (DA-16); drops the workshop count, «بدون سيارة» and every absence fade; shows «في الصيانة اليوم» ("in the workshop today") on a van's card as context only, never enforced. (Revision 6: the tag is the wrench alone, its words its label, its tip and a screen reader's — spelled out, it made the van's column more than twice as wide as its header and the table scroll sideways; the strip says them in a key beside a wrench while a van of the page is in the workshop, with no count; DA-16's ⚠ sits beside a van's code, on both ATM pages.) | Fleet reports the workshop on its standing board, never enforces it (`fixed-roster.service.ts:134-136`). Nothing that needs a day is counted on a page with none. | — |
| SC-21 | **The board's rules hold on the standing page, by the same functions:** one person a slot (B1), one main and one evening row a van, never «صباحي ومسائي» with an evening row, one row a shift a person — morning and evening may repeat him (D6, Q-shifts); B2 with the reserve (`atmCrewSlotFits`, `atm-crew.ts:85`; RT-7); `NO_ROLE` (§20); held seats kept and ringed (§10.10, RT-8). Gestures are the board's (`atmResolveDrop`, the slot's list, «تبديل»). | The same functions, so the projection's restrictions only have to undo what changed since the standing save. | — |
| SC-22 | **S8.** Everything newly placed on the standing crew is ATM's: a van must be an ATM van (`NOT_ATM`), a person of the ATM crew (`NOT_CREW`). No cash-transfer screen reads `atm_standing_crews`; cash transfer's «الطاقم الثابت» is untouched. A titled ATM person whose department is a cash-transfer one is offered here as on the board — G-35, unchanged. | S8 «ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm والعكس»; RT-cit «ملكش دعوة به دلوقتى» ("leave it alone for now"). | — |
| SC-23 | **Workforce reset:** `atm_standing_crews` is classified `purge` («an ATM standing crew made of specific people»), beside `atm_crew_assignments` (`apps/api/src/workforce-reset/targets.ts:194-195`); the head names nobody, so the walk never finds it. **Branch move «نقل البيانات»:** nothing to move — a standing row has no branch, and its van's branch is Fleet's (SC-4); `ATM_BRANCH_MOVE_COLLECTIONS` (`packages/contracts/src/modules/atm-settings.ts:313-331`) is unchanged. | The reset refuses to start on an unclassified employee-scoped collection (`targets.ts:16-19`); the day rows' precedent (§11.1). | — |
| SC-24 | **Indexes:** both collections in `atmIndexedModels()`'s first group (`apps/api/src/modules/atm/atm-indexes.ts:120-145`, `rowsInLog: true`: ids and keys only), so boot builds them before the first insert inside a save's transaction, and `db:sync-indexes` (`apps/api/package.json:16`) reaches them through the manifest's import (`apps/api/src/sync-indexes.models.ts:9-11`). | §11.4's rule for the crew collections. | — |
| SC-25 | **Navigation and the page registry:** `/atm/standing-crew` is a **route of the page `atm.crew-board`**, as `/atm/crew-roles` is (no page, so `check-page-registry` and the permission matrix are unchanged); one navigation row right after the board's, icon `link`; one overview card after the board's. | §11.1's rule for `/atm/crew-roles`; cash transfer seats «الطاقم الثابت» directly beneath its board (`seed-navigation.ts:715-730`). `pin` (Fleet's choice) is the ATM map's (`seed-navigation.ts:1297`) and `users` the board's; `link` (`LinkIcon`, `apps/web/src/platform/navigation/app-icon.tsx:67`) is used by no ATM row. | — |
| SC-26 | **Web strategy: one body, two pages.** The ATM board page's body moves out of `AtmCrewBoardPage.tsx` into `AtmCrewPlanBody` (§22.8.1, whose props are written out there), in a slice of its own that changes no behaviour (S14.4). The body is the table (the van's card with its two halves, the colour picker on every row), the pools, the bar's shared controls, the gestures, the draft with its undo and rebase, the leave guard, the pre-save check, the refusal on its row, the "no branch" prompt and the people notices. It also holds **the board's van-less rows**: «إضافة صف بدون سيارة», the «بدون سيارة» cell's `VanPicker`, the floating `CrewVehiclePicker`, giving a van and taking it back. They sit behind one prop, `vanless`, which is null on the standing page. It takes what both pages have (the branch and the context's state, `canPlan`, the rows, the people, the catalogs, the workshop set, `unidentifiedVehicles`), the key whose change starts a new draft (`identity`), whether the rows are a record (`frozen`, reporting the draft's lost count back), the save as a callback, and two slots for the day's own pieces (the day box; the record and standing marks), which receive the leave guard. Two thin pages own their read, their save and their marks: the board (`useAtmCrewBoard`, `useSaveAtmCrewPlan`, the day and its record — `isCrewRecord`, `lostOnRecord` from the body's report — the day box, the record and standing marks, `toAtmPlan`) and the standing page (`useAtmStandingCrew`, `useSaveAtmStandingCrew`, no date, never a record, `toAtmStandingPlan`). No day fact is invented for the standing page. | D12's precedent (§10.3): cash transfer's «الطاقم الثابت» is a page of its own over the board's pieces (`StandingCrewPage.tsx:8-13`); here the page-level flow is written once, in the body, instead of twice. Weighed and rejected: (a) one component with a `source` flag, which would switch two reads, two saves, two plan builders and two stale codes inside a 2,464-line component, and would need the standing answer dressed as a day (an invented `date` and `today`); (b) slots for the add-row act, the van-less cell and the colour picker. Since revision 5 these read state only the body holds: the filters a new row clears, the refusal a van clears, the scroll to a row, a pair's two rows (`atmPartnerOf`), the people's absence and roles, and the van picker's state, which closes and is closed by the slot list, the selection, «تبديل», «تراجع» and a view-only switch (`AtmCrewBoardPage.tsx:855-904, 1095-1101, 1140-1146, 1203-1245, 1289-1294, 1547-1564, 1643-1666`). Slots would have to hand all of that out. | — |
| SC-27 | **The standing page's people** are the board's (`atmCrewPeople`, `crew-people.ts:64-132`: the ATM crew of the branch, seated outsiders named `inCrew: false`), each with `availability: null` — nobody fades, nobody is refused as away. | Fleet: "the STANDING crew asks no date, so the day's availability does not narrow it" (`fixed-roster.service.ts:161-163`). The day's absence is the projection's to apply (SC-12). | — |
| SC-28 | **Vans with no code and no plate** (`isUnidentified`) that no standing row holds are left off the standing page and counted in a notice with the board's words (`operations.crewPlan.vehicles.unidentified`, §22.8.1; the board says them in its van picker, which the standing page does not have); one a standing row holds is drawn on its row, as the board draws an unidentified roster van. | Round 32's rule, which the board applies to the vans it offers, not to those it draws (`crew.service.ts:305-310`). A held van left off could not be cleared, and its rows would keep projecting. | — |

### 22.5 Data model

#### 22.5.1 `atm_standing_crews` — `apps/api/src/modules/atm/standing-crew/standing-crew.model.ts` (new)

`baseFields` + `baseSchemaOptions` (`apps/api/src/shared/base/base.model.ts:17-29`), as the day rows
(`apps/api/src/modules/atm/crew/crew-assignment.model.ts`).

| Field | Type | Meaning |
|---|---|---|
| `vehicleId` | ObjectId, required | the van — the row's only tie to a branch, which is the van's in Fleet (SC-2, SC-4; no van-less standing row) |
| `shift` | `'morning' \| 'evening' \| 'both'`, default `'morning'` | «صباحي» · «مسائي» · «صباحي ومسائي» |
| `vanSlot` | `'main' \| 'evening'`, required | `atmVanSlotOf(shift)`, derived in the service, never sent |
| `sectorId` | ObjectId \| null | «القطاع» → `operations_sectors` |
| `direction` | String \| null | «الاتجاه», stored by `directionResolver` (`crew-direction.ts:50-81`) |
| `plannedTime` | String \| null | «التوقيت», free text ≤ 40 |
| `shiftTypeId` | ObjectId \| null | «النوع» → `operations_shift_types` |
| `rowColour` | palette name \| `'none'` \| null | «اللون», picked by hand on any row (SC-3; the owner's answer to question 22, ST-colour) — the day row's field (`crew-assignment.model.ts:47-52`); `'none'` reads as no colour |
| `leaderEmployeeId`, `specialist1EmployeeId`, `specialist2EmployeeId` | ObjectId \| null | the three slots, one person each (B1) |

No `branchId`, no `pairToken` (SC-2), no `notes`, no `date`. *Since §26 `ordinal` (`'second'` or null) is
in the row, in the key and in the head's below: §26.2.*

```ts
{ vehicleId: 1, vanSlot: 1 }  unique, name 'ux_vehicle_slot', partialFilterExpression: { isDeleted: false }
                              // also the page's and the board's read: vehicleId $in the branch's vans
```

#### 22.5.2 `atm_standing_crew_heads` — `apps/api/src/modules/atm/standing-crew/standing-crew-head.model.ts` (new)

`branchId` (required: the page's branch, a target, never a source), `version` (≥ 0) + base fields;
`{ branchId: 1 }` unique `ux_branch`. The day head's shape exactly
(`apps/api/src/modules/atm/crew/crew-day.model.ts:18-39`): an absent document is version 0; the first
save creates it at 1 (a duplicate key → 409 stale); every later save
`findOneAndUpdate({ branchId, version: expected, isDeleted: false }, { $inc: { version: 1, __v: 1 } })`
inside the save's transaction — `null` → 409 `ATM_STANDING_CREW_STALE`. Only the page branch's head is
read and moved; once a branch becomes a linked source its head is never read again, and a link change is
caught by `filedAs` sent back (standing step 1). Not audited; names nobody.

#### 22.5.3 Repository — `apps/api/src/modules/atm/standing-crew/standing-crew.repository.ts` (new)

The day repository's shape (`apps/api/src/modules/atm/crew/crew-assignment.repository.ts:20-163`),
exported as `atmStandingCrewRepository`, `BaseRepository` with `{}` scope (the service applies the branch
through the vans):
`liveForVehicles(vehicleIds, session?)` (creation order, `ux_vehicle_slot`), `liveByIds(ids, session?)`
(the live rows a save's ids name, whatever their van — standing step 2), `headVersion(branchId)`,
`moveHead(branchId, expected, by, session)`, `softDeleteRow`, `writeRow`, `insertRow`.

### 22.6 The projection — what an unsaved day shows

#### 22.6.1 Where it runs

`apps/api/src/modules/atm/standing-crew/standing-projection.ts` (new, **pure**): `projectStandingCrew(input)
→ { rows: AtmCrewProjectedRowDto[]; leftOff: AtmCrewLeftOffDto[] }`. It builds each standing row as a
`SaveAtmCrewRow` with no `id` and runs over them the save's own checks from
`apps/api/src/modules/atm/crew/crew-plan-checks.ts` — `newlyPlacedVans` / `vanRefusalDetails` (`:71-140`),
`newlyPlacedPeople` / `personRefusalDetails` (`:89-189`), `newlyChosen` / `catalogRefusalDetails`
(`:192-215`), `takenElsewhereDetails` (`:223-246`) — with an empty `saved` map, then `atmCrewPlanIssues`
(`atm-crew.ts:183`).

- **The seam.** Each check gets a structured core, and the `…Details` function the save calls becomes
  that core formatted as `ApiErrorDetail` (`body.rows.<i>.<field>`), unchanged on the wire. The
  projection reads the cores and never parses a path:

  ```ts
  // crew-plan-checks.ts (S14.3) — the cores; each `…Details` = its core's answer mapped by `asDetail`
  export interface AtmCheckRefusal {
    index: number;                                               // the row's place in `rows`
    field: 'vehicleId' | AtmCrewSlotField | 'sectorId' | 'shiftTypeId';
    code: string;                                                // the detail code
    message: string;                                             // a van's code, an employee id, a catalog id
  }
  export const asDetail = (r: AtmCheckRefusal): ApiErrorDetail =>
    ({ field: `body.rows.${r.index}.${r.field}`, code: r.code, message: r.message });
  export const vanRefusals: (placed: readonly PlacedVan[], facts: VanFacts) => AtmCheckRefusal[];
  export const personRefusals: (placed: readonly PlacedPerson[], people: …, away: …) => AtmCheckRefusal[];
  export const catalogRefusals: (chosen: …, active: …, field: 'sectorId' | 'shiftTypeId') => AtmCheckRefusal[];
  export const takenElsewhere: (rows: …, others: readonly AtmSavedRow[], vanCode: …)
    => { vans: AtmCheckRefusal[]; people: AtmCheckRefusal[] };   // the van / person split kept
  ```

  The parameters are today's `…Details` parameters (`crew-plan-checks.ts:116-246`); `VanFacts` names
  `vanRefusalDetails`' `facts` object.
- **The input.** One interface; the service reads every fact once per request and passes it in:

  ```ts
  // standing-projection.ts (S14.3)
  export interface StandingProjectionRow {               // a standing row, its direction already judged
    vehicleId: string; shift: AtmCrewShift; sectorId: string | null; plannedTime: string | null;
    shiftTypeId: string | null;
    rowColour: OperationsCrewRowColourSetting | null;    // as read, through `canonicalCrewRowColour` (SC-3)
    leaderEmployeeId: string | null;
    specialist1EmployeeId: string | null; specialist2EmployeeId: string | null;
    direction: string | null;                            // the text the save will take (below)
    directionRefused: 'TOO_SMALL' | 'TOO_BIG' | null;    // set → `direction` is null and it is left off
  }
  export interface StandingProjectionInput {
    rows: readonly StandingProjectionRow[];  // the board's vans' standing rows: Fleet's code order, main first
    vans: ReadonlyMap<string, AtmVanCheckFacts>;   // those vans' facts — as built, from the read's `atmVans` (§22.17)
    atmOperationIds: ReadonlySet<string>; filedAs: ReadonlySet<string>;
    onRoster: ReadonlySet<string>;           // the day's Fleet roster (`dutyRowsOn`)
    inWorkshop: ReadonlySet<string>;         // that day (`vansInWorkshop`)
    people: ReadonlyMap<string, AtmPersonCheckFacts>;            // `atmCrewPeople` over the standing seats
    away: ReadonlyMap<string, OperationsCrewAvailability>;      // that day (`atmCrewAvailabilityOn`)
    activeSectors: ReadonlyMap<string, boolean>; activeTypes: ReadonlyMap<string, boolean>;
    others: readonly AtmSavedRow[];          // other branches' live rows of the date (`liveForDate` minus `filedAs`)
    vanCode: (vehicleId: string) => string;
  }
  export const projectStandingCrew: (input: StandingProjectionInput)
    => { rows: AtmCrewProjectedRowDto[]; leftOff: AtmCrewLeftOffDto[] };
  ```
- **The direction** is resolved before the pure call, by the save's own `directionResolver()`
  (`crew-direction.ts:50-81`) with no kept text. The text it returns is judged again by the same
  resolver, because the save judges the text it is sent — the respelling, not the standing text
  (Round 28b, `apps/web/src/modules/operations/lib/standing-load.ts:113-135`): the first of (the
  respelling, the stored text) that the resolver takes is projected, and a `TOO_SMALL` / `TOO_BIG`
  refusal becomes a left-off field. One resolver serves the read (one areas read).

The board service (`crew.service.ts` `read()`, `:228-355`) calls it on an unsaved day.

```mermaid
sequenceDiagram
  participant W as Board page
  participant B as GET /atm/crew-board
  participant D as atm_crew_days · atm_crew_assignments
  participant S as atm_standing_crews
  participant F as Fleet · HR · catalogs
  W->>B: date, branchId
  B->>D: the board branch's head first, then the heads and rows of every branch filed as the board's
  alt a head or a row exists — the day is saved
    B-->>W: projection null, rows as stored (even emptied)
  else the day was never saved
    B->>S: the standing rows of the board's vans
    B->>F: ATM vans, the day's roster, workshop, people with roles and absence, catalogs, areas
    B->>D: other branches' live rows of the date (save step 9's facts)
    B->>B: each direction by directionResolver, then projectStandingCrew (the save's own checks on new rows), leaving off what they refuse
    B-->>W: projection with rows and leftOff, version 0
  end
  Note over W: the draft starts from the projection, and «حفظ» writes it as new rows (SC-14)
```

#### 22.6.2 The restrictions, in order — each one the save's

Rows are read for the board's vans only (SC-4), so a standing row's van is always an active ATM van of
the board's branch: save step 4's `NOT_ACTIVE` / `NOT_ATM` / `OTHER_BRANCH` cannot arise. Save steps 1–3
and 8 do not depend on a row — the write rule and `filedAs` (the board's, sent back), the past day (no
past day is saved, projected or not), the ids (a projected row has none), the head (version 0, SC-14) —
so the projection mirrors save steps 4–7 and 9 and the plan schema, one row each below. For each
standing row of the board's vans, in Fleet's vehicle-code order (`atmVans`' order), main before evening:

| # | Asked | If refused | `leftOff` | The save's rule it mirrors |
|---|---|---|---|---|
| 1 | off the day's Fleet roster: not in the workshop that day | the row is left off | `what: 'row'`, `IN_WORKSHOP` | save step 4 (`IN_WORKSHOP` only off the roster) |
| 2 | no other branch's live row of the date holds the van in that van slot | the row is left off | `'row'`, `TAKEN` | save step 9 / `ux_date_vehicle_slot` |
| 3 | on the roster and in the workshop | the row stays with its shift, sector, direction, time, type and colour; **every seat is withdrawn** | per seat, `IN_WORKSHOP`, with the person | none (the save allows it) — Fleet's rule, SC-12, question 20 |
| 4 | each seat: of the crew, not exited, not absent or on leave that day, a role recorded, the role fits the slot | the seat is emptied | per seat, `NOT_CREW` / `EXITED` / `ABSENT` / `ON_LEAVE` / `NO_ROLE` / `WRONG_SLOT` / `RESERVE_SLOT` | save step 5, `personRefusalDetails` |
| 5 | each seat: no other branch's live row of the date seats him in a clashing shift | the seat is emptied | per seat, `TAKEN` | save step 9, `takenElsewhereDetails` |
| 6 | the sector, the type: live and active | the field is left empty | `'sectorId'` / `'shiftTypeId'`, `NOT_ACTIVE` | save step 6 |
| 7 | the direction, as a new row's (§22.6.1) | the field is left empty | `'direction'`, `TOO_SMALL` / `TOO_BIG` | save step 7, `directionResolver` |
| 8 | the result: `atmCrewPlanIssues`, again until it finds nothing | a later seat (`SAME_PERSON_IN_ROW`, `PERSON_SHIFT_TAKEN`) emptied, a later row (`VAN_SHIFT_TAKEN`) left off | the issue's code; `DUPLICATE_ROW_ID` and `PAIR_TAKEN` cannot arise (a projected row has no `id` and no pair token) and are skipped | the plan schema's `superRefine` |

The time and the colour are carried as stored (SC-3); no projected row carries a pair token (SC-2). Of a van on the day's roster the projection
carries only the standing row's fields and seats: Fleet's drivers on the van's card stay the day's. Row 8
can fire: a linked source and its target had separate standing pages before the link, so one person may
sit on a morning row of each; and a row left off by rows 1–2, or a seat emptied by rows 3–5, can change
the issues of the rows after it — so the guard runs after rows 1–7 and again until it finds nothing.
`standing-projection.spec.ts` pins both.

The projection is at most two rows a van (SC-2), inside the save's cap of 500 rows (`atm-crew.ts:263-276`,
K-9). The save accepts it **as of the read**: a fact the save checks that changes between the read and
the save (a role set, an absence recorded, the van taken off Fleet's roster while in the workshop,
another branch's save) refuses the save as it refuses any draft, and the board's realtime re-read
brings a fresh projection to an untouched draft (SC-16, K-14). Row 3 is the projection's rule, not the
save's: a roster van that enters the workshop after the read is saved with the seats the projection
would now withdraw, as a desk's own seat on such a van is saved today.

#### 22.6.3 The board's answer on an unsaved day

- `vans` — the roster vans as today (`crew.service.ts:257-303`), each with `main: null`,
  `evening: null`; then every **off-roster van a projected row holds** (SC-11), in Fleet's vehicle-code
  order, `onRoster: false`, `isAtmVan: true`, no drivers.
- `freeVans` — as today minus the vans projected rows hold (the web offers them again once a desk
  removes their rows: `atmVanChoices` reads off-roster vans of the draft and of the answer,
  `atm-crew-plan.ts:611-701`).
- `workshopVehicleIds` — read for the shown vans and the projected off-roster ones.
- `people` — `atmCrewPeople(branchId, standingSeats, links)`, so a person left off as `NOT_CREW` is
  named (`inCrew: false`, never offered); `availability` for all of them (`atmCrewAvailabilityOn`). As
  built, this is §8.6 step 8's one read, over the rows' seats and the standing seats together, made
  before the projection, which takes its facts from it (`crew.service.ts:405-413`).
- `version: 0`, `projection: { rows, leftOff }`. No standing row on the branch's vans →
  `projection: null` (nothing to show; the day reads as today).
- A board tab opened before S14 reads no `projection`: it would draw such a day blank, and an
  off-roster van above (`main: null`) as a blank main row that is content. §22.13's deploy step 1 has
  open board tabs reloaded after the release.
- **The order of the reads**, each only when the one before leaves the day unsaved: today's
  `dayVersion(target, date)` and `liveForBranchDay(filedAs, date)` (unchanged; version 0 and no row
  goes on); then `anyDayHead(filedAs, date): Promise<boolean>` (new in `crew-assignment.repository.ts`:
  a live head of any branch filed as the board's on the date, `ux_branch_date`; true → saved,
  `projection: null`); then the standing rows of the branch's vans (`liveForVehicles`, `ux_vehicle_slot`;
  none → `projection: null`, no further read); then the projection's own facts — `liveForDate(date)`
  for the other branches' rows (`ix_date`) and the standing vans' workshop that day
  (`vansInWorkshop`), read together, then the directions through one resolver — K-13. As built, the
  vans' facts are those `atmVans` already answered (every standing row's van is one of them), and the
  standing seats' facts come with the people's read above (`crew.service.ts:273-322, 394-436`).
  `dayVersion` stays called once, for the target.

#### 22.6.4 Risks

| # | Risk | Mitigation |
|---|---|---|
| K-13 | **Performance.** Every read of an unsaved day computes the projection, and a day a branch leaves to the standing crew is never saved, so this is the board's ordinary read: four reads more than a saved day's (the heads of the branches filed as the board's, `anyDayHead`; the standing rows by `ux_vehicle_slot`; the other branches' rows of the date by `ix_date` — `liveForDate` reads the whole company's day, `crew-assignment.repository.ts:45-52`; the standing vans' workshop that day — as built; the standing seats are read with the board's people, in its one people read) and one resolver for the directions. Every standing save signals the branch with no date (SC-16), so every open board of the branch, whatever its date, and the standing page refetch — as a role save does today. | The facts are read once per request and passed to the pure projection; one resolver serves every direction; a branch with no standing row stops after two indexed reads, the heads and the standing rows (§22.6.3). Target: an unsaved day's read within a saved day's plus those reads, measured on staging as K-9's (§22.13, deploy step 2). Not determined from the code, and read there: how many ATM vans each branch runs, and how many days a branch leaves to the standing crew. |
| K-14 | **Read to save.** The save accepts the projection as of the read. A fact the save checks that changes in between — a role set, an absence recorded, a van taken off Fleet's roster while in the workshop, another branch's save — refuses that save as it refuses any draft; Fleet's and HR's changes are not signalled to an open board (G-37). A roster van that enters the workshop after the read is not one of them: the save keeps the seats the projection would now withdraw (§22.6.2 row 3 is the projection's rule only). | The refusal lands on its row and box in the save's words, as for any draft; day saves, role saves and standing saves signal the branch, and an untouched draft takes a fresh projection (SC-16); a reload re-reads every fact. |

### 22.7 API

#### 22.7.1 Endpoints

| Method & path | Guard | Validation | Answer | Notes |
|---|---|---|---|---|
| `GET /atm/standing-crew?branchId=` | `authenticate`, `authorize('atmCrew.view')` | query `AtmStandingCrewQuerySchema` | `AtmStandingCrewDto` | `requireAtmCrewReadable(…, 'query.branchId')` (`crew-branch.ts:63-81`): 400 `OUT_OF_REACH` outside the read reach; `branchId` missing → 400 (zod) |
| `POST /atm/standing-crew` | `authenticate`, `authorize('atmCrew.plan')`, `rateLimit` `atm-standing-crew-save` 30/min per user | body `SaveAtmStandingCrewSchema` | `AtmStandingCrewResultDto` | §22.7.3 |
| `GET /atm/crew-board/context` | unchanged | — | `AtmCrewContextDto` | the standing page reads it too (SC-4) |
| `GET /atm/crew-board?date=&branchId=` | unchanged | unchanged | `AtmCrewBoardDto` **+ `projection`** | §22.6 |
| `POST /atm/crew-board` | unchanged | unchanged | unchanged | a projected day's first save is an ordinary save (SC-14) |

Folder `apps/api/src/modules/atm/standing-crew/` (new): the two models, the repository, the snapshot
(`standing-crew-snapshot.ts`, the audited facts and the DTO), the projection, `standing-crew.service.ts`,
`standing-crew.controller.ts` (thin, ADR-003), `standing-crew.routes.ts`. Mounted in
`apps/api/src/modules/atm/atm.module.ts` beside `/atm/crew-board` (`:529-531`).

#### 22.7.2 Contracts — `packages/contracts/src/modules/atm-standing-crew.ts` (new) and `atm-crew.ts`

Sketches: the names and shapes to build, derived from the board's so that a field the board's row gains
reaches the standing and projected rows too.

```ts
// atm-standing-crew.ts (new) — imports atm-crew.ts; exported from packages/contracts/src/index.ts beside atm-crew (:89)
export const AtmStandingCrewQuerySchema = z.object({ branchId: objectId() }).strict();
/** The board's row with a van required and no pair token (SC-2); its colour kept (SC-3); strict: a
 *  `pairToken`, notes or a date is refused. */
export const SaveAtmStandingRowSchema = SaveAtmCrewRowSchema
  .omit({ pairToken: true })
  .extend({ vehicleId: objectId() })
  .strict();
export const SaveAtmStandingCrewSchema = z.object({
  branchId: objectId(), version: z.number().int().min(0),
  filedAs: z.array(objectId()).min(1).max(ATM_BRANCH_LINKS_MAX + 1),
  vehicleIds: z.array(objectId()).max(500), // the vans the page drew (its `vans`) — the code review of §22
  rowsStamp: z.string().min(1).max(128),     // the answer's, sent back — its second code review
  rows: z.array(SaveAtmStandingRowSchema).max(500),
}).strict().superRefine(atmCrewPlanIssuesToZod); // the board's own: a standing row is a SaveAtmCrewRow
                                                 // with no token, so PAIR_TAKEN cannot arise

export type AtmStandingRowDto = Omit<AtmCrewRowDto, 'vehicleId' | 'pairToken'> & { vehicleId: string };
export interface AtmStandingVanDto {
  vehicleId: string; vehicleCode: string; uncoded: OperationsUncodedVehicleDto | null;
  main: AtmStandingRowDto | null; evening: AtmStandingRowDto | null;
}
export interface AtmStandingCrewDto {
  branch: { id: string; name: LocalizedString }; canPlan: boolean; version: number; filedAs: string[];
  vans: AtmStandingVanDto[];      // every active ATM van of filedAs, in Fleet's vehicle-code order (SC-4, SC-28)
  workshopVehicleIds: string[];   // today, context only (SC-20)
  unidentifiedVehicles: number;   // SC-28
  rowsStamp: string;              // the live rows of `vans`, digested — the second code review of §22
  people: AtmCrewPersonDto[];     // availability: null (SC-27)
  peopleSource: AtmCrewPeopleSource;
  sectors: OperationsSectorDto[]; directions: string[]; shiftTypes: OperationsShiftTypeDto[];
}
export type AtmStandingCrewResultDto = AtmStandingCrewDto & { changedCount: number };
```

```ts
// atm-crew.ts — the board's wire gains (the projection's types live here, so atm-crew.ts imports nothing new)
export type AtmCrewProjectedRowDto =                // the colour carried (SC-3), no pair token (SC-2)
  Omit<AtmCrewRowDto, 'id' | 'vehicleId' | 'pairToken' | 'createdAt'> & { vehicleId: string };
export const ATM_STANDING_LEFT_OFF_WHAT = ['row', ...ATM_CREW_SLOT_FIELDS, 'sectorId', 'shiftTypeId', 'direction'] as const;
export type AtmStandingLeftOffCode =
  | 'IN_WORKSHOP' | 'TAKEN' | 'NOT_ACTIVE'
  | 'NOT_CREW' | 'EXITED' | 'ABSENT' | 'ON_LEAVE' | 'NO_ROLE' | 'WRONG_SLOT' | 'RESERVE_SLOT'
  | 'TOO_SMALL' | 'TOO_BIG' | 'SAME_PERSON_IN_ROW' | 'PERSON_SHIFT_TAKEN' | 'VAN_SHIFT_TAKEN';
export interface AtmCrewLeftOffDto { vehicleId: string; vehicleCode: string; vanSlot: AtmCrewVanSlot;
  shift: AtmCrewShift;                    // the standing row's, for «{{van}} ({{shift}})» (§22.9.2)
  what: (typeof ATM_STANDING_LEFT_OFF_WHAT)[number]; code: AtmStandingLeftOffCode; employeeId: string | null; }
export interface AtmCrewProjectionDto { rows: AtmCrewProjectedRowDto[]; leftOff: AtmCrewLeftOffDto[]; }
export interface AtmCrewBoardDto {        // atm-crew.ts:377 — every field as today, and one more (S14.3):
  /** SC-9 — null on a saved day, and when no standing row holds a van of the branch. */
  projection: AtmCrewProjectionDto | null;
}
```

The types above land in S14.1; the required `projection` field lands in S14.3, with the read that
fills it and the two web fixtures that build a whole `AtmCrewBoardDto` (§22.12) — a field no code sets
would fail the typecheck of S14.1 and S14.2.

The codes are the save's own detail codes (`errors/index.ts:613-638`'s comments) and the plan issue
codes; §22.9.2 says which words each takes.

#### 22.7.3 `POST /atm/standing-crew` — `atmStandingCrewService.save(input, ctx)` — every refusal writes nothing

| Step | Check | Answer |
|---|---|---|
| 1 | the write rule on `body.branchId` (`requireAtmCrewPlannable`, `crew-branch.ts:88-97`); then `body.filedAs` equals, as a lowercased set, the current `branchesFiledAs(links, b)` | 400 `OUT_OF_REACH` (`body.branchId`) when the branch is outside the caller's read reach; 403 when he reads it but does not plan it; a different `filedAs` → 409 `ATM_STANDING_CREW_STALE` |
| 2 | the page's vans read again (`atmVans(filedAs, …)`) and their live standing rows (`liveForVehicles`); the body's ids (lowercased first, as the board's save does, §8.10) read by id (`liveByIds`); *since the code review of §22:* the body's `vehicleIds`, the vans the page drew; *since its second code review:* the body's `rowsStamp`, the stamp of the rows the page drew | an id naming no live standing row → 400 `VALIDATION_FAILED` `{ field: 'body.rows.i.id', code: 'UNKNOWN_ROW', message: id }`; an id naming a live row whose van is no longer the page's (Fleet moved it, or it stopped being an active ATM van, since the read) → 409 `ATM_STANDING_CREW_STALE`; a van of the page holding a live standing row that `vehicleIds` does not list (Fleet moved it in, or made it an active ATM van again, since the read) → 409 `ATM_STANDING_CREW_STALE` — its rows arrive with it (SC-4); the live rows of the page's vans giving another stamp than `rowsStamp` (another page wrote a drawn van's rows since the read, while Fleet had the van there) → 409 `ATM_STANDING_CREW_STALE` — a drawn van's rows are never overwritten or deleted unseen |
| 3 | vans newly placed (a new row's, or other than its saved row's): among the page's vans — `vanRefusalDetails` over `vanFacts`, the ATM operations and `filedAs`, every van treated as on the roster (**no workshop**) | 422 `ATM_CREW_VEHICLE_REFUSED` `{ field: 'body.rows.i.vehicleId', code: 'NOT_ACTIVE' \| 'NOT_ATM' \| 'OTHER_BRANCH', message: vehicleCode }` |
| 4 | people newly placed: `atmCrewPeople(b, ids, links)`; **no absence** (`personRefusalDetails` with an empty `away` map) | 422 `ATM_CREW_PERSON_REFUSED` `{ field: 'body.rows.i.<slot>', code: 'NOT_CREW' \| 'EXITED' \| 'NO_ROLE' \| 'WRONG_SLOT' \| 'RESERVE_SLOT', message: employeeId }` |
| 5 | a sector or type newly chosen: live and active (a kept archived one stays) | 422 `ATM_CREW_UNKNOWN_SECTOR` / `ATM_CREW_UNKNOWN_SHIFT_TYPE` `{ field, code: 'NOT_ACTIVE', message: id }` |
| 6 | «الاتجاه»: `directionResolver()` with the saved row's text as `kept` (`operations-boundary.ts:54`) | 400 `TOO_SMALL` / `TOO_BIG` |
| 7 | transaction (`unitOfWork`): the compare-and-set on `b`'s head | 409 `ATM_STANDING_CREW_STALE` |
| 8 | writes: soft-delete the live rows of the page's vans that the body does not name, then updates (only when the facts differ), then creates; an E11000 on `ux_vehicle_slot` (another page saved that van slot first — a link changed under both) | 409 `ATM_STANDING_CREW_STALE` |

At the validation edge, `atmCrewPlanIssuesToZod` (the board's own refinement) answers 400
`VALIDATION_FAILED` with `CUSTOM` and the plan code in `message` (`DUPLICATE_ROW_ID`,
`SAME_PERSON_IN_ROW`, `VAN_SHIFT_TAKEN`, `PERSON_SHIFT_TAKEN`), as the board's schema does (§8.1).
`PAIR_TAKEN` cannot arise: the strict schema refuses a row that sends `pairToken` (400
`VALIDATION_FAILED`, before the refinement runs). **A main row with nothing but its van**
(`shift: 'morning'`, no person, no sector, direction, time or type) is nothing to keep: a new one is not
created, and a saved one sent so is deleted. This is the web's rule (a listed van's blank «صباحي» row is
not content and is never sent, §22.8.3), and it keeps a row that holds nothing from bringing an off-roster
van onto every day (SC-11). A blank evening row, and a main row whose shift is «صباحي ومسائي», are
content, as on the board. After commit: `auditService.recordMany` (SC-18) when a row was written, then
`signalCrewBoard(b, null)` (`apps/api/src/modules/atm/crew/crew-signals.ts:17-30`) — as built, on every
accepted save, as the board's save signals (`crew.service.ts:810-818`). Answer: the page as read, plus
`changedCount` (the rows created, updated and deleted).

**As built (S14.2, 2026-12-09).** "Nothing but its van" also asks that the row has **no colour**
(`isNothing`, `apps/api/src/modules/atm/standing-crew/standing-crew.service.ts`). The list above names
no person, sector, direction, time or type, and says it is the web's rule; the web's rule reads the
colour too (`atmIsBlank` → `isBlankRow`, `rowColour === null`,
`apps/web/src/modules/operations/lib/crew-plan.ts:311-317`), so a main row holding only a colour is
content there and is sent. Since the colour is kept (ST-colour «يحفظ اللون كمان»), dropping it on the
server would lose the colour a desk picked. A main row with only a colour is therefore kept.

**Since the code review of §22 (2026-12-09).** Step 2's last check, and `vehicleIds` in the body
(§22.7.2), are new. The head moves only on this page's saves (`moveHead`,
`standing-crew.repository.ts:68-95`), and Fleet never moves it. Step 8 deleted every live row of the
vans read again at save time that the body did not name. A van Fleet moved into the branch, or made an
active ATM van again, after the desk read the page therefore lost its standing rows unseen on the next
save, with a 200 answer, against SC-4. The body did not say which vans the page drew, so the save could
not tell such a van from one whose rows the desk emptied: both are named by no row. The web sends the
vans of the answer it drew (§22.8.3), and the save refuses a page van that holds a live row and is not
among them. A van that joined with no row is no conflict: nothing of it is lost. Step 8's "the live rows
of the page's vans" is therefore always rows of vans the page drew. A tab read on a source before a
link, kept open through the link and its removal, sends the same `version` and `filedAs` again, so this
check does not catch it: G-41.

**Since the second code review of §22 (2026-12-13).** The vans' check did not hold SC-4 for a van the
page drew. Fleet moved it to another branch after the read; that branch's page changed its main row and
added an evening row, moving that branch's head alone; Fleet moved it back. The old tab's save matched
on the head, `filedAs` and `vehicleIds`, so step 8 wrote its old main row over the change and deleted
the evening row, with a 200 (integration case 17 failed so before the fix). A list of vans cannot tell rows written
elsewhere since the read from the rows the page drew; the rows can. The read answers `rowsStamp`: the
live standing rows of its vans, each one's id and write count (`__v`, which every write and soft delete
of the repository moves, `standing-crew.repository.ts:105, 122`), in id order, digested with SHA-256
(`atmStandingRowsStamp`, `apps/api/src/modules/atm/standing-crew/standing-crew-snapshot.ts:60-76`;
answered at `standing-crew.service.ts:258`). The body sends it back (required, §22.7.2), and step 2
answers 409 stale when the rows read again give another stamp (`:307-313`). A row created, changed or
deleted between the read and the save, by any page, changes it. The check runs before the transaction,
as the vans' check does; the head's compare-and-set inside it still decides between two saves of this
page. It also refuses G-41's case on this page: the rows a target's page wrote for a source's vans
while the link stood change the stamp of the source's vans (integration case 18; §22.14). The vans'
check stays as built: it names the case of a van that joined.

#### 22.7.4 Error codes — `packages/contracts/src/errors/index.ts`, after the crew block (`:607-638`)

| Code | HTTP | Details | ar | en |
|---|---|---|---|---|
| `ATM_STANDING_CREW_STALE` (new) | 409 | — | تغيّر الطاقم الثابت في أثناء عملك: حفظه مكتب آخر، أو تغيّر ربط الفروع، أو نُقلت إحدى سياراته في «الحركة». عُرضت تغييراته مع تغييراتك؛ راجعها ثم احفظ مرة أخرى. | The standing crew changed while you worked: another desk saved it, the branch links changed, or Fleet moved one of its vehicles. Its changes are shown with yours; check them and save again. |
| `ATM_CREW_VEHICLE_REFUSED` (reused) | 422 | `NOT_ACTIVE`, `NOT_ATM`, `OTHER_BRANCH` | the board's words (`atm.crew.refusal.vehicle.*`, e.g. «السيارة {{code}} ليست سيارة صراف آلي في «الحركة»») | the board's |
| `ATM_CREW_PERSON_REFUSED` (reused) | 422 | `NOT_CREW`, `EXITED`, `NO_ROLE`, `WRONG_SLOT`, `RESERVE_SLOT` | the board's (`atm.crew.refusal.person.*`) | the board's |
| `ATM_CREW_UNKNOWN_SECTOR` / `ATM_CREW_UNKNOWN_SHIFT_TYPE` (reused) | 422 | `NOT_ACTIVE` | the board's | the board's |
| `VALIDATION_FAILED` (reused) | 400 | `OUT_OF_REACH`, `UNKNOWN_ROW`, `CUSTOM` + plan code, `TOO_SMALL`, `TOO_BIG` | the board's | the board's |

Reused codes keep the web's refusal mapping (`atmPlanRefusal`, `atm-crew-plan.ts:1079`) generic: the
standing body's rows carry the board's field names. Two changes make it serve both pages (§22.8.1): its
`sent` is the shared row shape (`atmSentRows`' answer: the board's rows and their keys, in the order
both pages send them), and it words `ATM_STANDING_CREW_STALE` (`atm.crew.error.ATM_STANDING_CREW_STALE`)
as it words `ATM_CREW_PLAN_STALE` today (`:1090`) — without it the code would fall back to the server's
English (`errorMessage`). `ATM_CREW_DAY_IN_PAST`, `IN_WORKSHOP`, `ABSENT`,
`ON_LEAVE`, `ATM_CREW_PLAN_STALE`, `ATM_CREW_VEHICLE_TAKEN` and `ATM_CREW_PERSON_TAKEN` are never sent
by the standing save.

#### 22.7.5 The standing page's read — `atmStandingCrewService.page(query, ctx)`

1. The branch (`requireAtmCrewReadable`), `filedAs`.
2. **First, on its own:** the head's version (the board's order, §8.6 step 2: a save between the two
   reads gives newer rows under the older version, never the reverse). Then in parallel: `atmOperationIds()`,
   sectors, shift types, area names, `vehicleTypeNames()`; then `vans = atmVans(filedAs, operationIds)`
   and their live rows (`liveForVehicles`).
3. Each van with its main and evening standing rows, in Fleet's vehicle-code order; the unidentified vans
   no row holds left out and counted (SC-28).
4. `workshopVehicleIds = vansInWorkshop(shown, today)` (context only).
5. `people = atmCrewPeople(b, seats of the rows, links)`, `availability: null`.
6. `canPlan = atmCrewPlans(ctx, b)` — no past term: the standing crew is no day's (as the roles list,
   `apps/api/src/modules/atm/crew-roles/crew-roles.service.ts:52-53`).

### 22.8 Web — «الطاقم الثابت للصراف الآلي», the standing page

#### 22.8.1 Files

- `apps/web/src/modules/atm/components/crew/AtmCrewPlanBody.tsx` (new, S14.4): the body moved out of
  `AtmCrewBoardPage.tsx` (SC-26). It holds:
  - the bar's shared controls: «الفرع», the search, the filters, the type strip, Excel, «تراجع», «حفظ»;
  - the table: the van's card with its two halves (`atmCardHalves`), the shift chip, the not-crew tag,
    «تبديل», the short-crew mark, the slots, «القطاع» to «النوع», and the row actions — the colour
    picker (`RowColourPicker byHand`) on every row, the bin, «+»;
  - the pools, with P9's reserve tone (`CrewPlanExtraRoleProvider`, today `:2463`);
  - the gestures, the slot list, the swap window, and the draft with its undo and rebase
    (`rebaseAtmDraft`);
  - the pre-save check (`atmCrewPlanIssues`), the refusal on its row and box, the leave guard
    (`useUnsavedGuard`) and its dialog;
  - the "no branch" prompt and the people notices (today `:2195-2241`);
  - while `vanless` is set, the board's van-less rows: «إضافة صف بدون سيارة» (`addRow`), the «بدون
    سيارة» cell's `VanPicker` on a card's top half, the floating `CrewVehiclePicker`, giving a van
    (`giveVan`) and taking it back (`dropVan`).

  The body reads no address parameter. Its props (a sketch of the names and shapes to build; the bodies
  are today's code, moved):

  ```ts
  /** What a page's slot gets from the body. */
  export interface AtmCrewPlanBodyApi {
    canPlan: boolean;
    /** The leave guard: `go` at once while clean, through the leave dialog while dirty. */
    confirmLeave: (go: () => void) => void;
  }
  export interface AtmCrewPlanBodyProps {
    /** A change of it starts a new draft; the same value rebases under a new answer (DC-16). The board:
     *  its answer's `${date}|${branch.id}`; the standing page: its answer's `branch.id`; null before one. */
    identity: string | null;
    serverRows: readonly AtmPlanRow[];       // `toAtmRows(board)` / `toAtmStandingRows(dto)`
    /** A record (the board's `isCrewRecord`): the server's rows are drawn, the draft is kept, and its
     *  count of changes is reported through `onLost` (the board's `lostOnRecord`, its toast and mark). */
    frozen: boolean;
    onLost?: (count: number) => void;
    /** S14.5 — the server's rows are a projection: «حفظ» is live on them untouched while one is content (§22.9.3). */
    projected: boolean;
    canPlan: boolean;                         // the page's rule: the plan key, the branch, not frozen
    /** The table's read. `onRetry` also re-reads after a refused van and is the colour picker's retry. */
    loading: boolean; error: unknown; onRetry: () => void;
    noRows: string;                           // the table's empty words when there is no row at all
    noVans: string | null;                    // the «no ATM van» notice's words, or null: no notice
    /** «الفرع» and the context's state. `onChange` runs through the leave guard (another branch is another
     *  draft). While `id` is null the body draws only the bar and one line: a spinner while `pending`, the
     *  error with «إعادة المحاولة» (`onRetry`) on `error`, else `none`. */
    branch: {
      id: string | null; options: readonly AtmCrewContextDto['branches'][number][];
      onChange: (id: string) => void;
      pending: boolean; error: unknown; onRetry: () => void; none: string;
    };
    people: readonly AtmCrewPersonDto[]; peopleSource: AtmCrewPeopleSource | null;   // null before an answer (as built)
    sectors: readonly OperationsSectorDto[]; directions: readonly string[];
    shiftTypes: readonly OperationsShiftTypeDto[];
    workshopVehicleIds: readonly string[]; unidentifiedVehicles: number;
    /** The board's van-less rows (above), over its free vans; null on the standing page: no add-row act,
     *  no van picker, every row has a van, and `unidentifiedVehicles` is said in a notice instead (SC-28). */
    vanless: { freeVans: readonly AtmCrewFreeVanDto[] } | null;
    workshopChip: boolean;                    // true: the workshop count in the strip (the board); false:
                                              // «في الصيانة اليوم» on each such van's card (as built, SC-20)
    head?: ReactNode;                         // S14.6 — above the frame: the standing page's header and rule line
    /** «حفظ»: the body builds `sent = atmSentRows(rows)` and runs the pre-save check over `sent.rows`; a
     *  clash is worded on its row as a refusal. Else it calls `save(rows)`: the page sends its own body,
     *  built from the same draft (`toAtmPlan(…, draft)` / `toAtmStandingPlan(…, draft)`, whose rows and keys
     *  are `atmSentRows(draft)`'s, the standing one without `pairToken`), and answers the saved rows
     *  (`toAtmRows` / `toAtmStandingRows` of the answer) and `changedCount`, or throws the `ApiError` as
     *  received. The body then starts the draft from the saved rows, or words the refusal with
     *  `atmPlanRefusal(failure, sent, …)` on its row and box. */
    save: (draft: readonly AtmPlanRow[]) => Promise<{ rows: readonly AtmPlanRow[]; changedCount: number }>;
    savedKey: 'atm.crew.saved' | 'atm.standingCrew.saved';   // the success toast's words (S14.6 widens it)
    excel: { stem: string; day: string; name?: string; trailer?: string | null };   // `atmCrewSheet`'s options
    slots?: {
      bar?: (api: AtmCrewPlanBodyApi) => ReactNode;       // after «الفرع»: the board's day box (`DayBox`, `:2102`)
      marks?: (api: AtmCrewPlanBodyApi) => ReactNode;     // the acts, first: the record mark and «العودة إلى
                                                          // اليوم» (`:1966-1990`), the standing mark (S14.5)
    };
  }
  ```

  Where today's code reads the page's state, the body reads a prop:

  | Today (`AtmCrewBoardPage.tsx`) | In the body |
  |---|---|
  | `isRecord` (`:532-536`): the server's rows drawn, «للعرض فقط» withheld (`:1965`) | `frozen`: «للعرض فقط» is the body's while `!canPlan && !frozen`; on a frozen day the page's `marks` slot draws what stands there |
  | `saveCrew.isPending`: the rebase test (`:563`), «تراجع» (`undoableStep`, `:1093`), «حفظ» (`:2054-2055`) | the body's own `saving` state, true while `save` runs |
  | `board.refetch()`: a refused van (`:1365`), the colour picker's retry (`:1770`), the table (`:2314`) | `onRetry` |
  | `board.data?.freeVans`: the van picker's choices (`:2396`), a refused van's code (`vanCodeOf`, `:1328-1335`) | `vanless.freeVans` (none while `vanless` is null) |
  | `board.isPending`, `board.error` (`:2312-2313`) | `loading`, `error` |
  | `context.isPending`, `isError`, `error`, `refetch`, and `atm.crew.branchNone` (`:2195-2218`) | `branch.pending`, `branch.error`, `branch.onRetry`, `branch.none` |
  | `atmVanCount === 0` (`:1821-1827`) → `atm.crew.noVans` (`:2222-2226`) | `noVans`: the board passes those words when its count is 0 |
  | `operations.crew.noVehicles` when there is no row (`:2315-2319`) | `noRows` |
  | `setBranch` through `guard.confirmLeave` (`:1415-1420`) | `branch.onChange`, run by the body through its guard |
  | `setDay` through `guard.confirmLeave` (`:1407-1414`) | the page's `bar` slot: `setDay` through `api.confirmLeave` |
  | `lostOnRecord` (`:601-609`) and its toast | the body counts it while `frozen` and reports it through `onLost`; the page keeps the toast and the mark |
  | `t('atm.crew.saved', { count: pending })` (`:1398`) | `t(savedKey, …)`: `pending` in S14.4, the answer's `changedCount` from S14.5 (§22.9.3) |

  The people notices keep their words and conditions on both pages (`atm.crew.roster.*`,
  `atm.crew.pools.noRoles` with the roles screen's link for `branch.id`; the settings link by the body's
  own `useCan`). While `vanless` is null and `unidentifiedVehicles > 0`, one more notice
  (`data-atm-crew-notice="unidentified"`) says `operations.crewPlan.vehicles.unidentified` with the
  count (SC-28); the board says it in its van picker, as today. Who owns what: the body holds the
  draft, `pending`, `dirty`, `saving`, the guard, the refusal and `sent`; the page holds the read,
  `isRecord` (passed as `frozen`), `lostOnRecord` (from `onLost`), the day, and its marks. S14.4 builds
  every prop its move needs (`vanless`, `noVans`, `branch`'s state and `none` included); `projected`
  and `excel.trailer` arrive with S14.5, `head`, `excel.name` and the standing `savedKey` with S14.6 —
  each with the slice that first reads it.
- `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx` keeps the day: `?date=` and `?branch=`,
  `useRememberedFilters`, `useAtmCrewContext`, `useAtmCrewBoard`, `useSaveAtmCrewPlan`, `isCrewRecord`
  and `lostOnRecord` with its toast, the day box, the record mark and «العودة إلى اليوم» (back to
  today), the standing mark (§22.9.2), `toAtmPlan`. It renders `AtmCrewPlanBody` with `identity`,
  `frozen={isRecord}`, `projected: board.data?.projection != null` (S14.5), `vanless={{ freeVans:
  board.data?.freeVans ?? [] }}`, `noVans` (`t('atm.crew.noVans')` when its count of ATM vans is 0,
  else null), `noRows: t('operations.crew.noVehicles')`, `branch.none: t('atm.crew.branchNone')`,
  `workshopChip: true`, `savedKey: 'atm.crew.saved'`, `excel: { stem: t('atm.crew.fileStem'), day: day
  || 'board' }`, and the two slots. Its `save` is `(draft) =>` the mutation of `toAtmPlan(day, branch,
  board.data.version, board.data.filedAs, draft).body` (`branch` and `board.data` are set whenever the
  body draws a row), answering `toAtmRows(answer)` and `answer.changedCount`.
- `apps/web/src/modules/atm/pages/AtmStandingCrewPage.tsx` (new): `<CrewPlanScopeProvider value="atm">`
  around `AtmStandingCrew` — `?branch=` remembered, `useAtmCrewContext()`, `useAtmStandingCrew(branch)`,
  `useSaveAtmStandingCrew()`, and the body with `frozen: false`, `projected: false`, `vanless: null`,
  `noVans: null` (its table's empty words say it: every active ATM van is a row), `noRows:
  t('atm.standingCrew.noVans')` — *since the code review of §22:* `t('atm.standingCrew.noListedVans')`
  while `unidentifiedVehicles > 0` (§22.8.2) —, `branch.none: t('atm.standingCrew.branchNone')`, `workshopChip: false`,
  `head` (its `PageHeader` and rule line, §22.8.2), `savedKey: 'atm.standingCrew.saved'`, `excel: { stem:
  t('atm.standingCrew.fileStem'), day: cairoToday(), name: t('atm.standingCrew.sheet') }` (the day it
  was exported, as cash transfer's standing page names its file, `StandingCrewPage.tsx:893-898`), and
  no slot. Its `save` is `(draft) =>` the mutation of `toAtmStandingPlan(branch, data.version,
  data.filedAs, draft).body` — *since the code review of §22:* `toAtmStandingPlan(branch, data, draft)`,
  which also reads the answer's `vans` (§22.8.3) —, answering `toAtmStandingRows(answer)` and `answer.changedCount`. It reads
  no `?date=`, imports neither `isCrewRecord` nor `useCairoToday`, is never a record and has no
  midnight warning.
- `apps/web/src/modules/atm/lib/atm-standing-plan.ts` (new, pure): `toAtmStandingRows(dto) →
  AtmPlanRow[]` (each van's standing main row, then its standing evening row — with neither, a blank
  «صباحي» row, §24.1; `onRoster: true`, `isAtmVan: true`, `drivers: []`, `rowColour` the standing row's
  (`canonicalCrewRowColour`, as `toAtmRows` reads it), `pairToken: null`, `crewId` the standing row's
  id); `toAtmStandingPlan(branchId, version, filedAs, rows) → { body: SaveAtmStandingCrew; keys }`
  (`toAtmPlan`'s shape): `atmSentRows(rows)`'s rows, each without `pairToken`, and its keys. Every row
  of this page has a van (`vanless: null`); a sent row without one throws. *Since the code review of
  §22:* `toAtmStandingPlan(branchId, answered, rows)`, `answered` the page's answer (its `version`,
  `filedAs` and `vans`), and the body's `vehicleIds` and the id rule of §22.8.3. *Since its second
  code review:* `answered` gives `rowsStamp` too, sent back as it came; and the page's bin,
  `discardStandingRow(rows, listed, key)` with `asStandingBinRow(row, listed)` for its words, which
  the body runs while `vanless` is null (§22.8.3).
- `apps/web/src/modules/atm/lib/atm-crew-plan.ts`: **`onRoster` stays, and is not renamed.** It is the
  shared `PlanRow`'s field (`apps/web/src/modules/operations/lib/crew-plan.ts:116`), which shared code
  requires (`CrewSwapDialog<R extends PlanRow>`, `CrewSwapDialog.tsx:125, 163`; `crew-undo.ts:198`), so a
  rename would edit cash transfer. The standing page sets it `true` on every van: the page lists every
  van by itself, as Fleet's roster lists a roster van on the board. The ATM rules that read it then
  decide as for a roster van, with no change to them: the bin empties a van's main row (its evening
  row kept) and deletes an evening row (`isRemovableAtmRow`, `:534`; `discardAtmRow`, `:546`), a blank
  main row is not content (`isAtmContent`, `:884`), «+» ignores the workshop (`canAddEvening`,
  `:424-434`), and the card has no off-roster mark («ليست على تعيين السيارات لهذا اليوم»). Cash
  transfer's standing page sets it `false` (`apps/web/src/modules/operations/lib/standing-crew.ts:140-154`)
  because its bin takes a van off its list; the ATM page's list is Fleet's active ATM vans (SC-4), which
  no bin changes. **The save's rows, S14.4:**
  - `atmSentRows(rows) → AtmSentRows` (new; `{ rows: SaveAtmCrewRow[]; keys: string[] }`) is today's
    `toAtmPlan` row mapping moved (`:980-1012`): every row that is content, in the drawn order, a
    van-less row's pair token sent only while its pair is whole (`atmPartnerOf`).
  - `toAtmPlan(day, branchId, version, filedAs, rows)` keeps its signature and its answer
    `{ body, keys }`: `body.rows` and `keys` are `atmSentRows(rows)`'s. Every existing `toAtmPlan` case
    stays as written.
  - `atmPlanRefusal(failure, sent: AtmSentRows, people, vans)` reads `sent.rows[i]` where today it reads
    `sent.body.rows[i]` (`:1079-1100`). It words `ATM_STANDING_CREW_STALE` from S14.6 (§22.7.4).
- `apps/web/src/modules/atm/lib/atm-crew-export.ts`: `atmCrewSheet(t, rows, memberOf, typeName,
  sectorName, options?: { name?: string; trailer?: string | null })` — `name` defaults to
  `t('atm.crew.title')` (today's), `trailer` to none; a trailer is one row under the table
  (`XlsxSheet.trailer`, SC-19). The options land in S14.5; the standing page's `name` in S14.6.
- `apps/web/src/modules/atm/api/crew-api.ts`: `getAtmStandingCrew(branchId)`, `saveAtmStandingCrew(body)`.
- `apps/web/src/modules/atm/api/crew-queries.ts`: `atmCrewKeys.standing = featureKey('atm','standingCrew')`,
  `atmStandingCrewKey(branchId)`, `useAtmStandingCrew(branchId)` (enabled with a branch),
  `useSaveAtmStandingCrew()` (writes the answer into the read, re-reads on `ATM_STANDING_CREW_STALE` —
  `useSaveAtmCrewPlan`'s shape, `:72-91` — and invalidates `atmCrewKeys.board`: every unsaved day of the
  branch takes the new projection in this tab too). `useSetAtmCrewRole` also invalidates
  `atmCrewKeys.standing` (today only `atmCrewKeys.board`, `:136-143`): the standing page's pools read
  the role.

#### 22.8.2 What the page draws — the board's pieces, and what it leaves to the board

| Kept (the board's, through the body) | Not on the standing page |
|---|---|
| «الفرع» first, `?branch=` remembered (`REMEMBERED_FILTERS = ['branch']`, `AtmCrewBoardPage.tsx:261`; storage is keyed by pathname, so the two routes remember apart) | `?date=`, the day box (`DayBox`, `:2102`), the record mark and «العودة إلى اليوم» (`:1966-1990`): the board page's own slots (§22.8.1) |
| the van's card, «في الصيانة اليوم» as context (SC-20; revision 6: the wrench alone, the words in its label and tip, and in the strip's key beside a wrench); a van's main and evening rows drawn as one card (revision 5: `atmCardHalves`, `data-van-pair`, `data-van-card`) | Fleet's drivers on the card (a day's fact: `drivers: []`) |
| the pools — leaders, then «الاحتياطي · N» (RT-10), specialists — with the search only (A5) | absence fading and every away refusal (`availability: null`, SC-27) |
| drag and drop, the slot's list, «ضع هنا», «تبديل» within a shift (DA-12), «تراجع» | «إضافة صف بدون سيارة» (`:1992-2003`), the «بدون سيارة» cell and the van picker (`CrewVehiclePicker`, `:2387-2417`), a van-less pair and its token: the body's, off while `vanless` is null (SC-2) |
| the shift switch among the three (DA-7), «+» for the van's other row (DA-9, any van of the page: no workshop), the bin (a van's only row: emptied; one of its two: deleted — §24.1; *since the second code review of §22:* on a row of a van the answer no longer lists, taken off the page with its van's evening row, §22.8.3) | the workshop count chip (`:1929-1948`) and cash transfer's «محصنات» counts (none on ATM) |
| the colour picker on every row, an evening row's too (`RowColourPicker byHand`, `:1759-1774`; SC-3, ST-colour) | the standing mark (§22.9.2: never on this page) |
| «القطاع», «الاتجاه», «التوقيت», «النوع»; the type strip; the short-crew mark (DA-16) | `lostOnRecord` and the midnight warning (never a record) |
| held seats ringed (§10.10, RT-8) | — |
| Excel, sheet «الطاقم الثابت», file `atm-standing-crew` (SC-19) | — |
| «حفظ (n)» while dirty, the leave dialog with work unsaved, rebase under another desk's save, the refusal on its row and box | — |

The header, through the body's `head`: `PageHeader` title «الطاقم الثابت للصراف الآلي», no subtitle, and
under it one muted line, `atm.standingCrew.rule` (*since §26 `rule.first` and `rule.second`, the open tab's*) — «يظهر هذا الطاقم على «لوحة تشغيلة الصراف الآلي» في
كل يوم لم تُحفظ تشغيلته، ولا يغيّر يومًا محفوظًا.» The people notices are the body's, as on the board
(`atm.crew.roster.*`, `atm.crew.pools.noRoles`). A branch with no active ATM van shows the table's empty
words `atm.standingCrew.noVans` (`noRows`) and no second notice (`noVans: null`). Unidentified vans no
row holds are counted in their own notice (SC-28, §22.8.1). A caller whose reach covers no branch sees
`atm.standingCrew.branchNone`. *Since the code review of §22 (2026-12-09):* a branch whose only active
ATM vans have no code and no plate is not "a branch with no active ATM van". Its table says
`atm.standingCrew.noListedVans` («لا توجد سيارة تُعرض هنا.») under the unidentified notice, which
counts them; `noVans` is said only while `unidentifiedVehicles` is 0. The board does the same: it
counts its unidentified vans before it says `atm.crew.noVans` (`atmVanCount`).

#### 22.8.3 What «حفظ» sends

`toAtmStandingPlan`: every row that is content (`isAtmContent`, `atm-crew-plan.ts:884-893`) in the
drawn order (`atmSentRows`), each without its pair token — a van's blank «صباحي» main row is not
content (the van is listed, `onRoster: true`), an evening row is — with the page's `version` and
`filedAs` sent back. *Since the code review of §22 (2026-12-09):* also `vehicleIds`, the vans of the
answer the draft stands on, each one, a van with nothing standing too (§22.7.3 step 2); *since its
second code review (2026-12-13):* also that answer's `rowsStamp`, as it came (step 2). And a row on a
van that answer no longer lists is sent **without its saved id**. This is a row the desk changed whose
van Fleet then moved away, or made no longer an active ATM van; the rebase keeps a changed row
(`rebaseAtmDraft`). Named, its id was 409 stale on every save after the re-read, and nothing pointed at
the row. Sent as a new row, the save refuses its van in the board's words, on that row (`NOT_ACTIVE`,
`NOT_ATM`, `OTHER_BRANCH`, step 3), as the board refuses a projected row's van. The desk bins the row.
*Since the second code review of §22 (2026-12-13):* the bin takes a row on a van the answer no longer
lists off the page, with its van's evening row, as the board's bin takes an off-roster van's main row
(`discardStandingRow`, `apps/web/src/modules/atm/lib/atm-standing-plan.ts:154-162`; the body reads the
row so on a page without van-less rows, `AtmCrewPlanBody.tsx:1263-1285`, and its button and «تراجع»
say «حذف»). It emptied the row before, as a listed van's: the blank row stayed on the page and in the
sheet; when it was the only change «حفظ» stayed off, with nothing to save it away; and when Fleet
brought the van back, the re-read gave the blank row the van's saved id, so the next save, sending no
row for it, deleted the van's standing row unseen (SC-4). Now nothing of the van is left in the draft,
and when it comes back its rows arrive as saved. Unchanged: a changed row the desk does not bin keeps
the desk's version when its van comes back, with its saved id again, as any changed row keeps it under
another desk's save (`rebaseAtmDraft`, SC-16). A van whose Fleet code names nothing («0000») is refused
by its plate, as its row names it (`atmPlanRefusal`, `apps/web/src/modules/atm/lib/atm-crew-plan.ts:1183-1194`),
not by the code the server sends. The pre-save check (`atmCrewPlanIssues`) is the body's, as the board's is today
(`AtmCrewBoardPage.tsx:1371-1393`). Saved: the answer is the draft; the toast `atm.standingCrew.saved`
with `changedCount`.

### 22.9 Web — what changes on «لوحة تشغيلة الصراف الآلي»

#### 22.9.1 The draft starts from the projection

`toAtmRows(board)` (`atm-crew-plan.ts:197-240`): while `board.projection !== null`, a van's main row
takes the projected main row's content and its evening row the projected evening row's — under the same
keys (`van:<id>`, `van:<id>:evening`, DA-3), with `crewId: null`, the projected colour and `pairToken:
null` (a projected row carries none, SC-2); `rowContent` (`:160-190`) reads a projected row as it reads a
saved one, its parameter typed as the content fields both carry, `pairToken` optional. The projected
off-roster vans arrive in `board.vans` and draw like any off-roster van. So `serverRows` **is** the projection: an
untouched projected day counts no change (`atmChangeCount`, `:899-911`), rebase works unchanged, «تراجع»
starts empty.

**Removing a projected row is a change.** `atmChangeCount` counts today only the saved rows (with a
`crewId`) the draft no longer holds, so it also counts each row of `serverRows` that is content, has no
`crewId`, and whose key the draft no longer holds. On a saved day no such row exists (a row there without
a saved id is a blank listed main row, which is not content), so today's counts are unchanged. Deleting a
projected off-roster van (with its evening row, DA-8) or a projected evening row therefore shows «حفظ
(n)», asks before leaving, and can be saved — down to an emptied day. `toAtmPlan` sends every projected
row that is content without an `id` (`:980-1012`): the first save writes them as new rows (SC-14).

#### 22.9.2 The mark «الطاقم الثابت»

In the bar's actions — the board page's `marks` slot (§22.8.1; today's acts, `AtmCrewBoardPage.tsx:1958-2073`) — while `board.data.projection !== null`: a chip
`data-standing-mark="true"` — the pin glyph (`PLAN_ICON.pin`,
`apps/web/src/modules/operations/components/crew-plan-icons.tsx:76`), «الطاقم الثابت» and, when
`leftOff` is not empty, «· لم يُنقل N» — focusable, `aria-describedby` an `sr-only` description and the
same text in `title` (the workshop chip's pattern, `:1929-1948`):

- today or later: `atm.crew.standing.markHint` — «لم تُحفظ تشغيلة هذا اليوم بعد: المعروض هو الطاقم
  الثابت كما يسمح به هذا اليوم. يُحفظ هذا اليوم وحده عند «حفظ»، ويبقى الطاقم الثابت كما هو.»
- a past day — the page's record test, `isRecord` (`isCrewRecord`: the server's `past`, or midnight
  passing on the screen, SC-10): `atm.crew.standing.markHintPast` — «لم تُحفظ تشغيلة لهذا اليوم: المعروض
  هو الطاقم الثابت كما هو الآن، وليس سجلًّا لما جرى فيه.» On such a day the chip stands where the record
  mark stands on a saved past day, with «للعرض فقط» (`ViewOnlyMark`) beside it and «العودة إلى اليوم»
  kept, all three drawn by the `marks` slot: the record mark is drawn only while `isRecord && projection === null`, since its words («سجل ·
  للعرض فقط», "as they were saved for that day") are true only there (SC-10). Work left unsaved at
  midnight is said by the toast, as today.
- then, when anything was left off: `atm.crew.standing.leftOffTitle` and one line per entry
  (`atm.crew.standing.leftOffLine`, «{{van}} ({{shift}}) — {{why}}», `{{shift}}` the entry's `shift`
  in `atm.crew.shift.*`'s words), worded by the pure
  `standingLeftOffLines(leftOff, nameOf, vanName, t)` (`apps/web/src/modules/atm/lib/atm-standing-words.ts`,
  new): a row's `IN_WORKSHOP` → `atm.crew.refusal.vehicle.IN_WORKSHOP`; a seat's `IN_WORKSHOP` →
  `atm.crew.standing.why.workshopSeat`; a seat's other codes → `atm.crew.refusal.person.<code>`; `TAKEN`
  → `atm.crew.error.ATM_CREW_VEHICLE_TAKEN` / `ATM_CREW_PERSON_TAKEN`; the direction's `TOO_SMALL` /
  `TOO_BIG` → `atm.crew.refusal.plan.TOO_SMALL` / `TOO_BIG`; the guard's codes →
  `atm.crew.refusal.plan.<code>`; a sector's or a type's `NOT_ACTIVE` → `atm.crew.standing.why.sector` /
  `why.type`. Three of these keys are new (§22.11).

#### 22.9.3 «حفظ»

The rule: «حفظ» is live while the draft differs from the server's rows (dirty, labelled «حفظ (n)»), and
on an untouched projection while the draft holds a row that is content (the body's `projected` prop; labelled
«حفظ», `title` `atm.crew.standing.keepHint`, SC-15); an untouched saved day stays disabled. The leave
guard asks only while dirty. The toast counts `changedCount`. In code, in the body (where S14.4 moves
these lines): `canSave = canPlan && (dirty || (projected && rows.some((row) => isAtmContent(rows,
row))))` replaces `!dirty` in the button (`:2054` today) and in `save()`'s guard (`:1372`), and the toast
reads the answer's `changedCount` (`:1398`, today `pending`).

#### 22.9.4 Realtime and the settings cards

`invalidation-registry.ts` (§22.10.4). The two `/atm/settings` cards that move the crew
(`useSaveAtmLeaderDepartments` and the titles card's save, `apps/web/src/modules/atm/api/settings-queries.ts:197-199, 215-216`)
also invalidate `atmCrewKeys.standing` in their own tab (G-34 unchanged for other desks), and so does
the role press (`useSetAtmCrewRole`, §22.8.1); the standing save invalidates `atmCrewKeys.board`. Three
specs pin those lists with `toEqual` and gain the key: `apps/web/src/modules/atm/settings-leaders.spec.tsx:209-223`,
`apps/web/src/modules/atm/settings-crew-titles.spec.tsx:233-241` and
`apps/web/src/modules/atm/atm-crew-roles-page.spec.tsx:521-523`.

### 22.10 Permissions, navigation, page registry, realtime, audit, indexes, workforce reset, branch move

#### 22.10.1 Manifest — `apps/api/src/modules/atm/atm.module.ts`

- `routes` + `{ prefix: '/atm/standing-crew', router: buildAtmStandingCrewRouter() }` after
  `/atm/crew-roles` (`:529-531`).
- `collections` + `'atm_standing_crews'`, `'atm_standing_crew_heads'` after `'atm_crew_roles'`
  (`:562-566`), with one comment line naming this design.
- No permission (`crewPermissions`, `:349-364`, unchanged), no page (`atmPages`, `:476-481` unchanged).
- Pins (`apps/api/src/modules/atm/atm.module.spec.ts`): the route list gains `'/atm/standing-crew'` (21 →
  22 prefixes, `:95-117`), the collection list the two (27 → 29, `:118-146`); the header's "20 routes" —
  one behind since `/atm/crew-job-titles` (§21) — is written as the lists say (22 routes, 29
  collections).

#### 22.10.2 Navigation — `apps/api/src/seed-navigation.ts`, after the board's row (`:1362-1368`)

```ts
{ en: 'ATM Standing Crew', ar: 'الطاقم الثابت للصراف الآلي', route: '/atm/standing-crew', icon: 'link', permission: 'atmCrew.view' },
```

`apps/api/src/seed-navigation.spec.ts`: rows 166 → 167 (`:104`; main's «إضافي السائقين» made it 166),
with its history comment line «166 → 167: «الطاقم الثابت للصراف الآلي», right after ATM's crew board»
after `:102`. Web:
`apps/web/src/modules/atm/routes.tsx` — the header line `//   /atm/standing-crew          atmCrew.view
(each van's usual crew — edits need atmCrew.plan)` beside `:41-43`, and a `<Route path="standing-crew">`
behind `<RequirePermission permission="atmCrew.view">` after `crew-board` (`:249-256`);
`ATM_SHORTCUTS` (`apps/web/src/modules/atm/pages/AtmOverviewPage.tsx:175-190`) gains, after the board's
card, `{ to: '/atm/standing-crew', titleKey: 'atm.nav.standingCrew', descKey: 'atm.cards.standingCrew',
icon: LinkIcon, permission: 'atmCrew.view' }` (`LinkIcon`, `apps/web/src/shared/ui/icons.tsx:327`).
Census (`apps/web/src/shared/lib/remembered-filters-coverage.spec.ts:103-106`):
`['modules/atm/pages/AtmStandingCrewPage.tsx', []]` in COVERED (it remembers «الفرع» and reads no other
parameter); the body reads none. `apps/web/src/modules/atm/atm-crew-navigation.spec.ts` changes in two
places: its `SCREENS` table (`:38-41`) gains `['standing-crew', 'AtmStandingCrewPage', 'standingCrew',
LinkIcon]`, and its case "the two cards come right after Control's, the board first" (`:84-88`) becomes
three cards — board, standing crew, roles.

#### 22.10.3 Page registry and the matrix

`/atm/standing-crew` is a route of `atm.crew-board` (SC-25): `scripts/check-page-registry.mjs` reads
pages and permissions only and is unchanged; `scripts/gen-permission-matrix.mjs --check` finds no diff;
`seedAtm` grants nothing new (`apps/api/src/modules/atm/atm.seed.ts:33-34`).

#### 22.10.4 Realtime and audit

| Topic | Written by | API registry (`apps/api/src/platform/realtime/realtime-registry.ts:53-57`) | Web (`apps/web/src/platform/realtime/invalidation-registry.ts:222-233`) |
|---|---|---|---|
| `atm.standingCrew` (new; audit create / update / delete per row) | the standing save | `{ permission: 'atmCrew.view' }` | `[['atm','standingCrew'], ['atm','crewBoard']]` |
| `atm.crewBoard` (signal; unchanged on the API) | every day save, role save and **standing save** (`signalCrewBoard`) | unchanged | + `['atm','standingCrew']` |
| `atm.crewRole` | the role PUT | unchanged | + `['atm','standingCrew']` |
| `operations.sector`, `operations.shiftType`, `operations.area` | the catalogs | unchanged | + `['atm','standingCrew']` (`:305-333`) |

The web registry changes **in the same slice** as the API topic (`apps/web/src/platform/realtime/realtime.spec.ts`
reads the API registry and fails on a server topic the web does not map — §11.3's rule): the
`atm.standingCrew` row lands in both registries in S14.2. The other four web rows — `atm.crewBoard`,
`atm.crewRole` and the three catalogs' topics gaining `['atm','standingCrew']` — land in S14.6, with the
key's first reader (`useAtmStandingCrew`); no API topic changes with them.

#### 22.10.5 Indexes, workforce reset, branch move

| Collection | Index | Built by | Reset | Branch move |
|---|---|---|---|---|
| `atm_standing_crews` | `ux_vehicle_slot` (*since §26 `ux_vehicle_ordinal_slot`*) | `atmIndexedModels()` first group at boot + `db:sync-indexes` | `purge` (`targets.ts`, beside `:194`) | nothing to move: no branch (SC-23) |
| `atm_standing_crew_heads` | `ux_branch` (*since §26 `ux_branch_ordinal`*) | same | not found (names nobody) | not moved (a source's head is never read after its link) |

`apps/api/src/modules/atm/atm-indexes.spec.ts:97-102`'s case lists both with `rowsInLog: true`;
`apps/api/src/workforce-reset/targets.spec.ts:95-117` adds `'atm_standing_crews'` to the purge list.

### 22.11 i18n keys (`apps/web/src/platform/localization/i18n.ts`, ar + en)

All pass `scripts/check-formal-arabic.mjs`; each is listed in `apps/web/src/modules/atm/atm-i18n.spec.ts`.
The board's keys (`atm.crew.standing.*`) land in S14.5; the standing page's (`atm.nav.standingCrew`,
`atm.cards.standingCrew`, `atm.standingCrew.*`) and `atm.crew.error.ATM_STANDING_CREW_STALE` in S14.6,
with the code that reads them.

| Key | ar | en |
|---|---|---|
| `atm.nav.standingCrew` | الطاقم الثابت للصراف الآلي | ATM standing crew |
| `atm.cards.standingCrew` | طاقم كل سيارة صراف آلي المعتاد صباحًا ومساءً؛ تبدأ منه لوحة التشغيلة كل يوم لم تُحفظ تشغيلته. | Each ATM vehicle's usual morning and evening crew; the crew board starts every day not yet saved from it. |
| `atm.standingCrew.title` | الطاقم الثابت للصراف الآلي | ATM standing crew |
| `atm.standingCrew.rule` (*since §26 `.rule.first`; `.rule.second` is the second crew's, and the mark, the load's words and the sheet's name take `{{which}}`*) | يظهر هذا الطاقم على «لوحة تشغيلة الصراف الآلي» في كل يوم لم تُحفظ تشغيلته، ولا يغيّر يومًا محفوظًا. | This crew shows on the ATM crew board on every day not yet saved, and changes no saved day. |
| `atm.standingCrew.saved` | تم حفظ الطاقم الثابت ({{count}}) | Standing crew saved ({{count}}) |
| `atm.standingCrew.noVans` | لا توجد في هذا الفرع سيارات صراف آلي نشطة في «الحركة». | This branch has no active ATM vehicles in Fleet. |
| `atm.standingCrew.noListedVans` (*since the code review of §22*) | لا توجد سيارة تُعرض هنا. | No vehicle to show here. |
| `atm.standingCrew.branchNone` | لا يصل حسابك إلى أي فرع في الطاقم الثابت للصراف الآلي. | Your account reaches no branch on the ATM standing crew. |
| `atm.standingCrew.workshopToday` | في الصيانة اليوم | In the workshop today |
| `atm.standingCrew.sheet` | الطاقم الثابت | Standing crew |
| `atm.standingCrew.fileStem` | atm-standing-crew | atm-standing-crew |
| `atm.crew.standing.mark` | الطاقم الثابت | Standing crew |
| `atm.crew.standing.markHint` | لم تُحفظ تشغيلة هذا اليوم بعد: المعروض هو الطاقم الثابت كما يسمح به هذا اليوم. يُحفظ هذا اليوم وحده عند «حفظ»، ويبقى الطاقم الثابت كما هو. | This day's crews are not saved yet: what you see is the standing crew as this day allows it. «Save» saves this day only; the standing crew stays as it is. |
| `atm.crew.standing.markHintPast` | لم تُحفظ تشغيلة لهذا اليوم: المعروض هو الطاقم الثابت كما هو الآن، وليس سجلًّا لما جرى فيه. | No crews were saved for this day: what you see is the standing crew as it is now, not a record of the day. |
| `atm.crew.standing.leftOff` | لم يُنقل {{count}} | {{count}} not carried |
| `atm.crew.standing.leftOffTitle` | لم يُنقل من الطاقم الثابت إلى هذا اليوم: | Not carried from the standing crew to this day: |
| `atm.crew.standing.leftOffLine` | {{van}} ({{shift}}) — {{why}} | {{van}} ({{shift}}) — {{why}} |
| `atm.crew.standing.why.sector` | القطاع موقوف أو محذوف | the sector is archived or deleted |
| `atm.crew.standing.why.type` | النوع موقوف أو محذوف | the type is archived or deleted |
| `atm.crew.standing.why.workshopSeat` | {{name}}: السيارة في الصيانة في هذا اليوم | {{name}}: the vehicle is in the workshop on this day |
| `atm.crew.standing.keepHint` | حفظ هذا اليوم كما يظهر، فلا يتغيّر إن تغيّر الطاقم الثابت | Save this day as shown, so it no longer follows the standing crew |
| `atm.crew.error.ATM_STANDING_CREW_STALE` | §22.7.4 | §22.7.4 |

Reused, not new: `atm.crew.refusal.vehicle.*`, `atm.crew.refusal.person.*`, `atm.crew.refusal.plan.*`
(`TOO_SMALL` and `TOO_BIG` for a direction included), `atm.crew.error.ATM_CREW_VEHICLE_TAKEN` /
`ATM_CREW_PERSON_TAKEN`, `atm.crew.shift.*`, `atm.crew.columns.*`, `operations.crewPlan.viewOnlyMark`,
`operations.crewPlan.vehicles.unidentified`.

### 22.12 Implementation slices (S14.1–S14.7)

One slice a commit, in order. Each builds and passes on its own commit what §21.13 ran after each
of §21's commits: the formal-Arabic guard (`node scripts/check-formal-arabic.mjs`), lint over the
changed files, the three typechecks (`npm run typecheck`), the contracts' build and tests, the API's
unit suite, the integration specs the commit touches, and the web specs of the modules it touches.
The whole of §12.9's gates runs once, before S14.7's commit: CI runs the API integration suite in
four shards (`.github/workflows/ci.yml:182, 209`); locally it runs as §21.9 does, in ten
(`cd apps/api && npx vitest run tests --shard=N/10`, N = 1…10), and the web suite in three
(`cd apps/web && npx vitest run --shard=N/3`). **Test-first:** each new or edited spec given a "fails
first" reason below is written first and seen failing for that reason, then the code; a spec said to
stay green is run, not edited. In the file lists, "(new)" marks a new file; every other file exists
and is edited. Depends on: §21's code commits (`5a439414`, `ad3ff92e`) and its review's revert
(`eb3a928f`), and main's ATM board revisions 4 and 5 (merged into the branch at `b8a4d3af`), all on the
branch at `9cf720bb`.

#### S14.1 — Contracts: the standing wire, the projection's types, one code

- **Does:** §22.7.2 and §22.7.4 — the standing schemas and DTOs, derived from the board's, in a new file; the
  projection's types and `ATM_STANDING_LEFT_OFF_WHAT` in `atm-crew.ts` (not yet the board's `projection`
  field, which lands with its read in S14.3); one error code; the export.
- **Files:**
  - `packages/contracts/src/modules/atm-standing-crew.ts` (new)
  - `packages/contracts/src/modules/atm-standing-crew.spec.ts` (new)
  - `packages/contracts/src/modules/atm-crew.ts`
  - `packages/contracts/src/errors/index.ts`
  - `packages/contracts/src/index.ts`
- **Depends on:** nothing new.
- **Tested by** `packages/contracts/src/modules/atm-standing-crew.spec.ts` (fails first: the module does
  not exist): (1) a row without `vehicleId`, or with `pairToken` (even null), `notes` or `date`, is
  refused (strict); every other field of `SaveAtmCrewRowSchema` is taken as the board's row takes it —
  `rowColour` included: a palette name, `'none'`, a Round-20 name mapped, null; (2) two main rows of
  one van, and «صباحي ومسائي» with an evening row → `VAN_SHIFT_TAKEN` on the later row's `shift`; (3) one
  person on two morning rows → `PERSON_SHIFT_TAKEN`; on a morning and an evening row → no issue; (4) one
  id written in upper case and in lower case is one person (the lowercase compare); one saved id on
  two rows → `DUPLICATE_ROW_ID`; (5) `ATM_STANDING_LEFT_OFF_WHAT` is `['row', …the three slot fields,
  'sectorId', 'shiftTypeId', 'direction']`.
- **As built (2026-12-09; recorded 2026-12-13).** Built as §22.7.2 and §22.7.4 say
  (`packages/contracts/src/modules/atm-standing-crew.ts`; `atm-crew.ts:405-472`; `errors/index.ts:639-645`;
  the export, `index.ts:90`). The spec failed first on the missing module. Settled in the build:
  - **The inferred types are exported too:** `AtmStandingCrewQuery`, `SaveAtmStandingRow`,
    `SaveAtmStandingCrew`, and `AtmStandingLeftOffWhat` (`atm-crew.ts:432`), the type of a left-off
    entry's `what`.
  - **The spec also pins the page's read**, a case the list above does not name: one branch, required.
  - **The code's words are the web's** (`atm.crew.error.ATM_STANDING_CREW_STALE`, S14.6); the
    contracts carry the code and its comment only.

#### S14.2 — API: the standing crew (collections, page, save, routes, manifest, indexes, reset, realtime)

- **Does:** §22.5, §22.7.1, §22.7.3, §22.7.5, §22.10.1, §22.10.4's `atm.standingCrew` row in both registries (the API's
  and the web's, one slice), §22.10.5.
- **Files:**
  - `apps/api/src/modules/atm/standing-crew/standing-crew.model.ts` (new)
  - `apps/api/src/modules/atm/standing-crew/standing-crew-head.model.ts` (new)
  - `apps/api/src/modules/atm/standing-crew/standing-crew.model.spec.ts` (new)
  - `apps/api/src/modules/atm/standing-crew/standing-crew.repository.ts` (new)
  - `apps/api/src/modules/atm/standing-crew/standing-crew-snapshot.ts` (new)
  - `apps/api/src/modules/atm/standing-crew/standing-crew.service.ts` (new)
  - `apps/api/src/modules/atm/standing-crew/standing-crew.controller.ts` (new)
  - `apps/api/src/modules/atm/standing-crew/standing-crew.routes.ts` (new)
  - `apps/api/src/modules/atm/atm.module.ts`
  - `apps/api/src/modules/atm/atm-indexes.ts`
  - `apps/api/src/workforce-reset/targets.ts`
  - `apps/api/src/platform/realtime/realtime-registry.ts`
  - `apps/web/src/platform/realtime/invalidation-registry.ts`
  - `apps/api/tests/integration/atm-standing-crew.spec.ts` (new)
  - `apps/api/src/modules/atm/atm.module.spec.ts`
  - `apps/api/src/modules/atm/atm-indexes.spec.ts`
  - `apps/api/src/workforce-reset/targets.spec.ts`
- **Depends on:** S14.1.
- **Tested by** `apps/api/tests/integration/atm-standing-crew.spec.ts` (fails first: the route is not
  mounted — 404 on every case): (1) 401 without a session, 403 without `atmCrew.view`; a
  branch-scoped reader reads his branch, another branch is 400 `OUT_OF_REACH`; an `own` reader is 400
  `OUT_OF_REACH` on every branch (his reach covers none, `crew-branch.ts:63-81`); (2) a viewer at
  organization who plans B only: the GET answers `canPlan: false` on A and `true` on B, and
  `POST /atm/standing-crew` on A is 403; (3) the page lists every active ATM van of the branch in
  Fleet's vehicle-code order and no cash van; a van with no code and no plate is counted, not listed,
  unless a standing row holds it; a linked source's vans and their rows are the target's; (4) people:
  the branch's ATM crew with `availability: null`, roles as recorded, reserves included; (5) the whole
  page: a live row of the page's vans the body does not name is soft-deleted; a new row sent with a van,
  `shift: 'morning'` and nothing else is not created, and a saved row sent so is deleted (§22.7.3); a
  blank evening row is created; a row's colour is stored and answered as sent; every write audited
  `atm.standingCrew` with the snapshot, the branch signalled; an unchanged row writes nothing; a van slot's row deleted and another created for the same
  van slot in one save → 200 (the delete runs first, and `ux_vehicle_slot` is partial on
  `isDeleted: false`); (6) two saves from one version: the second is 409 `ATM_STANDING_CREW_STALE` and
  writes nothing; a changed link → 409 stale; an id whose row's van Fleet moved since the read → 409
  stale; an id naming no live standing row → 400 `UNKNOWN_ROW` on `body.rows.<i>.id`; an E11000 on
  `ux_vehicle_slot` at the write (`vi.spyOn(atmStandingCrewRepository, 'insertRow')` rejecting with
  `{ code: 11000 }`; `apps/api/tests/integration/atm-crew-board.spec.ts:1226-1227` spies the day
  repository's `dayVersion` the same way) → 409 stale, nothing written; (7) a van rule and a person rule breach → 400 `CUSTOM` with the plan code; a row sending
  `pairToken` → 400 `VALIDATION_FAILED`; morning + evening of one person saved; (8) a cash van, an inactive van, another branch's van newly placed → 422
  `ATM_CREW_VEHICLE_REFUSED` with the code; **a van in the workshop today is saved**; (9) a person not
  of the crew, exited, unrecorded, a leader in «أخصائي 1», a reserve in «أخصائي 2» → 422
  `ATM_CREW_PERSON_REFUSED` `NOT_CREW` / `EXITED` / `NO_ROLE` / `WRONG_SLOT` / `RESERVE_SLOT`; **a
  person absent today is saved**; a leader saved in «أخصائي 1» while he was a specialist, his role then
  set to leader, stays there on the next save (a held seat); (10) an archived sector or type newly
  chosen → 422; a kept one stays; «الاتجاه» by the day rows' rule (`TOO_BIG` for 81 typed characters);
  (11) a van Fleet moved to another branch is listed on the new branch's page with its rows and gone
  from the old one's; a person of the old branch's crew on it is named `inCrew: false`; (12) a van no
  longer an ATM van: its rows are not listed, not deleted by a save, and listed again when it is an ATM
  van again; (13) ids written in upper case are one id; (14) a role PUT sends the `atm.crewBoard`
  signal, and the next `GET /atm/standing-crew` answers the new role; (15) the 31st save in a minute
  from one user → 429 (`atm-standing-crew-save`).
  `standing-crew.model.spec.ts` (unit; fails first: no models): `ux_vehicle_slot` is
  `{ vehicleId: 1, vanSlot: 1 }`, unique, partial on `{ isDeleted: false }`; `ux_branch` is
  `{ branchId: 1 }`, unique; each model declares only its own index (Fleet's
  `fixed-crew-index.spec.ts:30-52` pattern). `atm.module.spec.ts` (fails first: the lists lack the
  route and the two collections); `atm-indexes.spec.ts` (fails first: the collections are not listed);
  `targets.spec.ts` (fails first: its purge case finds no target `atm_standing_crews`; once the model
  exists, the existing case "is satisfied by the repository as it stands" (`:50-52`) fails until
  `targets.ts` classifies it); `apps/web/src/platform/realtime/realtime.spec.ts` and
  `apps/api/src/platform/realtime/realtime-registry.spec.ts` are not edited and fail until both
  registries name `atm.standingCrew`.
- **As built (2026-12-09; recorded 2026-12-13).** Built as §22.5, §22.7 and §22.10 say. The tests
  failed first for the reasons given (404 on every integration case; no models; the lists, the
  collections and the purge target missing; the unmapped topic). Settled in the build, besides the
  colour of §22.7.3's own note:
  - **The service is `atmStandingCrewService`**
    (`apps/api/src/modules/atm/standing-crew/standing-crew.service.ts:528`, the class
    `AtmStandingCrewService`), as the board's is `atmCrewService`; §22.7.3 and §22.7.5 name it so.
    `page(query, ctx, now)` checks the branch (`:192`) and a private `read(branch, ctx, now)` answers
    it (`:202`); `save(input, ctx, now)` (`:284`) answers that same read. `now` is the day whose
    workshop the page shows.
  - **Standing step 2's order:** an id naming no live standing row is refused first, 400
    `UNKNOWN_ROW`, by the board's own `unknownRowDetails` over the rows the ids name whatever their van
    (`:306-311`); then an id whose row's van is no longer the page's is 409 stale (`:312`); then
    (*since the code review of §22*) a page van holding a live row the page did not draw (`:313-318`);
    then (*since its second code review*) rows of the page's vans that are not the ones the page drew,
    by their stamp (`:319-325`).
  - **Every accepted save moves the head and signals the branch**, one that writes no row too
    (`changedCount: 0`), as the board's save does; the audit is recorded only when a row was written
    (`:514-523`).
  - **A second first save** meets `ux_branch` inside `moveHead`, which answers null for the duplicate
    key, so it is 409 stale like a moved version (`standing-crew.repository.ts:87-97`); a duplicate
    key at a row's write is stale too (`isDuplicateKeyError`, `standing-crew.service.ts:462-469`).
  - **A row's facts are compared as JSON in one key order** (`atmStandingRowFacts`,
    `standing-crew-snapshot.ts:35-47`), so an unchanged row is neither written nor audited; the
    snapshot is those facts (SC-18).

#### S14.3 — API: the board's projection, and `projection` on the board's answer

- **Does:** §22.6 — the checks' structured cores, `projectStandingCrew` (pure), the directions through
  `directionResolver`, the board read's unsaved-day branch with its reads in §22.6.3's order
  (`anyDayHead` new in the day repository); the required `projection` field on `AtmCrewBoardDto`, set on
  every board answer, the save's answer included (`plan()` answers `read()`), and `projection: null` in
  the two web fixtures that build a whole board answer.
- **Files:**
  - `packages/contracts/src/modules/atm-crew.ts`
  - `apps/api/src/modules/atm/crew/crew-plan-checks.ts`
  - `apps/api/src/modules/atm/standing-crew/standing-projection.ts` (new)
  - `apps/api/src/modules/atm/standing-crew/standing-projection.spec.ts` (new)
  - `apps/api/src/modules/atm/crew/crew.service.ts`
  - `apps/api/src/modules/atm/crew/crew-assignment.repository.ts`
  - `apps/api/src/modules/atm/crew/crew-board.spec.ts`
  - `apps/api/tests/integration/atm-crew-board-standing.spec.ts` (new)
  - `apps/web/src/modules/atm/lib/atm-crew-plan.spec.ts` (its `board()` fixture, `:117`, gains `projection: null`)
  - `apps/web/src/modules/atm/atm-crew-board-page.spec.tsx` (its `boardOf()` fixture, `:102`, gains `projection: null`)
- **Depends on:** S14.2.
- **Tested by** `standing-projection.spec.ts` (unit; fails first: the module does not exist), one case
  per row of §22.6.2: (1) off-roster in the workshop → row left off `IN_WORKSHOP`; off-roster not in the
  workshop → projected; (2) another branch's saved row holding the van slot → row left off `TAKEN`;
  (3) on-roster in the workshop → row kept with its fields, seats withdrawn `IN_WORKSHOP` each; (4) each
  person code of row 4, in the save's order (a person both exited and absent is `EXITED`); (5) another
  branch's saved row seating the person in a clashing shift → seat left off `TAKEN`; in the other shift
  → kept; (6) an archived sector, a deleted type → field empty; (7) a row with `directionRefused` →
  field left off with its code; (8) the guard: one person on a morning row of a target's van and of a
  linked source's → the later seat left off `PERSON_SHIFT_TAKEN`; a row left off by row 1 removes the
  issue it would have caused; each left-off entry carries its row's `shift`; no projected row carries
  an `id` or a `pairToken`, so no entry has `DUPLICATE_ROW_ID` or `PAIR_TAKEN`; (9) **the property:** for
  a table of inputs, the projected rows passed to the save's checks (`newlyPlacedVans` /
  `vanRefusalDetails` / `personRefusalDetails` / `catalogRefusalDetails` / `takenElsewhereDetails` /
  `atmCrewPlanIssues`, empty `saved` map) yield no detail; (10) the module imports no repository and no
  model (a source read: the projection is computed, never written, SC-9). `crew-plan-checks.spec.ts`
  stays green unchanged (the `…Details` answers are the same). `crew-board.spec.ts` (unit; fails first:
  no `projection` on the answer). Its mocks gain what the new branch reads: `anyDayHead` and
  `liveForDate` on the day repository's mock (`:98-103`); a mock of
  `../standing-crew/standing-crew.repository` exposing `liveForVehicles` alone (default `[]`), so any
  other call — a write included — fails the case; `directionResolver` answering a resolver that keeps
  the text. With those defaults every existing case (version 0, no rows) reads `anyDayHead` → false and
  no standing row → `projection: null`, and `dayVersion` stays called once. New cases: a day with a
  head → `projection: null` and no standing read; no head and no row, with standing rows → a
  projection; a head saved empty under a linked source before its link → `projection: null`; rows filed
  under a source → `projection: null`. `atm-crew-board-standing.spec.ts` (integration; fails first:
  the answer has no projection): (P1) a branch with standing rows, tomorrow unsaved → `projection.rows`
  equal the standing rows, their colour included and no `pairToken`, `version: 0`; (P2) Fleet has not rostered tomorrow → the
  standing vans arrive as off-roster vans and are no longer in `freeVans`; (P3) **the first save of the projection
  as the web sends it (no ids) is 200** and writes every row, `changedCount` = rows written; the next
  read is `projection: null`; (P4) a save that empties the day → `projection: null`, the board stays
  empty though the standing crew is unchanged; (P5) a standing save after that leaves the saved day as
  stored and changes another unsaved day's projection; (P6) two first saves from version 0 → the second
  409 `ATM_CREW_PLAN_STALE`; (P7) a person absent that day, a reserve whose standing seat is «أخصائي 1»
  (stored there while he was a specialist), a person who left the branch → left off with their codes,
  and P3's save still 200; (P8) another branch's saved row on the van slot → left off `TAKEN`, and the
  save 200; (P9) a past unsaved day → a projection with `past: true`, `canPlan: false`; (P10) a linked
  source's standing rows project onto the target's board; (P11) a branch with no standing row →
  `projection: null` and the rows as before this design (`apps/api/tests/integration/atm-crew-board.spec.ts`
  stays green); (P12) directions: an area direction is projected respelled, a hand-typed one as stored,
  one the save refuses is left off — and P3's save of each still 200.
- **As built (2026-12-13; recorded in S14.7).** Built as §22.6 says, with the board read's order of
  §22.6.3 (`crew.service.ts:394-436`). The tests failed first for the reasons given (no module; no
  `projection` on the answer; the two web fixtures on the typecheck); `crew-board.spec.ts` gained five
  cases, one more than the list above: a day nobody planned with nothing standing answers
  `projection: null` after `anyDayHead` and the standing rows, with `dayVersion` read once and
  `liveForDate` never (`crew-board.spec.ts:331-338`). Settled in the build:
  - **The vans' facts are the read's own `atmVans` answer** (code, active, operation, branch), not a
    `vanFacts` read: every standing row's van is one of those vans (§22.6.2), so §22.6.1's input
    comment now says so.
  - **The people are §8.6 step 8's one read**, moved before the projection and made over the rows'
    seats and the standing seats together, with the day's availability (`:405-413`); the projection's
    own reads are the other branches' rows of the date and the standing vans' workshop, together, then
    each direction through one resolver (`judgeDirection`, `:227-253`; `projectionOf`, `:273-322`).
  - **A code outside `AtmStandingLeftOffCode`** — save step 4's `NOT_ATM` / `OTHER_BRANCH`, which
    cannot arise (§22.6.2) — would still leave the row off, as `NOT_ACTIVE`
    (`standing-projection.ts:139-142`): never shown for the save to refuse.
  - **Row 8 settles the earliest row with an issue each round** (`:268-291`): a clash names the later
    row or seat, and what that row loses can clear the issues of the rows after it.
  - **`leftOff`'s order:** by standing row (Fleet's code order, main before evening), then by
    `ATM_STANDING_LEFT_OFF_WHAT`'s order (`:169`, `:295-296`); an entry's `vehicleCode` is the van's
    Fleet code, else its id (`crew.service.ts:320`).
  - **A projection that leaves off every row** is answered as `{ rows: [], leftOff: […] }`, not null:
    null means a saved day, or no standing row on the branch's vans. The web draws the mark with «· لم
    يُنقل N» and keeps «حفظ» off (no row is content).
  - **A standing van whose every row is left off is not held by the day**, so it stays among
    `freeVans`, with `inWorkshop` when that is why (`:483`).
  - **The cost of an unsaved day with no standing row** is two indexed reads more than before S14 —
    `anyDayHead`, then the standing rows — not one; §22.13's line and K-13 now say two.

#### S14.4 — Web: the board's body moved out, no change of behaviour

- **Does:** SC-26's move. `AtmCrewPlanBody` takes §22.8.1's props, with what the body holds there: the
  colour picker, the van's card, the "no branch" prompt and the notices, and the van-less rows behind
  `vanless`. The board page renders it with its two slots (`bar`: the day box; `marks`: the record mark
  and «العودة إلى اليوم»). `atmSentRows` is new, `toAtmPlan` is built over it with its signature
  unchanged, and `atmPlanRefusal`'s `sent` is typed `AtmSentRows`. Nothing a desk sees or does changes:
  there is no `projected` prop yet, the toast still counts `pending`, and the board passes `vanless`,
  `noVans`, `noRows` and `branch.none` with today's values (§22.8.1).
- **Files:**
  - `apps/web/src/modules/atm/components/crew/AtmCrewPlanBody.tsx` (new)
  - `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx`
  - `apps/web/src/modules/atm/lib/atm-crew-plan.ts`
  - `apps/web/src/modules/atm/lib/atm-crew-plan.spec.ts`
  - `apps/web/src/modules/atm/atm-crew-board-page.spec.tsx`
- **Depends on:** nothing new (it moves shipped code); after S14.3 in order.
- **Tested by** `atm-crew-plan.spec.ts` (fails first: no `atmSentRows` export).
  - `atmSentRows(rows)` answers exactly `toAtmPlan(…, rows).body.rows` and `.keys` for a saved day, a
    day with van-less rows, a day with an evening row, and a day with a van-less pair. The pair's token
    is sent while the pair is whole, and a row whose token no other row answers is sent with
    `pairToken: null` (the `lone` draft of the existing pair case, `atm-crew-plan.spec.ts:650-652`).
  - The `toAtmPlan` describe block (`:819`) and every other `toAtmPlan` case stay as written: its
    signature and answer are unchanged.
  - In the `atmPlanRefusal` describe block (`:970`), its one shared `const sent = toAtmPlan(…)` (`:972`)
    becomes `const sent = atmSentRows(rows)`. Its 15 cases are otherwise unchanged and name the same
    row and box.
- **Tested by** `atm-crew-board-page.spec.tsx` (fails first: `BODY =
  read('./components/crew/AtmCrewPlanBody.tsx')` beside `PAGE` (`:33`) reads a file that does not
  exist).
  - Each source assertion reads the file that holds its text after the move: `BODY` for moved code,
    `PAGE` for the day's. A negative assertion (`not.toContain`, `not.toMatch`) reads both.
  - Its server-rendered cases are unchanged and green: they render `AtmCrewBoardPage`, the body inside.
  - Two cases change in more than their file:
    - "imports the shared pieces and defines none of them" (`:206-237`) splits. `BODY` imports
      `CrewPlanPool`, `CrewPlanSlot`, `CrewSlotPicker`, `CrewVehiclePicker`, `CrewSwapDialog`,
      `CrewVehicleHoverCode`, `DirectionPicker`, `TimePicker`, `ShiftTypePicker`, `RowColourPicker`,
      `VanPicker`, `CrewPlanHand`, `ViewOnlyMark` and the libraries `crew-drag`, `crew-undo` and
      `crew-plan-filter`, from `'../../../operations/'` (the body sits one folder deeper). `PAGE` imports
      `RecordMark` and the libraries `crew-record` and `crew-branch` from `'../../operations/'`. Neither
      file defines any of them.
    - "sends the branch with every read and the save" (`:260-267`). `PAGE` contains
      `useAtmCrewBoard(date, branch)` and `toAtmPlan(day, branch, board.data.version, board.data.filedAs,
      draft)`. `BODY` contains `const sent = atmSentRows(rows)` and `atmCrewPlanIssues(sent.rows)`. These
      replace `:264`'s `…, rows)` and `:266`'s `sent.body.rows`.
  - "passes the opt-in props" (`:239-254`) keeps `<CrewPlanScopeProvider value="atm">` on `PAGE`; its
    other lines read `BODY`.
  - One new source case. The page passes `frozen={isRecord}` and `vanless={{ freeVans:` and holds no
    `useUnsavedGuard`, `applyRows` or `giveVan`. `BODY` holds all three.
- **As built (2026-12-13).** The body is built as §22.8.1 sketches it, with today's code moved. The
  page passes every prop with today's values. (Line anchors in these notes are to the code now on the
  branch, after S14.5 and S14.6 added to both files.) A few points the sketch left open are settled
  below.
  None of them changes what a desk sees or does:
  - **`peopleSource` is `AtmCrewPeopleSource | null`.** It is null before an answer
    (`AtmCrewPlanBody.tsx:639`). The board drew no people notice before its read answered
    (`board.data?.peopleSource === …`), and none of the source's three values does that.
  - **`identity !== null` stands for "the read has answered".** It is the board's
    `board.data === undefined` turned round. The pools and the slot list read it as `ready` (`:906`),
    and «حفظ» sends nothing while it is null (`:1900`), as the page's save did. No prop of its own.
  - **`branch.error` is null when there is no error.** The board passes
    `context.isError ? context.error : null` (`AtmCrewBoardPage.tsx:425`).
  - **`directions` arrive as answered.** The body sorts them with Arabic order, as the page did
    (`AtmCrewPlanBody.tsx:916`).
  - **The body's own `saving` state replaces `saveCrew.isPending` (`:748`).** It is set before `save`
    runs and cleared in a `finally`, in the same batch as the new draft. While it is set, the rebase
    waits, «تراجع» is held and «حفظ» shows its spinner, as they did on `isPending`.
  - **`onLost` is reported in a layout effect in the browser** (an ordinary effect on the server,
    `:568`, `:843`). The record mark's lost count is drawn in the frame the record appears, as when
    the page computed it in its own render.
  - **The page's `save` throws** if no branch is shown or the board has not answered
    (`AtmCrewBoardPage.tsx:250`). This never happens: the body's guard above stops «حفظ» first. The
    throw is only there so the code can read `board.data.version`.
  - **The seam grew by three exports for the `marks` slot:** `WORD_ACT`, `NARROW_WORD_ACT` and
    `NARROW_WORD_ICON`. The record mark and «العودة إلى اليوم» kept their classes. All three went with
    §23: they were for widths the table is no longer drawn at.
  - **What `vanless: null` takes away is built now, though only the standing page (S14.6) passes it.**
    That is: the add-row act, the «بدون سيارة» `VanPicker` (a van-less top half then names its row to
    a screen reader only, `AtmCrewPlanBody.tsx:2205`), the floating van list, the release «إزالة السيارة» (`:1954`), and
    the `unidentified` notice (SC-28, `:2486`). The board always passes `vanless`, so none of it shows
    on the board.
  - **`savedKey` is `'atm.crew.saved'` alone, and `excel` is `{ stem, day }`.** S14.5 and S14.6 widen
    them, as §22.8.1 says.
  - **Checked by markup.** A temporary spec (not committed) rendered the page before and after the
    move on the server over 27 seeded caches, and the markup was the same in all of them. The caches
    covered: ar and en; planner, reader, and a branch without the plan grant; pairs; off-roster and
    uncoded vans; the workshop; reserves; the four people notices; no ATM van; no branch; the context
    pending and refused; two branches; the board pending and refused; a past day. React's `useId`
    values are renumbered, since the tree is one component deeper; nothing else differs.

#### S14.5 — Web: the board shows the standing crew

- **Does:** §22.9.1–§22.9.3 — the draft from the projection, a removed projected row counted, the mark and
  its left-off list, the past day's marks, «حفظ» on an untouched projection (the body's `projected`
  prop, new), the toast's count, the projected day's Excel line (`atmCrewSheet`'s options), the board's i18n keys
  (`atm.crew.standing.*`, §22.11).
- **Files:**
  - `apps/web/src/modules/atm/lib/atm-crew-plan.ts`
  - `apps/web/src/modules/atm/lib/atm-crew-plan.spec.ts`
  - `apps/web/src/modules/atm/lib/atm-standing-words.ts` (new)
  - `apps/web/src/modules/atm/lib/atm-standing-words.spec.ts` (new)
  - `apps/web/src/modules/atm/lib/atm-crew-export.ts`
  - `apps/web/src/modules/atm/lib/atm-crew-export.spec.ts`
  - `apps/web/src/modules/atm/components/crew/AtmCrewPlanBody.tsx`
  - `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx`
  - `apps/web/src/platform/localization/i18n.ts`
  - `apps/web/src/modules/atm/atm-crew-board-page.spec.tsx`
  - `apps/web/src/modules/atm/atm-i18n.spec.ts`
- **Depends on:** S14.3 (the wire's `projection`), S14.4 (the body).
- **Tested by** `atm-crew-plan.spec.ts` (fails first: `toAtmRows` ignores `projection`): projected main
  and evening rows under `van:<id>` / `van:<id>:evening` with `crewId: null`, the projected colour and
  `pairToken: null`; an untouched projection
  counts 0 changes; **deleting a projected off-roster van counts 1 (with its evening row, 2), a
  projected evening row 1, and deleting every projected row counts one per row, and `atmSentRows` of
  that draft holds no row**; a saved day's counts as today; `toAtmPlan` sends the projected rows without
  ids; a blank projected roster van's main row is not sent. `atm-standing-words.spec.ts` (fails first: no
  module): one line per code family — a row's and a seat's `IN_WORKSHOP`, a person named, a van by its
  code or plate, the shift's words from the entry's `shift`, the direction's plan keys, the guard's
  codes. `atm-crew-export.spec.ts` (fails first: no options parameter): a sheet given a trailer ends
  with that line (the board passes the mark's words, the past words on a past day); a sheet given a
  `name` is named so («الطاقم الثابت» in the case); with neither, the sheet is as today. `atm-crew-board-page.spec.tsx` (fails first: no `data-standing-mark`), by
  server-rendering a seeded cache: an unsaved day with a projection draws the mark with the future
  words; a past one the past words with «للعرض فقط» and no record mark; a saved past day the record mark
  and no standing mark; `leftOff` adds «لم يُنقل N» and its lines; «حفظ» enabled on an untouched
  projection, disabled on an untouched saved day. By source assertion (the suite has no DOM and no
  clicking, `apps/web/vitest.config.ts:6-14`): `BODY`'s `canSave` is §22.9.3's expression; its success
  toast reads the answer's `changedCount`; `PAGE` passes `projected` from `board.data.projection`.
  `atm-i18n.spec.ts` (fails first: the keys are missing): the board's new keys in both catalogs.
- **As built (2026-12-13).** Built as §22.9 says. The tests failed first for the reasons given
  (`toAtmRows` ignored `projection`; no `atm-standing-words` module; `atmCrewSheet` took no options; no
  `data-standing-mark`; the keys missing). A few points the design left open are settled below:
  - **The `marks` slot now comes before the body's «للعرض فقط»** (`AtmCrewPlanBody.tsx`, the acts).
    SC-13 puts the chip before «للعرض فقط». The two never both drew before S14.5: the slot draws only
    on a record (`frozen`), where the body draws no «للعرض فقط». So a saved day draws as before.
  - **A removed projected row is counted among the server's rows.** `atmChangeCount` asks
    `isAtmContent(original, row)` of a server row that has no saved id and whose key the draft no
    longer holds, judged among the server's rows as they were answered.
  - **`rowContent` takes the content fields both rows carry**:
    `Omit<AtmCrewProjectedRowDto, 'vehicleId'> & { pairToken?: string | null }`.
  - **On a projected day `toAtmRows` reads the projection only.** On such a day the server answers
    `main` and `evening` null (§22.6.3), so nothing is lost.
  - **The mark** (`StandingMark`, `AtmCrewBoardPage.tsx`) is a focusable chip with
    `data-standing-left-off` set to the count. Its `title` joins the words by line, and its `sr-only`
    description joins them by a space. A person the answer does not name reads
    `operations.crewPlan.unknownPerson`, as on the body's chips. A van goes by `vanName` over the
    answer's vans and free vans (an off-roster van left off is not brought on, so the answer lists it
    among the free vans when it offers it), else by the entry's code.
  - **Whether a seat or a row was left off is read from `what`**, a slot field or `'row'`, not from
    `employeeId`.
  - **«حفظ»'s `title` is `atm.crew.standing.keepHint` only on an untouched projection** (`!dirty &&
    canSave`); a dirty draft keeps «حفظ (n)» with no title, as before.
  - **The Excel line is the mark's hint alone**, `markHint` or `markHintPast` (SC-19), not the
    left-off lines. It is written in the sheet's first column, one blank line under the table, as
    `XlsxSheet.trailer` writes every trailer.

#### S14.6 — Web: the standing page

- **Does:** §22.8 (but the body's move, S14.4), §22.9.4, §22.10.2, and §22.10.4's four web rows that gain
  `['atm','standingCrew']` (`atm.crewBoard`, `atm.crewRole`, `operations.sector`,
  `operations.shiftType`, `operations.area`). It builds the standing page, its library, its client
  and hooks with their invalidations, its route, its navigation row and card, `atmPlanRefusal`'s
  stale words and the standing page's i18n keys (§22.11). The body gains `head`, `excel.name` and the
  standing `savedKey`, the props this page first passes (§22.8.1).
- **Files:**
  - `apps/web/src/modules/atm/pages/AtmStandingCrewPage.tsx` (new)
  - `apps/web/src/modules/atm/lib/atm-standing-plan.ts` (new)
  - `apps/web/src/modules/atm/lib/atm-standing-plan.spec.ts` (new)
  - `apps/web/src/modules/atm/lib/atm-crew-plan.ts`
  - `apps/web/src/modules/atm/lib/atm-crew-plan.spec.ts`
  - `apps/web/src/modules/atm/components/crew/AtmCrewPlanBody.tsx`
  - `apps/web/src/modules/atm/api/crew-api.ts`
  - `apps/web/src/modules/atm/api/crew-queries.ts`
  - `apps/web/src/modules/atm/api/settings-queries.ts`
  - `apps/web/src/modules/atm/routes.tsx`
  - `apps/web/src/modules/atm/pages/AtmOverviewPage.tsx`
  - `apps/api/src/seed-navigation.ts`
  - `apps/api/src/seed-navigation.spec.ts`
  - `apps/web/src/platform/localization/i18n.ts`
  - `apps/web/src/platform/realtime/invalidation-registry.ts`
  - `apps/web/src/modules/atm/atm-standing-crew-page.spec.tsx` (new)
  - `apps/web/src/modules/atm/atm-crew-navigation.spec.ts`
  - `apps/web/src/modules/atm/atm-crew-roles-page.spec.tsx`
  - `apps/web/src/modules/atm/settings-leaders.spec.tsx`
  - `apps/web/src/modules/atm/settings-crew-titles.spec.tsx`
  - `apps/web/src/modules/atm/atm-i18n.spec.ts`
  - `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts`
- **Depends on:** S14.2 (the endpoints), S14.5 (the board's changes and the export options).
- **Tested by** `atm-standing-plan.spec.ts` (fails first: no module): `toAtmStandingRows` draws every
  van a main row, its evening row under it, `onRoster: true`, `isAtmVan: true`, `pairToken: null`,
  `rowColour` the standing row's; `toAtmStandingPlan` sends no blank main row, sends a blank evening
  row, sends each row's colour, sends no `date` and no `pairToken`, keeps ids, and its `keys` are
  `atmSentRows(rows).keys`; over those rows `canAddEvening` is true for a van in the workshop set and the
  bin empties a main row (`discardAtmRow`). `atm-crew-plan.spec.ts` (fails first: the stale code is not
  worded): `atmPlanRefusal` answers `atm.crew.error.ATM_STANDING_CREW_STALE` for a 409
  `ATM_STANDING_CREW_STALE`, and names the row and box of a standing body's
  `body.rows.1.leaderEmployeeId`. `atm-standing-crew-page.spec.tsx` (fails first: no page), by
  server-rendering a seeded cache: «الفرع» first and no day box, the colour picker on every row, no
  «إضافة صف بدون سيارة», no record mark; a van with a standing evening row drawn as one card
  (`data-van-pair="top"` on its main row, `"bottom"` on its evening row); a branch with no ATM van
  draws `atm.standingCrew.noVans` and no `data-atm-crew-notice="noVans"`; unidentified vans no row
  holds counted in `data-atm-crew-notice="unidentified"`; at `?date=2020-01-01` the page draws as at no date and stays editable (no
  «للعرض فقط»); «+» drawn on an ATM van in the workshop today; the reserves last in «القادة»; nobody
  faded as away; the header and the rule line above the frame. By source assertion: the page passes
  `frozen={false}` and `vanless={null}` and imports neither `isCrewRecord` nor `useCairoToday`; it
  passes `savedKey: 'atm.standingCrew.saved'` and the Excel `name`. By a hook probe over a real `QueryClient` (the settings specs' pattern):
  `useSaveAtmStandingCrew` writes the answer into the read and invalidates `['atm','crewBoard']`, and
  re-reads the page on a 409 stale. The web registry maps `atm.crewBoard`, `atm.crewRole` and the
  three catalogs' topics to `['atm','standingCrew']` too (fails first: the four rows lack it;
  `atm.standingCrew`'s own row is S14.2's). `atm-crew-navigation.spec.ts` (fails first: the
  route, the header line, the card and the nav row are missing): its `SCREENS` table gains the standing
  page; `/atm/standing-crew` renders `AtmStandingCrewPage` behind `atmCrew.view` alone, named in the
  header list, its card `LinkIcon`, its nav row the same key; the three cards come right after
  Control's — board, standing crew, roles (`:84-88` rewritten). `atm-crew-roles-page.spec.tsx`,
  `settings-leaders.spec.tsx`, `settings-crew-titles.spec.tsx` (fail first: the invalidation lists lack
  `['atm','standingCrew']`): each list gains it (§22.9.4). `seed-navigation.spec.ts` (fails first: it pins
  166 rows): 167, with the history line of §22.10.2.
  `remembered-filters-coverage.spec.ts`: the new page in COVERED. `atm-i18n.spec.ts`: the standing
  page's keys and the stale error's words in both catalogs.
- **As built (2026-12-13).** Built as §22.8 says. The tests failed first for the reasons given:
  no module or page; the stale code not worded; the four registry rows, the route, the header line,
  the card and the nav row missing; the invalidation lists short of `['atm','standingCrew']`; 166 nav
  rows; the keys missing. A few points the design left open are settled below:
  - **SC-20's «في الصيانة اليوم» on a van's card reads `workshopChip`.** §22.8.1's props name no
    prop for the card's tag, and the two say the same fact in two places. So `workshopChip` now says
    where the day's workshop is told: `true` puts its count in the strip (the board, as before);
    `false` puts «في الصيانة اليوم» on each such van's card (`data-van-workshop`, the standing page),
    as context only. (Revision 6: the tag shows the wrench alone; the words are its `aria-label`, its
    `title` and an `sr-only` span, `AtmCrewPlanBody.tsx:1711-1730`; and, since its review, the
    strip's key beside a wrench, `data-workshop-legend`, `:2075-2092`.)
  - **The seed-login integration test pins the nav count too.** `apps/api/tests/integration/
    auth-seed-login.spec.ts` moves from 166 to 167, and its ATM breakdown from 20 to 21 (the sum
    re-added). It also names `/atm/standing-crew`. S14.6's file list leaves it out, but without this
    change the API integration suite would fail.
  - **`useSaveAtmStandingCrew` takes the body alone.** The page has no day, so there is no `asked`
    key to write into. The answer goes into `atmStandingCrewKey(body.branchId)` without
    `changedCount`.
  - **`toAtmStandingPlan` maps `atmSentRows`' rows.** Each row loses its `pairToken`, and a row
    without a van throws.
  - **The page's `canPlan` is the board's rule without its record term**: `atmCrew.plan` and the
    branch's `canPlan` in the context.
  - **The `head` slot** holds the page's `PageHeader` (a title only) and the rule line, marked
    `data-atm-standing-rule`.
  - **The registry cases live in `atm-standing-crew-page.spec.tsx`**, as §22.12's list places them.
    They read `keysForTopic`.
  - **The ids in `atm-standing-plan.spec.ts` are hex**, so that the server's own
    `SaveAtmStandingCrewSchema` can parse each body sent.

#### S14.7 — Documents

- **Does:** the pointers §22.16 leaves to this slice — §22 itself, the pointers §22.16 lists as added
  with it, and its review in the Review log were brought into this document on 2026-12-09, before the
  build (documents only); the port document's §6h; the CHANGELOG (§22.13); the page's header comment.
- **Files:**
  - `docs/12-planning/atm-crew-board.md`
  - `docs/12-planning/atm-operations-port.md`
  - `CHANGELOG.md`
  - `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx` (the header comment's «NOT CARRIED» line only)
- **Depends on:** S14.1–S14.6.
- **Tested by:** nothing new — the documents change no code but one comment line; the whole of
  §12.9's gates runs before this commit (§22.12's head).
- **As built (2026-12-13).** The pointers of §22.16 are in place, each marked «since §22» with the
  built code's `file:line`; §22 itself was read against the code and corrected where it differed
  (§22.16's last list; §22.17); the port document's §6h has a bullet for the standing crew and loses
  it from its "Not carried" line; `CHANGELOG.md` has the «Added» entry, fuller than §22.13's draft —
  the owner's words, the colour, what a projected day leaves off, and the rollout steps — and the ATM
  board's older entry says «الطاقم الثابت» is carried since S14; the page's header comment
  (`AtmCrewBoardPage.tsx:34-37`) no longer lists it as not carried and says where it went (one line
  more). **Gates, as run:** §12.9's whole set ran on S14.6's tree, before its commit (as S14.6's build
  reports); this commit changes documents and one comment, so it ran the formal-Arabic guard
  (`node scripts/check-formal-arabic.mjs`), Prettier and ESLint over the one code file, and the two
  specs that read that file's source (`atm-crew-board-page.spec.tsx`, `atm-crew-navigation.spec.ts`).

### 22.13 Rollout and CHANGELOG

**Data checks before deploy:** none needed — both collections are new and empty; no existing row
changes meaning (a saved day shows the same rows as before; an unsaved day of a branch with no standing
row shows the same rows as before, with `projection: null` and two indexed reads more — the heads
of the branches filed as the board's, then the standing rows of its vans (as built, §22.17); SC-9,
P11).

**Deploy, in order:**

1. Deploy S14. `db:sync-indexes` runs as the Railway pre-deploy command (`railway.json:8`): it reports
   `ux_vehicle_slot` and `ux_branch` as missing, and builds them only with `INDEX_SYNC_MODE=apply`
   (`apps/api/src/sync-indexes.cli.ts:3-8`); boot builds them in any case (`atmIndexedModels()`, SC-24),
   before the first insert. **Then reload every open board tab**, before the first standing save (step
   4). A tab open from before S14 runs the old `toAtmRows`, which reads no `projection`. On an unsaved
   day it draws every van's row blank, and an off-roster van the projection brings (`main: null`,
   `onRoster: false`, §22.6.3) as a blank main row that is content (`isAtmContent`,
   `atm-crew-plan.ts:884-893`). Its first save writes a blank row for each such van (the save creates a
   van's row however empty: `isNothing`, `crew.service.ts:169-179`, skips only a van-less one), and
   from then the day no longer follows the standing crew (SC-8). The board's revisions 4 and 5 ask the
   same, for the same kind of stale-tab write (this document's head).
2. **On staging (K-13):** with one branch's standing crew filled, time the board's read of an unsaved
   day against a saved day's of the same branch, as K-9's was timed (§13.2 item 7), and note how many
   ATM vans each branch runs.
3. **Grants:** none. `atmCrew.view` and `atmCrew.plan` already open and save the page; whoever plans
   the board plans the standing crew.
4. **Filling the standing crew:** on «الطاقم الثابت للصراف الآلي», per branch, each van's «صباحي»
   (or «صباحي ومسائي») crew and, with «+», its «مسائي» crew, with «القطاع», «الاتجاه», «التوقيت»,
   «النوع»; «حفظ». From that save, every day of that branch that is not saved — tomorrow, the board's
   default, included — opens with it. §21's titles and roles come first: until a person's role is set
   on «القادة والأخصائيون» he is in neither pool and the standing save refuses him (`NO_ROLE`).

**Rollback:** revert and redeploy. The two collections stay stored and are read by nothing; every day
saved meanwhile stays as saved; an unsaved day shows empty rows again, as before. Two things the revert
leaves behind:

- the seeded row «الطاقم الثابت للصراف الآلي» stays, visible to every holder of `atmCrew.view` (the key
  is not S14's), and points to a route the reverted web does not serve; a lasting rollback retires it
  with a `retired` entry for `/atm/standing-crew` (`retireApplications`,
  `apps/api/src/seed-navigation.ts:1795`), as §13.2 item 8 does for the board's rows;
- the reverted workforce reset walks the registered schemas only (`targets.ts:16-19`), so it no longer
  finds `atm_standing_crews`, whose rows name employees; a lasting rollback drops both collections,
  which nothing reads.

**CHANGELOG** (`[Unreleased]`, «Added», in S14.7):

> **Added** — «الطاقم الثابت للصراف الآلي» (`/atm/standing-crew`): each ATM van's usual crew for its
> morning row and, with «+», its evening row — «القائد», «أخصائي 1», «أخصائي 2», «القطاع», «الاتجاه»,
> «التوقيت», «النوع», the shift («صباحي ومسائي» included) and the row's colour — set by drag and drop
> as on «لوحة تشغيلة الصراف الآلي». Every day not yet saved, the crew board opens with the standing crew by itself, marked
> «الطاقم الثابت», and leaves off — and says — what that day's facts refuse: a van off the day's
> roster and in the workshop, or one another branch holds; a person away, exited, not of the branch's
> crew, with no role recorded or one that no longer fits the slot, seated by another branch in that
> shift, or seated twice in one shift; an archived or deleted sector or type; a direction the board
> would refuse. A van on the roster that is in the
> workshop keeps its row without its crew. A projected day's Excel sheet says it is not a saved day;
> saving the day saves that day only, and the standing crew stays. A vehicle Fleet moves to another
> branch takes its standing rows there; whoever is not of the new branch's crew is not carried, and the
> page names them. (S14)

*As written in S14.7: `CHANGELOG.md`, `[Unreleased]` «Added», this draft's content in four parts —
the page, the board showing it by itself, the colour kept, what a day leaves off — with the owner's
words of §22.1 and the rollout steps of this section (indexes, no new grant, the filling); and the
ATM board's own entry no longer lists «الطاقم الثابت» as not carried.*

**To say to the owner with the release:** a day once saved — even with one row changed — no longer
follows the standing crew: a van given a standing crew afterwards does not reach that day, and there is
no button to put it back (G-38 — *there is one since §24.2*); a change to the standing crew reaches every day not yet saved, today
included, the next time the board is read, and an open board as soon as it hears the change; a board
left open from before the release must be reloaded before the standing crew is filled (deploy step 1);
a past day nobody saved shows the standing crew as it is now, with a mark that it is not a record (his
answer of 2026-12-09, «الطاقم الثابت بعلامة»); a van in the workshop that Fleet still rosters keeps its
row that day without its crew (question 20); a van with a standing crew that Fleet did not roster that
day is brought onto the board with its crew (his answer of 2026-12-09, «تظهر بطاقمها»); a vehicle Fleet
moves to another branch takes its standing rows there, without whoever is not of that branch's crew;
the colour picked on a row is kept with the standing crew and shows on every day not yet saved, and a
day changed and saved keeps its own (his answer of 2026-12-09, «يحفظ اللون كمان»).

### 22.14 Gaps (G-36…G-41)

| # | Gap | What this design does until answered | Who decides |
|---|---|---|---|
| G-36 | **A past day nobody saved** shows the standing crew as it is now, not as it was that day (SC-10). | Shown, read-only, with the past words of the mark and no record mark — as the owner chose. | Decided by the owner, 2026-12-09: «الطاقم الثابت بعلامة» (question 19, ST-past) |
| G-37 | **An open board does not hear Fleet's roster or workshop, nor HR's attendance**; its projection follows them on the next read — as the saved board's facts do today. | Unchanged; the save refuses what its own checks refuse, as for any draft — not a roster van that entered the workshop, whose seats it keeps (§22.6.2 row 3, K-14). | Follow-up |
| G-38 | *Closed by §24.2 (2026-12-23): «تحميل الطاقم الثابت» brings it, at a desk's press.* **A saved day never takes the standing crew again** — once any save of it, even one that changed a single row, has written the whole day (SC-8), a standing row added or changed afterwards does not reach it — and only a desk's own edit of that day brings a change there. | Not built: not asked, and Fleet has none either — a planned day is "exactly as stored", and its board offers no way back to the standing crew (`apps/api/src/modules/fleet/roster/roster.service.ts:110-116`; ST-shape). | Owner, if he asks |
| G-39 | **The audit of a projected day's first save** records ordinary creates (`atm.crewAssignment`), not that they came from the standing crew. | Unchanged. | Follow-up |
| G-40 | **A seat newly placed whose person's role changed under the draft** is ringed with the held seat's words («… بقي في هذه الخانة من قبل …»: the seat's `wrong`, `AtmCrewBoardPage.tsx:1436`; the ring's reason, `CrewPlanSlot.tsx:164-169`), though the save will refuse it in its own words — on a projected row as on any new row today. | Unchanged: the save refuses that seat, in its words, on its row; an untouched draft is re-projected after a role save (SC-16). Its own words would need a new wording on the shared slot — through an opt-in prop, as P9's `heldKey` is (the board's `extraRole`, `AtmCrewBoardPage.tsx:646-651`; read at `CrewPlanSlot.tsx:164-169`), so cash transfer would not change; it would be P10 (§10.4) — for a case nobody asked about (the governing rules: no behaviour nobody asked for). | Follow-up |
| G-41 | **A tab read on a source before a link, kept open through the link and its removal** (*the code review of §22, 2026-12-09*). Source S's page is read at S's version v, with `filedAs: [S]`. S is linked to target T, whose saves change, add or delete the standing rows of S's vans (they are T's vans while the link stands, SC-4), moving T's head only. The link is removed. The old tab saves with `version` v and `filedAs: [S]`, which match again (standing step 1, `apps/api/src/modules/atm/standing-crew/standing-crew.service.ts:281`; step 7, the compare-and-set on S's head alone, `:433-439`). Its untouched rows overwrite T's edits, and a row T's page created is deleted. A row T's page deleted is caught: its id names no live row (400 `UNKNOWN_ROW`). The board's day save has the same property: its version is the board branch's head alone, and a head filed under a linked source is ignored (§8.6; `apps/api/src/modules/atm/crew/crew.service.ts:376`, and save step 8's `moveDayHead(branch.branchId, …)`, `:708`). | Unchanged on both pages. Two link changes, each a settings write by an administrator, must fall inside one open tab's work. A way to close it, not built: a save also moves the heads of the sources filed as its branch, so a tab still on a source is stale after the target saved. That changes the board's day heads too (§8.6), which this review does not touch. *Since the second code review of §22 (2026-12-13): closed on the standing page.* The save compares the stamp of the rows the tab drew (`rowsStamp`) with the rows of its vans read again, and T's writes changed them: 409 stale (§22.7.3 step 2, `apps/api/src/modules/atm/standing-crew/standing-crew.service.ts:307-313`; integration case 18). The board's day save keeps the property. | Follow-up (the board's day save) |

How many ATM vans each branch runs, and how many days a branch leaves to the standing crew, is not
determined from the code and not guessed: §22.13's staging step reads it, for K-13.

### 22.15 Questions for the owner (19–22): 19, 21 and 22 answered, 20 with its default applied

Only business questions. The owner answered questions 19, 21 and 22 on 2026-12-09, each with its
default (§22.1, ST-past, ST-off and ST-colour), so their decisions stand as written. For question 20
the design applies the default now; an answer that differs changes the decisions named and the
sections they cite. Question 22's «kept» keeps the colour in §22.5.1, §22.6.1–§22.6.2, §22.7.2,
§22.8.1–§22.8.2, S14.1's case (1), S14.2's case (5), S14.3's P1, S14.6's cases, the CHANGELOG draft and
the release words (§22.13); nothing of its «not kept» option is built.

| # | Question (ar, as it would be asked) | Options | Default applied, or the owner's answer | Decision |
|---|---|---|---|---|
| 19 | «يوم فات ومحدش حفظ تشغيلته: يظهر عليه الطاقم الثابت زي الحركة (بعلامة إنه مش سجل)، ولا يظهر فاضي، ولا نكتب الطاقم الثابت في كل يوم أول ما يبقى النهارده عشان اليوم اللي فات يفضل زي ما ظهر؟» | show the standing crew as it is now, marked, read-only (recommended) / show empty / write the standing crew into each day when it becomes today, so a past day keeps what it showed (a scheduled writer; a later change to the standing crew no longer reaches a day already written) | **Answered by the owner, 2026-12-09: «الطاقم الثابت بعلامة»** — the default, confirmed: show it, marked «… كما هو الآن، وليس سجلًّا». | SC-9, SC-10, G-36 |
| 20 | «عربية في الصيانة يوم ما، والحركة لسه حاطاها في تعيين السيارات: نشيل طاقمها الثابت اليوم ده (زي الحركة) ولا نسيبه عليها؟» | withdraw the crew that day, keep the row's sector, direction, time, type and colour (recommended) / keep the crew on it | **Withdraw the crew that day** — Fleet's rule ("A car that cannot be assigned today carries nobody", `roster.service.ts:253`); the standing crew itself is untouched. | SC-12, §22.6.2 row 3 |
| 21 | «عربية لها طاقم ثابت والحركة ما حطتهاش في تعيين السيارات لليوم ده: تظهر على لوحة الصراف بطاقمها، ولا تظهر بس العربيات اللي الحركة حطتها؟» | bring it with its crew (recommended) / only the vans Fleet rostered | **Answered by the owner, 2026-12-09: «تظهر بطاقمها»** — the default, confirmed: bring it with its crew, unless the workshop holds it that day. | SC-11 |
| 22 | «اللون اللي بتختاره بإيدك لكل صف (صباحي أو مسائي أو صباحي ومسائي): يتحفظ مع الطاقم الثابت ويظهر لوحده كل يوم، ولا كل يوم يبدأ من غير ألوان وتختارها في يومها؟ (من آخر تعديل، لون «النوع» مبقاش بيلوّن الصف، فاللون ده هو لون الصف الوحيد)» | kept with the standing crew, on every row, evening rows too (recommended) / not kept: every day shown from the standing crew starts with no colour, picked that day | **Answered by the owner, 2026-12-09: «يحفظ اللون كمان»** — the default, confirmed (asked again after the board's revision 4): the colour is kept with the standing crew, on every row, evening rows too; a day changed and saved changes that day only. Its reasons: his words «كل حاجة في الصف»; since the board's revision 4 the colour picked on a row is the only colour an ATM row has (DA-10 revised, `AtmCrewBoardPage.tsx:687-692`), and he picks it per row of a van. | SC-3, ST-colour |

### 22.16 What §22 changes in this document

Every section number in this list is this document's. Each statement below gains a pointer to §22.

**Pointed here when §22 was brought into this document (2026-12-09, documents only, before the
build):**

- the Status line (a paragraph for §22) and the Contents (22);
- the ID legend: ST-req, ST-shape, ST-shifts, ST-fields, ST-alone, ST-past, ST-off, ST-colour (§3.1,
  §22.1); SC-1…SC-28; S14 (S14.1–S14.7); K-13, K-14; G-36…G-40; save step and standing step; this
  review's reviewer items (the Review log); the legend's K range (K-1…K-14), G range (G-1…G-40), S range
  (S0–S14) and P range (P1–P9, and P10 named by G-40);
- the glossary row «الطاقم الثابت» ("a van's usual crew, loaded onto a day") — on ATM, shown by itself;
- §1.4's first bullet — «الطاقم الثابت» (ATM has none yet, G-13): reopened by the owner and designed
  here; since S14.7 it is off that list, which names it only as carried since §22;
- §3.1 — the owner's words ST-req…ST-alone, and his answers of 2026-12-09, ST-past, ST-off and
  ST-colour;
- §3.2's D11 row ("Not carried: the one list of §1.4") and DA-11 (§4.4) — for «الطاقم الثابت», see SC-1;
- §13.1 item 9, §13.2 item 10 — the data checks (none), the deploy (open board tabs reloaded), the
  staging timing, the filling and the rollback of §22.13; §13.3 — the mapping (S14 → its «Added» entry,
  in S14.7);
- §14.1 — K-13, K-14; §14.2 — G-13 reopened and decided by the owner, designed here; G-36…G-40 (G-36
  decided by the owner) pointed to §22.14; §14.3 — questions 19–22 (19, 21 and 22 answered on
  2026-12-09, 20 with its default); §14.5 — the release words of §22.13;
- §15 — S14's slices (the paragraph that names S8–S13).

**Pointed here in S14.7 (2026-12-13), once the code each describes was built** (each pointer is an
italic paragraph, row or line marked «since §22», with the built code's `file:line`):

- §2.1 — the components diagram and its "New collections" list: `atm_standing_crews`,
  `atm_standing_crew_heads`, the standing-crew folder;
- §8.2 — two collections more; §8.6 — `projection` and the unsaved-day branch (§22.6); §8.8 — one code;
- §10.3 — the board page's body in `AtmCrewPlanBody`, with its props, the van-less rows and the van
  picker behind `vanless`, the colour picker and the card in the body (D12's cost line: the page-level
  flow now once); §10.5 — the route, `ATM_SHORTCUTS`' card, the census entry; §10.6 — the client's
  standing calls and hooks, the role press's and the settings cards' invalidated keys; §10.7 — `onRoster`
  `true` on every standing van, `atmChangeCount` counting a removed projected row, `toAtmPlan` through
  `atmSentRows`, `atmPlanRefusal`'s `sent` and its stale words; §10.8 / §10.12 — the board's mark, the
  past day's marks (no record mark on a past day that shows the standing crew), «حفظ» on an untouched
  projection, the toast's count, a projected day's Excel line;
- §11.1 — the route, the collections, the navigation row, the overview card; §11.3 — `atm.standingCrew`;
  §11.4 — two indexes, `ux_vehicle_slot` and `ux_branch`; the workforce-reset classification;
- §12.7 — the source spec reads the body's file too;
- Appendix A — the keys of §22.11 (A.2 the navigation and card keys, A.3 `atm.crew.standing.*` and the
  stale error); Appendix C — the existing specs S14 edits (C.1, C.5);
- `CHANGELOG.md` — the «Added» entry of §22.13, written out (§22.17), and the ATM board's entry,
  whose "Not carried" list now says «الطاقم الثابت» is carried since S14;
- `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx:34-37` — the header's «NOT CARRIED» list loses
  «الطاقم الثابت» and says where it went; `docs/12-planning/atm-operations-port.md` §6h — the same
  line, and a bullet for the standing crew.

**Also brought up to date in S14.7**, because they said §22 was not built: the Status paragraph, the
Targets line, the Contents (22), the legend's S row, the glossary row, D11 (§3.2), G-13 (closed,
§14.2), K-13's mitigation (§14.1: two indexed reads), §14.5's two lines and §15's S14 sentence; and
inside §22: its head (built; the anchors' note), §22.6.1's input comment, §22.6.3's people and reads,
K-13 (§22.6.4), the service's name in §22.7.3 and §22.7.5, §22.7.3's after-commit line, §22.8.1's
props sketch (`peopleSource`, `workshopChip`), §22.13's data-check line, and the "As built" notes of
S14.1–S14.4 and S14.7 (§22.12; S14.4's anchors moved to the code now on the branch).

### 22.17 As built (2026-12-13)

S14 is seven commits on `claude/atm-operations-ecms-442l5r`, one slice each (§22.12): S14.1
`a5e0684fa` (the contracts), S14.2 `25562387a` (the API's standing crew), S14.3 `3e8ed22a6` (the
projection on the board's read), S14.4 `c289875fc` (the board's body moved out, no change of
behaviour), S14.5 `c5a7c1b32` (the board shows the standing crew), S14.6 `fd92d2ba7` (the standing
page), and S14.7, these documents. Everything of §22.1–§22.16 was built as written, but for the points
the "As built" notes of S14.1–S14.7 record (§22.12, and §22.7.3's own note for S14.2), each of which
the design left to the build or the code asked for. None changes what the owner asked (§22.1), and
nothing is built beyond it. Cash transfer is as on `origin/main`: no file of `modules/operations`, on
the API or the web, and nothing of `packages/contracts/src/modules/operations.ts` changed (SC-22,
RT-cit «ملكش دعوة به دلوقتى»).

**Where the built code is** (the branch as it now stands; elsewhere §22 anchors `9cf720bb`, but in a
sentence marked «as built»):

| Piece | Where |
|---|---|
| The standing wire (SC-2, SC-3, SC-6) | `packages/contracts/src/modules/atm-standing-crew.ts:40-135` (`rowsStamp`, `:78`, `:118-122`); exported, `packages/contracts/src/index.ts:92` |
| The projection's types and the board's `projection` (SC-9) | `packages/contracts/src/modules/atm-crew.ts:478-547` |
| `ATM_STANDING_CREW_STALE` | `packages/contracts/src/errors/index.ts:656-662` |
| The two collections (§22.5) | `apps/api/src/modules/atm/standing-crew/standing-crew.model.ts:61-99` (`ux_vehicle_ordinal_slot` since §26, `:88-91`); `standing-crew-head.model.ts:24-46` (`ux_branch_ordinal` since §26) |
| The repository | `apps/api/src/modules/atm/standing-crew/standing-crew.repository.ts:25-172` |
| The page's read and the save (§22.7.3, §22.7.5) | `apps/api/src/modules/atm/standing-crew/standing-crew.service.ts:192-278, 284-525` (`isNothing`, `:167-176`; the van that joined since the read, `:313-318`; the rows not the ones drawn, `:319-325`); routes, `standing-crew.routes.ts:19-38`; snapshot, `standing-crew-snapshot.ts:35-77` (`atmStandingRowsStamp`, `:61-77`) |
| The projection (§22.6.2) | `apps/api/src/modules/atm/standing-crew/standing-projection.ts:177-314` |
| The board read's unsaved-day branch (§22.6.3) | `apps/api/src/modules/atm/crew/crew.service.ts:504-544` (`judgeFreeDirection`, `:229-255`; `projectionOf`, `:274-338`); the branch's own day head alone, since 2026-12-22 |
| Manifest, indexes, reset, realtime, navigation (§22.10) | `atm.module.ts:573, 615-618`; `atm-indexes.ts:169-170`; `apps/api/src/workforce-reset/targets.ts:201`; `apps/api/src/platform/realtime/realtime-registry.ts:63`; `apps/api/src/seed-navigation.ts:1424-1432` |
| The body (SC-26) | `apps/web/src/modules/atm/components/crew/AtmCrewPlanBody.tsx`: props `:587-706`; the bin, `:1639-1681`; `canSave`, `:836-839`; «حفظ», `:1900-1938`; `keepHint`, `:2887`; «في الصيانة اليوم», `:2148-2167` (revision 6: the wrench alone; the strip's key, `:2780-2797`); the unidentified notice, `:2485-2491` |
| The board page (§22.9) | `apps/web/src/modules/atm/pages/AtmCrewBoardPage.tsx`: `StandingMark`, `:119-150`; the mark's words, `:199-226`; `dayMarks`, `:364-399`; the body's props, `:401-446` |
| The standing page (§22.8) | `apps/web/src/modules/atm/pages/AtmStandingCrewPage.tsx:47-192` |
| The web libraries | `apps/web/src/modules/atm/lib/atm-crew-plan.ts` (`toAtmRows`, `:208`; `atmChangeCount`, `:918-940`; `atmSentRows`, `:1126-1156`; `atmPlanRefusal`, `:1244`, its stale words `:1257-1258`, a refused van's name `:1291-1302`, a taken van's `:1310-1312`); `atm-standing-plan.ts:71-102, 121-146` (the bin, `:159-176`); `atm-standing-words.ts:65-79`; `atm-crew-export.ts:34-40` |
| The client, keys and invalidations | `apps/web/src/modules/atm/api/crew-api.ts:114-124`; `crew-queries.ts:62, 75, 215, 256-292`; `settings-queries.ts:200, 219`; `apps/web/src/platform/realtime/invalidation-registry.ts:31, 244, 249, 253-256, 346` |
| Route, card, census | `apps/web/src/modules/atm/routes.tsx:43, 261-270`; `AtmOverviewPage.tsx:184-191`; `remembered-filters-coverage.spec.ts:117` |
| The words (§22.11) | `apps/web/src/platform/localization/i18n.ts:19092-19123`, `:19170-19189` (en), `:40085-40115`, `:40160-40179` (ar) |

**Corrected in this pass** (the doc, never the code; each now says what the code does):

- the service's name, `atmStandingCrewService` (§22.7.3, §22.7.5);
- after a standing save, the audit only when a row was written, the signal always (§22.7.3);
- the projection's van facts, from the read's own `atmVans` (§22.6.1), and its reads: the people once,
  over both seat lists, before it; then the other branches' rows and the standing vans' workshop
  (§22.6.3, K-13 in §22.6.4);
- an unsaved day of a branch with no standing row: two indexed reads more, not one (§22.13, K-13 in
  §14.1 and §22.6.4);
- `peopleSource` null before an answer, and what `workshopChip: false` draws (§22.8.1's sketch);
- the record mark on a past day: drawn whenever the day shows no projection, a saved day or a branch
  with no standing row (§10.12's pointer; §22.9.2 already said `isRecord && projection === null`);
- S14.4's anchors, moved to the code now on the branch.

**Since the code review of §22 (2026-12-09)** (the Review log): the standing save's step 2 refuses a
van that joined the page since the read holding standing rows, by the `vehicleIds` the body now sends
(§22.7.2, §22.7.3); a row on a van the page no longer lists goes without its saved id (§22.8.3); the
standing page's empty words while only unidentified vans exist (§22.8.2, `atm.standingCrew.noListedVans`);
G-41 recorded. The anchors above are moved to that code, and three that pointed past the end of their
files are corrected (the routes, the snapshot, and S14.2's note); a spec now holds every anchor of this
section and of S14.2's note inside its file (`apps/api/src/modules/atm/standing-crew/standing-doc-anchors.spec.ts`).

**Since the second code review of §22 (2026-12-13)** (the Review log): the page's read answers
`rowsStamp` and the save sends it back and compares it, so rows another page wrote for a drawn van
since the read are 409 stale (§22.7.2, §22.7.3), which also closes G-41 on the standing page (§22.14);
the standing page's bin takes a row on a van the answer no longer lists off the page (§22.8.2,
§22.8.3); a refused van whose Fleet code names nothing is named by its plate, on both pages (§22.8.3,
§10.7's pointer). The anchors above, S14.2's and S14.4's notes and the pointers of §10.7, §10.12 and
§11.3 are moved to that code.

**Since the third code review of §22 (2026-12-13)** (the Review log): on the board, a van another
branch's row holds in that shift (409 `ATM_CREW_VEHICLE_TAKEN`) is named as a refused van is: by the
page's name for it, its plate, when the server's word is a Fleet code that names nothing («0000») or
the id of a car Fleet does not know (`atmPlanRefusal`, `apps/web/src/modules/atm/lib/atm-crew-plan.ts:1291-1299, 1310-1312`;
§10.7's pointer). The standing save never sends that code (§22.7.4). The anchors above and §10.7's
and §22.8.3's are moved to that code.

**Gaps** — none new in the build, nor in the third code review. G-36 is decided by the owner; G-37…G-40 stay as §22.14 records
them. G-41 is from the code review of §22 (2026-12-09), closed on the standing page by its second
code review (2026-12-13) and open on the board's day save. Not determined from the code, and not guessed: how many ATM vans each branch runs and how many
days a branch leaves to the standing crew (K-13; §22.13's staging step reads them).

**Left to the release** (§22.13, §13.2 item 10): `db:sync-indexes` with `INDEX_SYNC_MODE=apply` (or the
boot) for `ux_vehicle_slot` and `ux_branch`; every open board tab reloaded before the first standing
save; the staging timing of K-13; no new grant (`atmCrew.view` opens the page, `atmCrew.plan` saves
it); then the standing crew filled per branch, after §21's titles and roles; and §22.13's words said to
the owner.

---

## 23. The board and the standing crew on a phone and a tablet (S15)

**The owner, 2026-12-23:** «الديزاين بتاع التشغيلة والطاقم الثابت الاتنين على الموبايل، مع اللي
هيستخدمهم مش هيعرف يستخدمهم بنسبة كبيرة، فأنا عايز ديزاين أحسن من ده», and «اعملي ديزاين كويس يبقى ينفع
للموبايل والتابلت». He was shown a working sample and answered «نفّذ التصميم».

**What was wrong.** Below 1360px the two pools, 20rem each, stood over the table, and the table — eight
columns of small boxes — scrolled sideways under them. A line's name was cut, and what a mark means was
in a tip that a finger cannot open.

**What is drawn now.** Below **1280px** (`ATM_CREW_TABLE_FROM`, the width Fleet's boards change at) both
pages draw the same draft as cards; from 1280px the table is as it was, and so are the cash-transfer
boards at every width.

| Place | What it holds |
| --- | --- |
| Top, pinned | «التشغيلة» and «الطاقم الثابت» as two tabs, each opening on the branch shown; «الفرع»; on the board, the day with an arrow either side of it. On a phone the tabs scroll away and the branch and day stay. On a screen under 500px tall nothing is pinned. |
| Over the cards | What the page says of the day (a record, the standing crew shown and what was not carried, the vans in the workshop), the notices of §10.8, one search box, Excel, and the types as chips. |
| A card | One row: the van and its shift; what the row is short of; «القطاع» small over its line's whole name; the time and the type; the three seats one under the other. An evening row is a card of its own after its van's. |
| Foot, pinned | «تراجع», «متاح N», «حفظ (N)». |

- **One column, or two** from 38rem of the board's own width; from 56rem the people stand beside the
  cards and «متاح» goes. The widths are the box's (container queries), because the menu beside it takes
  from a tablet's.
- **Every part of a card opens its own list** — from the bottom of a phone, in the middle of a tablet
  (`BottomSheet`'s opt-in `centred`) — of lines at least 54px tall. One tap picks and closes.
- **A seat.** An empty one lists who may take it, as `atmSlotPickList` does. A full one offers first to
  take its person off, then the same list: a pick takes his place in one operation. The table's drop
  still refuses a full slot (DA-5).
- **«القطاع والخط» is one pick:** the lines under their sectors, and a line sets its sector. «القطاع
  فقط» sets a sector without a line. A row whose sector has no line takes an area, or a direction typed
  by hand (CL-6).
- **From the people:** a tap takes somebody in hand; every seat they fit says «ضع … هنا» — a full one
  under its person's name — and a tap there seats them, in that person's place.
- **⋮** holds the row's own acts: the swap, the evening row, the shift, the colour, the bin. The swap
  exchanges everything of two rows of one shift, or their crews alone, in two taps, and names what a
  rule kept in its place; «اختيار ما يُبدَّل» opens the table's window for the rest.
- **Marks are words:** the shift, what is missing, the workshop, a van that is no longer ATM's, a person
  away or no longer of the crew, a refused save.

**What a card marks as missing** is the table's ⚠ (DA-16), and also a row's line, once somebody is on it,
where its sector has lines (or it has no sector yet). A row nobody is on is marked for nothing, and a
past day never for a line.

**Where it lives.** `AtmCrewPlanBody` keeps the draft, its checks and its save, and hands the cards one
model (`atm-crew-touch-model.ts`), so turning a tablet past the table's width keeps the draft and its
undo steps. The cards are `AtmCrewTouch.tsx`, `AtmCrewTouchCard.tsx`, `AtmCrewTouchSheets.tsx` and
`AtmCrewTouchDay.tsx` (`apps/web/src/modules/atm/components/crew/`); their rules are
`apps/web/src/modules/atm/lib/atm-crew-touch.ts`.

**The shared pieces**, each asked for and otherwise as they were: `BottomSheet`'s `centred`,
`CrewSwapDialog`'s `touch` (targets of 44px), and the shell's height (`AppShell.tsx`), which on these two
pages is the part of a phone's screen in sight, so its browser's bar does not cover «حفظ».

**Not on the cards:** the table's filters by van and direction (the one search box finds both), and
dragging. Nothing else of the table is out of reach.

---

## 24. Every shift on a van's row, and the standing crew loaded onto a saved day (S16)

**The owner, 2026-12-23**, with two pictures of the desktop board (a row without a van offering three
shifts, a van's row two): «دلوقتى انا عاوز زرار ادوس عليه يحمل الطاقم الثابت تلققائى فى اليومى / وفى بج ان
لما بضيف صف بدون سيارة يبجيب ان اختار 3 التوقيتات لكن لما اجدد العربيه بيجيب توقيتتين بس ف انا عاوز اجيب
ال3 توقيتات عادى». (His third point, the time the plan goes to the leaders and specialists, is not in
this section.)

### 24.1 A van's row takes any of the three shifts

D6 always allowed a van an evening row alone, and the save, the reads and the standing crew stored and
answered one. Only the screen did not offer it: every van drew a main row (DA-3), so its chip had two
shifts. The rule now:

- **What a van draws.** Its saved rows. With none, a blank «صباحي» row. So a van planned for the evening
  alone is one row, and a van whose blank morning row stood over a saved evening row before now loses
  that blank row; its morning is one press of «+» away.
- **The chip** offers the three shifts on every row, on both pages and on the cards. While the row's
  evening row is there, only «صباحي» is open on the main row, and the evening row's chip says its shift
  and does not change it. Two rows of one van in one shift stay refused (D6), before the save and by it.
- **«+»** adds the shift the van does not have: «مسائي» under a «صباحي» row, «صباحي» above a lone «مسائي»
  one. A lone «مسائي» row *without* a van has none, as before.
- **The bin** empties a roster van's only row, whatever its shift, and deletes one of its two. An
  off-roster van's main row still goes with its evening row, and says so (DA-8).
- **A van picked for a row** merges the row into the van's blank row with the row's own shift, so the
  owner's path — a row without a van, «مسائي», then the van — ends as that van's evening row alone.
- **Two desks at once.** The save sends the whole day and deletes what it does not name, and a van's row
  may now sit in either of the van's two slots, so its key alone no longer says which row it is.
  `rebaseAtmDraft` follows a saved row by its id when another desk changed its shift; it keeps a crew
  another desk saved in the van's other slot beside this desk's row, instead of writing over it or
  leaving it out; it drops the id of a row another desk deleted; and a listed van always keeps a row.
  Two rows in one shift are then said on the screen (`VAN_SHIFT_TAKEN`), for the desk to settle.
- **The save's order.** A row may take a van slot another row of the same save leaves, or the two may
  exchange theirs. Written one by one, the first would meet the other in the unique index and be refused
  in words about another branch. `AtmVanSlots` (`crew-plan-checks.ts`) names the row in the way and the
  save moves it aside inside the transaction, on the day board and on the standing page. This is the
  only change on the server.

Excel prints one line for a van planned for the evening alone, and «الإجمالي» counts one row.

### 24.2 «تحميل الطاقم الثابت»

A day never saved shows the standing crew by itself, and still does (SC-8). A day once saved had no way
to it but by hand (G-38). The button is on the board, on every day still planned, saved or not:
beside «إضافة صف بدون سيارة» on the table (its words from 1360px, its icon below), and in words over the
cards.

- **It fills only a van with nothing on it** — a blank row, or no row — with that van's standing row or
  rows: crew, sector, line, time, type and colour. A van that holds anything, even a time alone, is left
  as it is and counted. A standing van that is not on the day joins it as an off-roster van (SC-11).
- **What the day does not allow is left off and said**, by the projection of §22.6: somebody away, a van
  in the workshop, another branch's row, an archived sector. So is somebody another row of this board
  already holds in that shift.
- **It is one operation on the draft.** «تراجع» takes it back whole, and nothing is written until «حفظ».
  A toast says how many vans were filled, how many were left as they were and how many things were not
  carried; those stay listed on the «الطاقم الثابت» mark until the day is saved, the load is taken back,
  or another day or branch opens.
- *Since §26 there are two to load, and one gives way to the other where no hand touched it (TW-4).*
- **Pressed again**, or on a day that already shows the standing crew, it changes nothing and says so.
- **There is no "off" press**, as cash transfer's button has: «تراجع» is it.

**The read.** `GET /atm/crew-board/standing?date=&branchId=` (`atmCrew.view`, the branch checked against
the caller's reach as the board's) answers `AtmCrewStandingDto`: the projection of that day, whether it
was saved or not, the vans it holds, and the people it names. It is a read apart, asked by the press: on
a saved day the board's own answer keeps `projection: null`, which every reader takes as "saved" (SC-9),
and an ordinary read of the board costs nothing more (K-13). The projection asks the other branches' rows
and not this board's; the draft is asked in the browser, which alone has it
(`apps/web/src/modules/atm/lib/atm-standing-load.ts`, `loadStandingIntoAtm`).

## 25. When the plan goes out to its crew: «وقت نزول التشغيلة» (S17)

**The owner, 2026-12-23:** «عاوز لما اعمل التشغيله يبقى فيه زرار فوق بحدد الوقت اللى المفروض التشغيلة
تروح فيه للقادة والاخصائيين عشان هتظهر عندهم فى الموبايل والوقت دا بختاره مره واحده واقدر اعدل عليه بس
ادام اخترت يفضل موجود».

Until now nobody on the crew saw the plan in the system: the board needs `atmCrew.view`, shows every
person's phone, and is a desk's screen.

### 25.1 The rules

| #   | Rule | Why |
| --- | --- | --- |
| RL-1 | **One time a branch**, on Cairo's clock, on the day before the plan's own or on the day itself. Kept until changed; it holds for every day of that branch. | «بختاره مره واحده … ادام اخترت يفضل موجود», «كل فرع لوحده». The day before is offered first: the board opens on tomorrow (DA-1). |
| RL-2 | **Whoever plans the branch's board sets it** (`atmCrew.plan` in reach). No new grant. | It is part of planning the day. |
| RL-3 | **A day goes out when its time has come and it is saved, whichever is later.** A day saved after its time goes out with its save. | A day never saved only *shows* the standing crew (SC-8, SC-9): no desk has said it is the plan. |
| RL-4 | **Its time came and it is not saved:** those who plan the branch are told, once, at the time or within a quarter of an hour of it (later than that the desk has seen the board), and the board's button says so. The crew are told nothing. | The other choice, sending the standing crew as it stands, was put to the owner and is not answered (G-42). |
| RL-5 | **Once out, a day stays out**, whatever becomes of the time after. | A plan somebody read on their phone must not vanish from it. |
| RL-6 | **After it went out, a save tells the people whose *own* row it changed**, and them alone: put on the plan, taken off it, or a new van, shift, sector, line, time, type or slot. | A colleague changed is no reason to wake somebody. The card shows the crew as it now stands. |
| RL-7 | **Before it goes out, its crew hear only that it is coming, and when.** Never that the reader is on it, nor that they are not. | The desk may still move them. |
| RL-8 | **A branch's first time does not send today's saved plan**, whatever its hour. It is shown to its crew from then, and nobody is told. | It is already being worked. |
| RL-9 | **A crew member's notice names the day and nothing else** (the planners' names the branch too). | A phone shows it while locked. |

### 25.2 On the board

One button, before every other mark: over the table's acts, and across the cards on a phone and a
tablet (`CrewReleaseControl.tsx`). It reads what the day stands at — «تحديد وقت النزول», «تنزل للطاقم اليوم
8:00 م», «فات وقت النزول: احفظ التشغيلة», «نزلت للطاقم …» — and opens the window that sets the time. The
window says what the time being chosen means for the day on the screen before it is saved, and holds
«إيقاف نزول التشغيلة». Somebody who only reads the board reads the same words, on no button. A past day
keeps the words of one that went out, and offers nothing to set.

### 25.3 «تشغيلتي»

A card on the home page (`/`), the one page every account has and opens on, so it needs no grant and
no menu entry (`MyCrewCard.tsx`): for each day, the shift and the time, the van as the board names it,
the sector and the line, the type, and who rides with the reader — the three seats and Fleet's driver,
by name. Today and tomorrow; and until 06:00 last night's «مسائي» rows. A day out without the reader says
«لست ضمن تشغيلة فرعك في هذا اليوم». It is nothing at all for whoever is of no ATM crew — the rule of
«القادة والأخصائيون» today (§21) with a role recorded, so a role left on file after HR moved its holder
away draws nothing — and for a branch that chose no time. Tapping the notice opens the page at it; with
the page already open, the notice itself asks for the plan again.

### 25.4 The server

- **The time** is the setting `atm.crewRelease` (`{ time, dayBefore }`, branch scope only, default none),
  written by `PUT /atm/crew-board/release` through the settings service, which audits the old and the
  new. The generic settings screen links to the board.
- **`releasedAt`** on the day head (`atm_crew_days`) is what "out" means, and the only thing that is: the
  crew read a day from its stamp and never by the clock. It is stamped once, audited, and never cleared
  (RL-5). So a time chosen by mistake and put right before the next minute showed nobody anything.
- **The task `atm.crewRelease`** runs every minute on the worker. It reads each branch's time afresh and
  asks `now ≥ due` of today's and tomorrow's day, so a time changed at noon is that evening's, and a
  worker that was down sends on its first minute back. Nothing is queued ahead: a queued notice could
  be neither moved nor taken back.
- **A save beside the task.** The stamp and the rows it sends are read in one transaction, on the head
  every save of the day moves. So a save is either in what goes out, or finds the day already out and
  tells the people it changed; nobody is told twice, and nobody taken off is left believing otherwise.
- **Told once.** The notices follow the stamp, and `crewToldAt` follows the last of them: a crash between
  leaves it empty, and the next minute tells the rest. The platform's key (person, branch, day, and once
  out the save's version) keeps whoever was told already from being told again. A person's failed notice
  stops nobody else's and never the day.
- **`GET /atm/my-crew`** takes no parameter: the employee is the login's own, read from the token. It
  answers their rows by name — no code, no phone, no id, no other van. A row on a day not out changes
  nothing in the answer (RL-7). It is on `ATM_CREW_ROUTES`, so an October employee is an October one there
  (CL-1).
- **The day's saved version is untouched** by the stamp, so an open draft is not stale when its day goes
  out; the branch's signal refreshes the boards that show it.

### 25.5 What it does not do

- **It cannot promise that a phone rings.** The card needs an account in use; the notice reaches a phone
  only where the person turned notifications on (on an iPhone, with ECMS on the Home Screen) and the
  server holds its push keys. Otherwise it is in the bell when they next open ECMS. No SMS or WhatsApp:
  each message costs, and it was not asked for.
- **G-42** — Its time came and the day is not saved: nothing goes to the crew (RL-4). Sending the standing
  crew instead is the owner's to ask for.
- Not built, not asked: a receipt that somebody read it, an answer from the crew, the plan of a day
  further than tomorrow, the driver's own card, cash transfer's plan (its captains have
  `/operations/my-day`).

## 26. Two standing crews, and who is not in the crew (S18)

**The owner, 2026-12-24**, with a picture of «الطاقم الثابت للصراف الآلي» and one of the options on «القادة
والأخصائيون»: «يبقى فى اتنين طقم ثابت مش واحد و برضو فى شاشة اليومى يبقى فيه تحميل طقم ثابت واحد او اتنين /
عاوز يبقى فيه اوبشن رابع انه ليس ضمن التشغيله».

### 26.1 The two standing crews

| #   | Rule | Why |
| --- | --- | --- |
| TW-1 | **A branch has two, «الطاقم الأول» and «الطاقم الثاني»**, no more and no fewer. Each is the whole of §22's page: every ATM van of the branch, every field, its own version and its own «حفظ». What was saved before is the first. | «اتنين طقم ثابت مش واحد». |
| TW-2 | **They are two plans, not one.** The same van and the same person may be in both. D6 (one row a shift) holds inside each. | Only one of them is on a day at a time; a clash between them is no clash. |
| TW-3 | **The first shows by itself** on a day never saved, as before (SC-8). The second is on no day until a desk loads it. | «يظهر لوحده زي الحركة» was asked of the standing crew as it was; two cannot both show. The first was the one, so nothing moved under anybody (G-43). |
| TW-4 | **Loading one takes the place of the other where no hand touched it.** A van that holds the other crew's rows, as the day showed them by itself, as a load put them there or as that day allows them now, gives them up. It is filled with the crew loaded, or left empty where that crew has nobody the day allows on it, or leaves the day when only the other crew had brought it there (SC-11). So a crew that is a part of the other — the same people on fewer vans — is loaded too. | A day never saved shows the first on every van. If a load filled empty vans only (§24.2), the second could be laid on none. |
| TW-5 | **What a hand planned stays** on its van, counted and said, as in §24.2: a time changed is enough, and so is a person taken off. Its people are left off the other vans of the crew loaded, and said. | §24.2's rule. |
| TW-6 | **A load never empties a day.** With nothing of the crew on the day after it — it is not set up, or the day refuses all of it — nothing changes, and why is said. What was listed of the other crew stays listed. | A press must not cost a plan. |

One press of «تراجع» takes a load back whole, and nothing is written until «حفظ».

**The standing page** (`/atm/standing-crew`, `?crew=second`): the two are tabs beside the title, and on the
cards beside «الفرع», where the board has its day. Going from one to the other with work unsaved asks first,
as another branch does. The line under the title says what the open one does. The page remembers the
branch and not the tab: it opens on the first. Excel's file and sheet say which crew they are.

**The board**: «تحميل الطاقم الثابت» is a press for each, «الأول» and «الثاني», beside its words — no list to
open. The mark names the crew on the screen: «الطاقم الثابت الأول» on a day never saved, «الثاني» once it is
loaded over it. On a saved day it names the crew loaded or, when a load changed nothing, the crew its lines
are about; a line of the other crew says so. What the day left off the first goes with the first, but for a
van a hand kept from it. A van both crews man alike is short of the same person whichever is loaded: that is
said once, of the crew on the screen.

**Two desks.** The second is loaded on a day never saved, and somebody saves the first crew's page before
«حفظ»: the board reads again, and nothing of the first comes into the draft, whether the branch had a first
crew before or that desk set it up just now. A day another desk saved meanwhile comes in as before (§10.7).

### 26.2 The server

- **`ordinal`** (`'first'` | `'second'`) is in the two reads and in the save: `GET /atm/standing-crew`,
  `POST /atm/standing-crew`, `GET /atm/crew-board/standing`. Without it, the first: a tab opened before the
  release reads and saves the crew it knew.
- **Stored** on a row and on a head as `'second'` or null, and null is the first. A row saved before has no
  such field, and the server's index holds a missing field and a null as one key. So no row was
  rewritten, and the rows an older server writes beside the new one, for the minute both run, are the
  first's.
- **Indexes.** `ux_vehicle_ordinal_slot` (`{ vehicleId, ordinal, vanSlot }`, partial on live rows) replaces
  `ux_vehicle_slot`; `ux_branch_ordinal` (`{ branchId, ordinal }`) replaces `ux_branch`. The boot drops the old
  two by name (`atm-indexes.ts`): kept, they would refuse the second crew's first row and head. Until it
  has, a save of the second is a 409 and writes nothing.
- **The save** reads, stamps and deletes the rows of its own crew. An id of the other crew's row is not on
  the page: 409 stale. The audit entry of a row names its crew.
- **A van Fleet moves** takes the rows of both with it (SC-4), each to the same crew there.
- **`GET /atm/crew-board/standing`** answers the crew asked for and, in `other`, the rows of the other one
  as that day allows them. By these the browser tells a van that crew filled from one a hand did (TW-4,
  `apps/web/src/modules/atm/lib/atm-standing-load.ts`). Both are read and cut in the one request, so they are of
  one moment. It keeps with the draft what the day or a load put on each van, so a van a load itself filled
  short of somebody is not taken for a hand's.
- **Rollback.** Revert and redeploy; no data step. But the release before this one does not know `ordinal`: its
  standing page reads the rows of both crews as one, shows one of them on each van slot, and its next save of a
  branch deletes the other unseen. If the rollback is to last, first set aside the rows and heads with
  `ordinal: 'second'`; the first crew's need nothing.

### 26.3 «ليس ضمن التشغيلة»

| #   | Rule | Why |
| --- | --- | --- |
| TW-7 | **A fourth option on «القادة والأخصائيون».** A press records it, audited, as a role is. The person stays on that page, counted apart, and another press brings them back. | Off the page, nobody could bring them back. |
| TW-8 | **It is no role: its person is not of the crew.** They are read as `inCrew: false`, and only where already seated (`crew-people.ts`, the one place that reads it). So what already holds for somebody HR moved out holds for them. They are in neither pool and on no slot's list. The saves refuse them newly placed (`NOT_CREW`), and so does every gesture of the board before the save. The standing crew leaves them off a day and says so. «تشغيلتي» is nothing for them, but for a seat they still hold (TW-9). | One rule in one place, and no list of screens to keep in step. |
| TW-9 | **A seat they already hold stays**, with the mark «ليس من طاقم الصراف الآلي في هذا الفرع», until a desk frees it. On a day that goes out they are told of it and read it on «تشغيلتي», as anybody on the plan is. | A role never edits a saved plan (§9.1, DA-14), and somebody the plan counts on must know it. |

It differs from «لم يُحدَّد بعد», which is a person nobody has looked at yet: that one keeps the notice
over the table, this one does not. When everybody of a branch is out, the board says that, with the way to
«القادة والأخصائيون» (`notInCrew` in both answers), and not that the branch has nobody with the job titles.

### 26.4 What it does not do

- **G-43** — An unsaved day shows the first crew, whatever the day (TW-3). Two crews that take turns, a
  day each or a week each, would want the day to choose by itself. The owner did not say so, and it is
  theirs to ask for.
- Not built, not asked: a third standing crew, a name of one's own for either, copying one into the other,
  the first and the second together on one day.

---

## 27. «اسم الشهرة»: what the desk calls a person (S19)

**The owner, 2026-12-30**, with a picture of «القادة والأخصائيون»: «عاوز اضيف بعد الاسم nice name اقدر اعمل سيرش به
فى التشغيلة او الصيانات او التغذية يعتبر فى الatm كله».

HR's name is four parts long, and nobody on the desk says it. The nickname is what they say, so it is what
they type to find somebody.

### 27.1 The rules

| #   | Rule | Why |
| --- | --- | --- |
| NN-1 | **One column on «القادة والأخصائيون», right after «الاسم».** Whoever may set a role in the branch (`atmCrew.plan`) has a box in every row; anybody else reads the nickname, or «—». | «بعد الاسم». The page that already lists every ATM person of the branch, whatever their role. |
| NN-2 | **Leaving the box saves it**, one person at a time, with a toast. Enter goes to the next person's box, so a branch is named by typing down the column; Escape puts back what is recorded; the same words again ask nothing of the server; an emptied box takes the nickname back. A refusal keeps what was typed, in red, through a search too, until it is saved or put back. | A press on the role saves at once too (DA-13), and a branch has tens of people to name in one sitting. |
| NN-3 | **Every search of a person on the ATM screens finds it**, beside the name and the code, folded as they are: this page; the board's and the standing page's two lists, the list a slot opens, the filter «قائد أو أخصائي», «تبديل», and their phone and tablet cards; and, on the maintenances and the feedings, open and done, the leader's column filter and the leader pickers. | «يعتبر فى الatm كله». |
| NN-4 | **It is shown where a person is picked** — after the code in the list a slot opens and in the phone's lists, after the name in the leader pickers and in the column filter, and on the person's card, which the board's and the standing page's chips open as they do for the code — **and nowhere else.** The chips themselves, the tables' cells, the statements, Excel, the notices and «تشغيلتي» say HR's name alone. | Whoever was found by a nickname must be seen to be the one; what is recorded and printed is the company's name. |
| NN-5 | **A maintenance and a feeding still record the leader's name as text.** Picking somebody by the nickname records the name, and so does typing the nickname whole and leaving the box, when nobody else is found by it. The column filter finds a row's leader by looking its name up in the leader list, so two people of one name show both nicknames there. | The row holds no employee id to look up, and a nickname written into it would be a second spelling of the same leader. |
| NN-6 | **Two people may share a nickname**, and a search then shows both. At most 60 characters; the spaces round it, the doubled ones and the invisible marks a paste brings go, so a box that looks empty is empty. | Two «أبو علي» on two vans is ordinary, and refusing the second would only lose it. |
| NN-7 | **It is no part of the role.** Somebody not set yet has one, and so does somebody «ليس ضمن التشغيلة»; writing it sets no role. It follows the person to another branch. | A role's row means that a role is recorded (§20), so a nickname in it would have made an unset person look set. |
| NN-8 | **Cash transfer has none.** Its crew carries no nickname, its searches find what they found, and their words are its own. | «ملكش دعوة به دلوقتى» (RT-cit). |

In the same work, from the same picture: «ليس ضمن التشغيلة» stood outside the frame of the four options. The
board's table squares every button in a cell, and the options now carry the mark that frees one
(`data-cell-control`, §10.4), so each is as wide as its words.

### 27.2 The server

- **`PUT /atm/crew-roles/:employeeId/nickname`** — `{ branchId, nickname }`, `nickname` a text or null. The role
  PUT's rules: the caller's plan grant in that branch, and a person this page lists there, else 422
  `ATM_CREW_PERSON_REFUSED` `NOT_CREW`. It answers the person. One already recorded as sent writes nothing.
- **`nickname`** (a text or null) is on the people of `GET /atm/crew-roles`, `GET /atm/crew-board` and
  `GET /atm/standing-crew`, read in one place for the three (`crew-people.ts`), and on
  `GET /atm/leaders/options`.
- **`atm_crew_nicknames`**: a row per employee, `ux_employee`; `branchId` is where it was set and decides nothing.
  Taken back, the row stays with a null, so its history does. The workforce reset clears it, as it does the
  roles. Its index is built at the boot; no row is there to rewrite. Two desks naming one person for the
  first time at the same moment are both answered: the insert that lost is made again, as an update.
- **Told and heard.** Audited as `atm.crewNickname`, then said again with the branch on that topic and, as a role
  is, on `atm.crewBoard`. The audit's own signal reaches organization-wide desks alone; the second is what
  makes a branch's desk read the leader list again. The browser reads this page, the board, the standing page
  and the leader list. Somebody who may open the maintenances and not the crew is not told: the four pages
  ask for the list every five minutes while they are in front of somebody.
- **Rollback.** Revert and redeploy; no data step. The collection is left as it is and nothing reads it.

### 27.3 In the browser

- One list of what a person is found by, `crewSearchTexts` (`operations/lib/crew-plan.ts`): the name, the code
  and, when they carry one, the nickname. A search for a person matches any one of them (`crewSearchFinds`: this
  page, the boards' lists and filter, the list a slot opens, the phone's lists of people). A search for a van —
  «تبديل», the phone and tablet cards and their swap sheet — matches them together with the row's own words.
  The cash-transfer board and standing crew use the same, and their people carry none; «كشف الأطقم» keeps its
  own search by name or code.
- The words of the shared searches change on the ATM screens alone, through `ATM_WORDS` (§10.4 P4), now five
  keys; the filter over the rows is the ATM body's own.
- The leader's column filter takes a note for each value: `columnFilters.note` on `DataTable`, `note` on
  `ColumnFilterSelect`, `searchText` on a `MultiSelect` option. All three are optional, and without them each is
  as it was. The four pages pass `useLeaderFilterNote` (`atm/lib/leader-nicknames.ts`). The nicknames are an answer
  of their own, so an open list is made again when they arrive (`loadKey` on `MultiSelect`).
- The two leader pickers take a nickname typed whole (`optionAliases` on `Combobox`), only when it is the one
  thing the list then holds: «علي» may be one person's nickname and a part of ten other names. The close's
  picker still commits, and finds, «name (code)».

### 27.4 What it does not do

- The leader list is the ticked departments' (§21, RT-17), not the ticked job titles'. A crew member
  outside those departments is not offered as a leader today, so the maintenances and the feedings
  know no nickname for them either.
- Not built, not asked: the nickname on the chips themselves or in Excel, on the control page's routes (their leader is
  typed freely), or on the employee's own file in HR.

---

## Appendix A. i18n keys (`apps/web/src/platform/localization/i18n.ts`, ar + en)

Each English string carries the meaning of its Arabic. The formal-Arabic guard
(`scripts/check-formal-arabic.mjs:50-58`) runs on all of them: none uses the colloquial verb prefixes
بي/هي/هت (present and future), the اتـ passive or the ما…ش negation. The preposition بـ («بحث بكود»,
«بلا فرع») is formal Arabic and is not what the guard looks for.

**Key notation.** A.1 gives keys relative to `operations.crewPlan.`; A.2–A.4 give them in full. In a
cell `a.b.c / d / e.f`, each part after a slash names a sibling key: it replaces as many trailing
segments of the first key as it has segments (`atm.crew.vehicles.title` / `subtitle` →
`atm.crew.vehicles.subtitle`; `atm.crew.roster.none` / `roster.link` → `atm.crew.roster.link`). The
values follow in the same order.

### A.1 CIT — `operations.crewPlan.*` and the error messages

S8's keys and words (one new, three changed, two new error messages) are in §16.4.

| Key | ar | en |
|---|---|---|
| `branch` | الفرع | Branch |
| `branchSelect` | اختر الفرع | Choose the branch |
| `branchChoose` (removed by §19, OB-3: no page waits for a choice) | اختر فرعًا لعرض تشغيلته. | Choose a branch to see its crew board. |
| `branchNone` | لا يصل حسابك إلى أي فرع في لوحة التشغيلة. | Your account reaches no branch on the crew board. |
| `cash.none` | لا توجد في هذا الفرع سيارة تشغيلها «نقل الأموال». يُحدَّد تشغيل كل سيارة في حقل «التشغيل» على شاشة السيارات في «الحركة». | This branch has no vehicle whose operation is cash transfer. Each vehicle's operation is set in its "Operation" field on the Fleet vehicles screen. |
| `cash.noneLink` / `cash.noneElsewhere` | فتح السيارات / يعدّله قسم الحركة. | Open vehicles / Fleet sets it. |
| `cash.saved` | {{count}} صف محفوظ على سيارة تشغيلها ليس «نقل الأموال». يُرجى تفريغه أو حذفه. | {{count}} saved row(s) on a vehicle that is not cash transfer. Clear or delete them. |
| `cash.tag` | ليست نقل أموال | Not cash transfer |
| `unattributed` | {{count}} صف بلا فرع في هذا اليوم يظهر هنا لأن صلاحيتك على مستوى الشركة؛ يُسجَّل في هذا الفرع عند حفظه. | {{count}} row(s) with no branch this day are shown because your access is company-wide; saving files them under this branch. |
| `unattributedTag` | بلا فرع | No branch |
| `standingNotInPool` | {{count}} من الطاقم الثابت ليسوا ضمن طاقم هذا الفرع، فلم يُحمَّلوا. | {{count}} standing-crew member(s) are not in this branch's crew and were not loaded. |
| `refused.vehicle.notCash` | السيارة {{code}} ليست من سيارات نقل الأموال. | Vehicle {{code}} is not a cash-transfer vehicle. |
| `refused.vehicle.otherBranch` | السيارة {{code}} تتبع فرعًا آخر. | Vehicle {{code}} belongs to another branch. |
| `refused.otherBranch` | {{name}} يتبع فرعًا آخر، ولا يُعيَّن على تشغيلة هذا الفرع. | {{name}} belongs to another branch and cannot be assigned on this branch's crew board. |
| `refused.atmCrew` | {{name}} يعمل في إدارة الصراف الآلي، ولا يُعيَّن على تشغيلة نقل الأموال. | {{name}} works in the ATM department and cannot be assigned on the cash-transfer crew board. |

**Changed by §20** (full key; §20.5; the code review of §18 had made it name the job titles, JT-4,
which §20 removed): «إدارات العمليات»'s hint says the departments' employees are listed on «كشف
الأطقم» whatever their job title, and only those marked «قائد» or «أخصائي» there are offered on the
board and the standing crew.

| Key | ar | en |
|---|---|---|
| `operations.crew.departments.hint` | يُدرَج موظفو هذه الإدارات في «كشف الأطقم» أيًّا كانت وظائفهم، ولا تعرض لوحة التشغيلة والطاقم الثابت منهم إلا مَن عُلِّم في الكشف «قائد» أو «أخصائي». تُختار كل إدارة مرة واحدة فتُحتسب في كل فرع توجد فيه، بما في ذلك الفرع الذي يضيفها لاحقًا، ومَن يُعيَّن في إدارة مختارة يُدرَج في الكشف تلقائيًا دون أن يضيفه أحد. | The employees of these departments are listed on the crew roster, whatever their job title; the crew board and the standing crew offer only those marked «Captain» or «Specialist» there. Each department is chosen once and counts in every branch that has it, including a branch that adds it later; someone hired into a chosen department is listed on the roster without anyone adding them. |

**Added by the code review of §20** (words in §20.5): `operations.crewPlan.drop.noRole`,
`drop.noRoleWhy`, `wrongSlot.over.noRole`, `swap.reason.noRole`, `vanNoRoleWho` (finding 3: no new
seat for somebody unmarked) and `wrongSlot.held.noRole` (finding 4: his held seat's own words).

`apps/web/src/shared/lib/errors.ts`, after `OPERATIONS_CREW_VEHICLE_IN_WORKSHOP` (en `:138`, ar `:295`):

| Code | ar | en |
|---|---|---|
| `OPERATIONS_CREW_VEHICLE_NOT_CASH` | السيارة ليست من سيارات نقل الأموال. | The vehicle is not a cash-transfer vehicle. |
| `OPERATIONS_CREW_VEHICLE_OTHER_BRANCH` | السيارة تتبع فرعًا آخر. | The vehicle belongs to another branch. |
| `OPERATIONS_CREW_MEMBER_NOT_OFFERED` | أحد الأشخاص لا يُعيَّن على تشغيلة هذا الفرع. | One of the people cannot be assigned on this branch's crew board. |
| `OPERATIONS_CREW_BRANCH_REQUIRED` | حدّث الصفحة واختر الفرع، ثم احفظ مرة أخرى. | Refresh the page, choose the branch, then save again. |

### A.2 ATM — navigation and overview

| Key | ar | en | Slice |
|---|---|---|---|
| `atm.nav.crewBoard` | لوحة تشغيلة الصراف الآلي | ATM crew board | S6 |
| `atm.cards.crewBoard` | أطقم سيارات الصراف الآلي لكل يوم: القائد والأخصائيان والقطاع والاتجاه، صباحًا ومساءً. | Each day's ATM van crews: leader, specialists, sector and direction, morning and evening. | S6 |
| `atm.nav.crewRoles` | القادة والأخصائيون | Leaders and specialists | S7 |
| `atm.cards.crewRoles` | تحديد من يعمل قائدًا ومن يعمل أخصائيًا في أطقم الصراف الآلي. | Set who leads and who is a specialist on the ATM crews. | S7 |
| `atm.nav.standingCrew` (*§22*) | الطاقم الثابت للصراف الآلي | ATM standing crew | S14.6 |
| `atm.cards.standingCrew` (*§22*) | طاقم كل سيارة صراف آلي المعتاد صباحًا ومساءً؛ تبدأ منه لوحة التشغيلة كل يوم لم تُحفظ تشغيلته. | Each ATM vehicle's usual morning and evening crew; the crew board starts every day not yet saved from it. | S14.6 |

No setting key is added, so `systemAdmin.settings.keys.*` gains nothing (§8.4).
The standing page's own keys, `atm.standingCrew.*` (S14.6), are §22.11's.

### A.3 ATM board — `atm.crew.*`

| Key | ar | en |
|---|---|---|
| `atm.crew.title` | لوحة تشغيلة الصراف الآلي | ATM crew board |
| `atm.crew.branch` / `branchSelect` / `branchChoose` (removed by §19, OB-3) / `branchNone` | الفرع / اختر الفرع / اختر فرعًا لعرض تشغيلته. / لا يصل حسابك إلى أي فرع في لوحة تشغيلة الصراف الآلي. | Branch / Choose the branch / Choose a branch to see its crew board. / Your account reaches no branch on the ATM crew board. |
| `atm.crew.columns.vehicle` / `leader` / `specialist1` / `specialist2` / `sector` / `direction` / `time` / `type` / `actions` / `shift` | السيارة / القائد / أخصائي 1 / أخصائي 2 / القطاع / الاتجاه / التوقيت / النوع / اللون / الوردية | Vehicle / Leader / Specialist 1 / Specialist 2 / Sector / Direction / Time / Type / Colour / Shift (`actions` reads «اللون» as CIT's `operations.crewPlan.columns.actions` does, `i18n.ts:13481`) |
| `atm.crew.shift.morning` / `evening` / `both` | صباحي / مسائي / صباحي ومسائي | Morning / Evening / Morning and evening |
| `atm.crew.shift.window.morning` / `evening` | من 06:00 إلى 16:00 / من 16:00 إلى 06:00 من اليوم التالي | From 06:00 to 16:00 / From 16:00 to 06:00 the next day |
| `atm.crew.shift.change` | تغيير الوردية | Change the shift |
| `atm.crew.shift.eveningExists` | احذف الصف المسائي أولًا لجعل الصف صباحيًا ومسائيًا | Delete the evening row first to make this row morning and evening |
| `atm.crew.shift.personClash` | {{name}} معيَّن على صف آخر في الوردية نفسها — أخرجه منه أولًا | {{name}} is on another row in the same shift — take them off it first |
| `atm.crew.row.addEvening` / `removeEvening` / `removeBoth` | إضافة صف مسائي — {{van}} / حذف الصف المسائي / حذف الصف وصفه المسائي | Add an evening row — {{van}} / Delete the evening row / Delete the row and its evening row |
| `atm.crew.sector.choose` / `none` / `archived` | اختر القطاع / بدون قطاع / {{name}} (موقوف) | Choose the sector / No sector / {{name}} (archived) |
| `atm.crew.sector.empty` | لا توجد قطاعات بعد — تُضاف من «البيانات المرجعية» ← «القطاعات» | No sectors yet — add them on Reference data → Sectors |
| `atm.crew.vehicles.title` / `subtitle` / `none` / `search` | سيارات الصراف الآلي / سيارات الفرع التي لا طاقم عليها في هذه الوردية / لا توجد سيارة صراف آلي أخرى متاحة في هذا الفرع / بحث بكود السيارة أو لوحتها | ATM vehicles / The branch's vehicles with no crew in this shift / No other ATM vehicle is free in this branch / Search by vehicle code or plate |
| `atm.crew.vehicles.notAtm` | لم تعد سيارة صراف آلي في هذا الفرع | No longer an ATM vehicle of this branch |
| `atm.crew.noVans` | لا توجد سيارات صراف آلي في هذا الفرع. يُحدَّد ذلك في «الحركة» من حقل «التشغيل» لكل سيارة. | This branch has no ATM vehicles. This is set in Fleet, in each vehicle's "Operation" field. |
| `atm.crew.people.notCrew` | ليس من طاقم الصراف الآلي في هذا الفرع | Not ATM crew in this branch |
| `atm.crew.roster.none` / `roster.link` | لا توجد إدارة لطاقم الصراف الآلي: لم تُحدَّد إدارة في «موظفو الصراف الآلي — قائمة القائد» على «إعدادات الصراف الآلي»، ولا توجد إدارة باسم «الصراف الآلي». / إعدادات الصراف الآلي | There is no ATM crew department: none is ticked in "ATM employees — the leader list" on ATM settings, and no department is named for ATM. / ATM settings |
| `atm.crew.roster.emptyBranch` | لا يوجد في هذا الفرع موظفون في الإدارات المحددة في «موظفو الصراف الآلي — قائمة القائد» على «إعدادات الصراف الآلي». حدِّد هناك إدارة الصراف الآلي في هذا الفرع. | This branch has no employees in the departments ticked in "ATM employees — the leader list" on ATM settings. Tick this branch's ATM department there. |
| `atm.crew.pools.emptyLeaders` / `emptySpecialists` | لا يوجد قادة — يُحدَّدون في «القادة والأخصائيون» / لا يوجد أخصائيون في طاقم الفرع | No leaders — they are set on Leaders and specialists / No specialists in the branch's crew |
| `atm.crew.viewOnly` | لا تملك صلاحية تخطيط هذه اللوحة في هذا الفرع — العرض فقط | You do not have permission to plan this board in this branch — view only |
| `atm.crew.placedTwice` | {{morning}} صباحي · {{evening}} مسائي | {{morning}} morning · {{evening}} evening |
| `atm.crew.short.leader` | لا يوجد قائد بعد | No leader yet |
| `atm.crew.undo.kind.addEvening` / `removeEvening` / `shift` / `sector` | إضافة صف مسائي للسيارة {{row}} / حذف الصف المسائي للسيارة {{row}} / تغيير وردية الصف {{row}} / تغيير قطاع الصف {{row}} | Add an evening row for vehicle {{row}} / Delete the evening row of vehicle {{row}} / Change the shift of row {{row}} / Change the sector of row {{row}} |
| `atm.crew.saved` | تم حفظ تشغيلة الصراف الآلي ({{count}}) | ATM crew plan saved ({{count}}) |
| `atm.crew.error.ATM_CREW_PLAN_STALE` | تغيّرت اللوحة في أثناء عملك: حفظها مكتب آخر، أو تغيّر ربط الفروع. عُرضت تغييراتها مع تغييراتك؛ راجعها ثم احفظ مرة أخرى. | The board changed while you worked: another desk saved it, or the branch links changed. Its changes are now shown with yours; review them, then save again. |
| `atm.crew.error.ATM_CREW_DAY_IN_PAST` | هذا يوم مضى — لوحته للعرض فقط | This day has passed — its board is view only |
| `atm.crew.error.ATM_CREW_VEHICLE_TAKEN` | السيارة {{code}} معيَّنة في الوردية نفسها في فرع آخر | Vehicle {{code}} is assigned in the same shift in another branch |
| `atm.crew.error.ATM_CREW_PERSON_TAKEN` | {{name}} معيَّن في الوردية نفسها في فرع آخر | {{name}} is assigned in the same shift in another branch |
| `atm.crew.error.ATM_CREW_UNKNOWN_SECTOR` / `atm.crew.error.ATM_CREW_UNKNOWN_SHIFT_TYPE` | القطاع المختار موقوف — اختر قطاعًا آخر / النوع المختار موقوف — اختر نوعًا آخر | The chosen sector is archived — choose another / The chosen type is archived — choose another |
| `atm.crew.error.ATM_CREW_VEHICLE_REFUSED` / `atm.crew.error.ATM_CREW_PERSON_REFUSED` | تعذَّر الحفظ: راجع الصف المحدَّد / تعذَّر الحفظ: راجع الصف المحدَّد | Could not save: check the marked row / Could not save: check the marked row |
| `atm.crew.refusal.vehicle.NOT_ACTIVE` / `NOT_ATM` / `OTHER_BRANCH` / `IN_WORKSHOP` | السيارة {{code}} ليست نشطة في «الحركة» / السيارة {{code}} ليست سيارة صراف آلي في «الحركة» / السيارة {{code}} تابعة لفرع آخر / السيارة {{code}} في الصيانة في هذا اليوم | Vehicle {{code}} is not active in Fleet / Vehicle {{code}} is not an ATM vehicle in Fleet / Vehicle {{code}} belongs to another branch / Vehicle {{code}} is in the workshop on this day |
| `atm.crew.refusal.person.NOT_CREW` / `EXITED` / `ABSENT` / `ON_LEAVE` / `WRONG_SLOT` | {{name}} ليس من طاقم الصراف الآلي في هذا الفرع / {{name}} لم يعد يعمل في الشركة / {{name}} غائب في هذا اليوم / {{name}} في إجازة في هذا اليوم / {{name}} قائد، فلا يوضع في خانة الأخصائي | {{name}} is not ATM crew in this branch / {{name}} no longer works for the company / {{name}} is absent on this day / {{name}} is on leave on this day / {{name}} is a leader and cannot take a specialist's slot |
| `atm.crew.refusal.plan.VAN_SHIFT_TAKEN` / `PERSON_SHIFT_TAKEN` | للسيارة صف آخر في الوردية نفسها / {{name}} على صفين في الوردية نفسها | The vehicle has another row in the same shift / {{name}} is on two rows in the same shift |
| `atm.crew.refusal.plan.DUPLICATE_ROW_ID` | الصف نفسه مذكور مرتين — حدّث الصفحة ثم احفظ | The same row is listed twice — refresh the page, then save |
| `atm.crew.refusal.plan.SAME_PERSON_IN_ROW` | {{name}} في خانتين من الصف نفسه | {{name}} is in two slots of the same row |
| `atm.crew.refusal.plan.UNKNOWN_ROW` | الصف لم يعد في لوحة هذا الفرع — حدّث الصفحة | The row is no longer on this branch's board — refresh the page |
| `atm.crew.refusal.plan.TOO_SMALL` | يجب أن يحتوي الاتجاه على حرف أو رقم واحد على الأقل | A direction must contain at least one letter or digit |
| `atm.crew.refusal.plan.TOO_BIG` | الاتجاه المكتوب يدويًا 80 حرفًا على الأكثر | A direction typed by hand is at most 80 characters |
| `atm.crew.refusal.OUT_OF_REACH` | هذا الفرع خارج صلاحيتك — حدّث الصفحة واختر فرعًا | This branch is outside your access — refresh the page and choose a branch |
| `atm.crew.fileStem` | atm-crew-board | atm-crew-board |
| `atm.crew.standing.*` (*§22, S14.5*): `mark`, `markHint`, `markHintPast`, `leftOff`, `leftOffTitle`, `leftOffLine`, `why.sector`, `why.type`, `why.workshopSeat`, `keepHint` | §22.11 | §22.11 |
| `atm.crew.error.ATM_STANDING_CREW_STALE` (*§22, S14.6*) | §22.7.4 | §22.7.4 |
| `operations.crewPlan.swap.reason.archivedSector` / `archivedSectorPair` (code review 2026-12-02; the swap window's own namespace, beside `archivedType` / `archivedPair`; only the ATM board's `fieldMayGo` produces them) | قطاع موقوف — لا يُعطى لسيارة أخرى / قطاع {{row}} موقوف ويبقى عليها — فلا يُبادَل القطاعان | an archived sector — it is not given to another vehicle / the sector on {{row}} is archived and stays there — so the two sectors are not exchanged |

`ATM_WORDS` (P4) — the shared pieces' keys in ATM's words, asked through `scopedKey` at the call sites
of §10.4: `operations.crewPlan.columns.captain` («قائد الطاقم», `i18n.ts:31252`) →
`atm.crew.columns.leader`; `operations.crewPlan.pools.empty.captains` («لا يوجد أحد مُعلَّم «قائد»»,
`:31357`) → `atm.crew.pools.emptyLeaders`; `operations.crewPlan.pools.empty.specialists` («لا يوجد
أخصائيون في الكشف», `:31358`) → `atm.crew.pools.emptySpecialists`; `operations.crewPlan.viewOnly` →
`atm.crew.viewOnly`. S5 adds these four target keys; S6 adds the rest of A.3. *Since §27 a fifth:*
`operations.crewPlan.pools.search` → `atm.crew.pools.search`.

The shared keys the ATM page shows unchanged, because none names CIT's captain, its roster or its
permission: `operations.crewPlan.columns.specialist1` / `.specialist2` («أخصائي 1» / «أخصائي 2»),
`operations.crewPlan.card.seat` («في التشغيلة»), `operations.crewPlan.placeHere` («ضع هنا»),
`operations.crewPlan.picker.free` («متاح») and `.picker.section.*`, `operations.crewPlan.pools.noMatch`,
and the away words — `operations.crewPlan.away.*`, `.drop.absent` / `.drop.onLeave` («غائب»,
«إجازة», «غائب في هذا اليوم» …). A wrong-slot drop is titled `operations.crewPlan.drop.notSpecialist`
(«لا يُعيَّن قائد في خانة أخصائي») and explained by ATM's `atm.crew.refusal.person.WRONG_SLOT`, never by
CIT's `.drop.notSpecialistWhy`, which names CIT's «قائد وأخصائي معًا» (§10.10). The ⚠ tip joins `atm.crew.short.leader` with CIT's
`operations.crewPlan.short.specialists1` / `.specialists2` («ينقصها أخصائي» / «ينقصها أخصائيان») by
« · », as CIT's `shortText` does (`CrewBoardPage.tsx:1512-1525`).

### A.4 Roles screen (S7), the card's changed words (S7), catalog (S1)

*Since §21 (§21.7): `atm.crewRoles.role.*` and `saved.*` gain `reserve`; `counts` and `rule` change,
and so do the card's hint and its System settings description below — §21.7 holds their new words.*

| Key | ar | en |
|---|---|---|
| `atm.crewRoles.title` | القادة والأخصائيون | Leaders and specialists |
| `atm.crewRoles.columns.code` / `name` / `jobTitle` / `role` | الكود / الاسم / الوظيفة / الدور | Code / Name / Job title / Role |
| `atm.crewRoles.columns.nickname` (*since §27*) | اسم الشهرة | Nickname |
| `atm.crewRoles.nickname.saved` / `cleared` / `failed` (*since §27*) | تم حفظ اسم الشهرة / تم حذف اسم الشهرة, with «name — nickname» or the name on the second line / تعذَّر حفظ اسم الشهرة: {{name}} | Nickname saved / Nickname removed / Could not save the nickname of {{name}} |
| `atm.crewRoles.columns.serial` (as built, S7: the «م» column of §10.13, §10.17) | م | No. |
| `atm.crewRoles.role.leader` / `specialist` | قائد / أخصائي | Leader / Specialist |
| `atm.crewRoles.unset` (§18 changed it to حسب الوظيفة / By job title; §20 restored it) | لم يُحدَّد بعد | Not set yet |
| `atm.crewRoles.search` (*§27 changed it; before: بحث بالاسم أو الكود / Search by name or code*) | بحث بالاسم أو الشهرة أو الكود | Name, nickname or code |
| `atm.crew.pools.search`, `atm.crew.filter.person`, `atm.crew.filter.personHint` (*since §27*) | اسم أو شهرة أو كود / قائد أو أخصائي — الاسم أو اسم الشهرة أو الكود / اسم أو شهرة أو كود | Name, nickname or code / Leader or specialist — name, nickname or code / Name, nickname or code |
| `atm.crewRoles.counts` (§18 changed it; §20 restored it) | القادة {{leaders}} · الأخصائيون {{specialists}} · لم يُحدَّد {{unset}} | Leaders {{leaders}} · Specialists {{specialists}} · Not set {{unset}} |
| `atm.crewRoles.rule` | القائد يوضع في خانة القائد فقط، والأخصائي في أي خانة | A leader takes the leader's slot only; a specialist takes any slot |
| `atm.crewRoles.saved.leader` / `saved.specialist` | تم: {{name}} قائدًا / تم: {{name}} أخصائيًا | Done: {{name}} is a leader / Done: {{name}} is a specialist |
| `atm.crewRoles.failed` | تعذَّر حفظ دور {{name}} | Could not save the role of {{name}} |
| `atm.crewRoles.empty` / `noMatch` | لا يوجد موظفون في طاقم الصراف الآلي لهذا الفرع / لا توجد نتائج لـ «{{term}}» | No employees in this branch's ATM crew / No results for "{{term}}" |
| `operations.catalogs.tab.sectors` | القطاعات | Sectors |
| `operations.catalogs.sector.add` / `edit` / `empty` / `name` / `nameEn` / `nameTaken` | إضافة قطاع / تعديل قطاع / لا توجد قطاعات بعد / الاسم (عربي) / الاسم (إنجليزي) / يوجد قطاع آخر بهذا الاسم. | Add a sector / Edit the sector / No sectors yet / Name (Arabic) / Name (English) / Another sector has this name. |
| `operations.catalogs.sector.dragToOrder` / `moveUp` / `moveDown` / `orderSaved` | اسحب الصف لتغيير ترتيبه / نقل لأعلى / نقل لأسفل / تم حفظ الترتيب | Drag the row to change its order / Move up / Move down / The order was saved |
| `operations.catalogs.sector.orderHint` | اسحب الصفوف بالترتيب الذي تعرض به لوحة تشغيلة الصراف الآلي القطاعات. | Drag the rows into the order in which the ATM crew board lists the sectors. |
| `operations.catalogs.sector.archive` / `restore` | إيقاف / تفعيل | Archive / Restore |
| `operations.catalogs.sector.archived` | تم إيقاف القطاع — تحتفظ به الصفوف التي تحمله، ولا يُختار لصف جديد. | The sector was archived — the rows that hold it keep it, and it is not offered for a new row. |
| `operations.catalogs.sector.restored` | تم تفعيل القطاع — يُعرض في لوحة تشغيلة الصراف الآلي من جديد. | The sector was restored — the ATM crew board offers it again. |

**Two existing values change (S7)**, because the card's ticks now choose the ATM board's people too
(R-5, §8.4); every other `atm.settings.leaders.*` key and the card keep their words
(`i18n.ts:16478-16509` en, `:34163-34193` ar):

| Key | ar (new value) | en (new value) |
|---|---|---|
| `atm.settings.leaders.hint` (`:16479-16480`, `:34164-34165`; changed by the code review of §18 to name the job titles, then **by §20**, §20.5: «… ويُدرَجون في «القادة والأخصائيون»، كلٌّ في فرعه، ولا تعرض لوحة تشغيلة الصراف الآلي منهم إلا مَن حُدِّد هناك قائدًا أو أخصائيًا.») | يظهر موظفو الإدارات المحددة هنا في قائمة القائد عند إغلاق الصيانة وعند تعديل التغذية أو الصيانة، وقادةً وأخصائيين في لوحة تشغيلة الصراف الآلي وفي «القادة والأخصائيون»، كلٌّ في فرعه. | The employees of the departments ticked here are offered as the leader when maintenance is closed and when a replenishment or a maintenance is edited, and as leaders and specialists on the ATM crew board and on Leaders and specialists, each in their branch. |
| `systemAdmin.settings.descriptions.atm.maintenanceLeaderDepartmentIds` (`:12154-12155`, `:29991-29992`; changed with §19 to name the job titles, then **by §20**, §20.5: «… ويُدرَجون في «القادة والأخصائيون»، ولا تعرض لوحة تشغيلة الصراف الآلي منهم إلا مَن حُدِّد هناك قائدًا أو أخصائيًا. …») | يظهر موظفو هذه الإدارات في قائمة القائد عند إغلاق الصيانة وعند تعديل التغذية أو الصيانة، وفي لوحة تشغيلة الصراف الآلي. إذا لم تُحدَّد أي إدارة، تُستخدم إدارة الصراف الآلي باسمها. | Employees of these departments are offered as the leader when maintenance is closed and when a replenishment or maintenance is edited, and on the ATM crew board. When none is chosen, the department named ATM is used. |

English for the catalog uses "Sector / Sectors", never "Zone", which the ATM map uses for its polygons
(D-M1; R-13).

---

## Appendix B. Code bodies

### B.1 `cashCrewPlansInBranch` — `apps/api/src/modules/operations/crew/crew-branch.ts`

```ts
import { keyReachesBranch, reachOfKey, type AuthContext } from '../../../shared/types';

const PLAN_KEY = 'operationsCrew.plan';

/**
 * CIT's plan rule (docs/12-planning/atm-crew-board.md R-2). Operations' own, because only CIT needs it:
 * before this work every `operationsCrew.plan` holder planned the whole company (X-3). The shared write
 * rule (`keyReachesBranch`; shared/base/branch-scope.ts:4-8) is unchanged. For this key only, a
 * delegated department copy plans the branch it sits in, and a finer grant with no reach list plans its
 * holder's home branch (the clause of ATM's `manageActsInBranch`, atm/shared/atm-context.ts:157-169).
 */
export const cashCrewPlansInBranch = (ctx: AuthContext, branchId: string): boolean => {
  const scope = ctx.permissions[PLAN_KEY];
  if (scope === undefined) return false;
  if (keyReachesBranch(ctx, PLAN_KEY, branchId)) return true;
  const reach = reachOfKey(ctx, PLAN_KEY);
  if (reach.departments.some((copy) => copy.branchId === branchId)) return true;
  return (
    (scope === 'department' || scope === 'section' || scope === 'own') &&
    reach.branchIds.length === 0 &&
    reach.departments.length === 0 &&
    ctx.branchId !== null &&
    branchId === ctx.branchId
  );
};
```

`keyReachesBranch(ctx, permissionKey, branchId): boolean` and `reachOfKey(ctx, permissionKey):
UnitReach` (`{ branchIds: string[]; departments: { id; branchId }[] }`) are `shared/types/index.ts:205-209`
and `:145-146` (`UnitReach`, `:22-35`). ATM's plan rule is `keyReachesBranch(ctx, 'atmCrew.plan', b)`
itself; it has no body of its own.

### B.2 `branchChoices` — `apps/api/src/shared/base/branch-scope.ts`

**Since §19** (OB-1): the top bar's branch when offered, else the caller's own HR branch when
offered, else the first readable branch in the order given, else none. The body built first followed
`resolveWorkBranch`'s order with no home step (re-run Z3, §3.2: the top bar's branch, else the only
one, else none); the owner's request of §19.1 superseded it. The comment's middle paragraphs are
abridged here:

```ts
/**
 * What a one-branch page offers: the readable branches, each with whether the page's own plan rule
 * passes there, and where the page opens — the top bar's branch when offered, else the caller's own
 * HR branch (`ctx.branchId`) when offered, else the FIRST offered branch in the order given, else
 * none (nothing offered). … It supersedes re-run Z3; `resolveWorkBranch` above is not changed by it.
 */
export const branchChoices = (
  ctx: AuthContext,
  readable: readonly string[],
  canPlan: (branchId: string) => boolean,
): { branches: { id: string; canPlan: boolean }[]; defaultBranchId: string | null } => {
  const offered = (branchId: string | null | undefined): branchId is string =>
    branchId !== null && branchId !== undefined && readable.includes(branchId);
  const active = ctx.activeBranchId;
  const home = ctx.branchId;
  const defaultBranchId = offered(active) ? active : offered(home) ? home : (readable[0] ?? null);
  return { branches: readable.map((id) => ({ id, canPlan: canPlan(id) })), defaultBranchId };
};
```

### B.3 `cashOperationIds` — `apps/api/src/modules/operations/crew/cash-vans.ts`

`ORG_SUBJECT` is a private constant in each service, not an export (`crew/crew.service.ts:127`,
`crew/crew-requirements.service.ts:128`, `standing-crew/standing-crew.service.ts:68`), so this file
declares its own:

```ts
import { OperationsSettingKeys } from '@ecms/contracts';
import { settingsService } from '../../../platform/settings';
import { fleetOperationIdsOfKind } from '../fleet-boundary';

/** Organization scope, as every crew read of a setting (crew.service.ts:127). */
const ORG_SUBJECT = { userId: null, branchId: null };

/** D3 — the setting when it names anything; else Fleet's own classification. */
export const cashOperationIds = async (): Promise<ReadonlySet<string>> => {
  const configured = await settingsService.resolve<string[]>(
    OperationsSettingKeys.CashTransferOperationIds, ORG_SUBJECT);
  return new Set(configured.length > 0 ? configured : await fleetOperationIdsOfKind('cash'));
};
export const isCashVan = (ids: ReadonlySet<string>, operationId: string | null): boolean =>
  operationId !== null && ids.has(operationId);
```

### B.4 `crewReadableBranches` — `apps/api/src/modules/operations/crew/crew-branch.ts`

Every path, `own` included, is filtered through the active branches, so `getCrewContext` can name
every branch it offers (`crewActiveBranches()`, §7.3):

```ts
export const crewReadableBranches = async (ctx: AuthContext): Promise<string[]> => {
  const s = scopeSelector(ctx, 'operationsCrew.view');      // organization + top bar → that branch
  const all = (await crewActiveBranches()).map((b) => b.id);
  if (s.scope === 'own') return all.filter((id) => id === ctx.branchId);   // X-3: home, if active
  const covered = branchScopeBranches(s);                   // branch/department/section → reach or home
  return covered === 'all' ? all : all.filter((id) => covered.includes(id));
};
```

### B.5 The pure ATM rules — `packages/contracts/src/modules/atm-crew.ts`

```ts
import { z } from 'zod';
import { isYmd } from '../common/index.js';   // cairo-date.ts:89, re-exported by common/index.ts:4

export const CrewDate = z.string().refine(isYmd, { message: 'must be a real YYYY-MM-DD date' });
export const atmCrewRoleOf = (recorded: AtmCrewRole | null | undefined): AtmCrewRole => recorded ?? 'specialist';
export const atmCrewSlotFits = (role: AtmCrewRole, slot: AtmCrewSlot): boolean =>
  slot === 'leader' || role === 'specialist';
export const atmShiftCovers = (shift: AtmCrewShift): readonly ('morning' | 'evening')[] =>
  shift === 'both' ? ['morning', 'evening'] : [shift];
export const atmShiftsClash = (a: AtmCrewShift, b: AtmCrewShift): boolean =>
  atmShiftCovers(a).some((s) => atmShiftCovers(b).includes(s));
export const atmVanSlotOf = (shift: AtmCrewShift): AtmCrewVanSlot => (shift === 'evening' ? 'evening' : 'main');

export type AtmCrewPlanIssueCode =
  | 'DUPLICATE_ROW_ID' | 'SAME_PERSON_IN_ROW' | 'VAN_SHIFT_TAKEN' | 'PERSON_SHIFT_TAKEN';
export interface AtmCrewPlanIssue { path: ['rows', number, string]; code: AtmCrewPlanIssueCode }
const SLOT_FIELDS = ['leaderEmployeeId', 'specialist1EmployeeId', 'specialist2EmployeeId'] as const;

/** §8.1 — every issue, in the table's order; a clash names the LATER row (or slot). Ids are
 *  compared lowercased, as the server stores them (code review 2026-12-02). */
export const atmCrewPlanIssues = (rows: readonly SaveAtmCrewRow[]): AtmCrewPlanIssue[] => {
  const issues: AtmCrewPlanIssue[] = [];
  const add = (i: number, field: string, code: AtmCrewPlanIssueCode): void => {
    issues.push({ path: ['rows', i, field], code });
  };
  const same = (id: string | null): string | null => (id === null ? null : id.toLowerCase());
  const ids = new Set<string>();
  rows.forEach((row, i) => {
    if (row.id === undefined) return;
    const id = row.id.toLowerCase();
    if (ids.has(id)) add(i, 'id', 'DUPLICATE_ROW_ID');
    ids.add(id);
  });
  rows.forEach((row, i) => {
    const inRow = new Set<string>();
    for (const field of SLOT_FIELDS) {
      const person = same(row[field]);
      if (person === null) continue;
      if (inRow.has(person)) add(i, field, 'SAME_PERSON_IN_ROW');
      inRow.add(person);
    }
  });
  rows.forEach((row, i) => {
    const van = same(row.vehicleId);
    if (van === null) return;
    const earlier = rows.slice(0, i);
    if (earlier.some((r) => same(r.vehicleId) === van && atmShiftsClash(r.shift, row.shift))) {
      add(i, 'shift', 'VAN_SHIFT_TAKEN');
    }
  });
  rows.forEach((row, i) => {
    const earlier = rows.slice(0, i).filter((r) => atmShiftsClash(r.shift, row.shift));
    for (const field of SLOT_FIELDS) {
      const person = same(row[field]);
      if (person !== null && earlier.some((r) => SLOT_FIELDS.some((f) => same(r[f]) === person))) {
        add(i, field, 'PERSON_SHIFT_TAKEN');
      }
    }
  });
  return issues;
};

/**
 * The plan schema's `superRefine`. The validation edge reports a custom issue's code as `CUSTOM`
 * (apps/api/src/infrastructure/http/validate.ts:18-23), so the plan code travels in `message` — ATM's
 * convention (apps/web/src/modules/atm/lib/map-errors.ts:4-7); the field is `body.` + the path.
 */
export const atmCrewPlanIssuesToZod = (
  body: { rows: readonly SaveAtmCrewRow[] },
  ctx: z.RefinementCtx,
): void => {
  for (const issue of atmCrewPlanIssues(body.rows)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: issue.path, message: issue.code });
  }
};
```

The van rule is `atmShiftsClash` between two rows of one van: morning–morning, evening–evening,
both–morning and both–evening clash; morning–evening does not (D6). The person rule is the same test
between rows sharing a person, so morning and evening may repeat a person (Q-shifts).

### B.6 `atmCrewReadableBranches` — `apps/api/src/modules/atm/crew/crew-branch.ts`

```ts
export const atmCrewReadableBranches = async (ctx: AuthContext): Promise<string[]> => {
  const covered = branchScopeBranches(scopeSelector(ctx, 'atmCrew.view'));   // `own` → [] (R-2)
  const [all, links] = await Promise.all([branchService.options(), loadAtmBranchLinks()]);
  const ids = covered === 'all' ? all.map((b) => b.id) : covered;
  const filed = new Set(ids.map((id) => linkedBranchOf(links, id)));   // a linked source is its target
  return all.map((b) => b.id).filter((id) => filed.has(id));
};
```

### B.7 `EVENING_ROW` — removed (2026-12-08)

The hatched night tone of an evening row was removed with DA-10's revision: every row wears only the
colour picked on it, or none, and an evening row is told by its ☾ chip and its place under its van's
main row (`atm/components/crew/atm-crew-look.ts` keeps `SHIFT_CHIP_TONE`).

---

## Appendix C. Existing specs each slice edits

Each row names the existing specs a slice **edits**, and, separately, the existing specs it must
leave green **unedited by this commit**. New spec files are in the slice lists (§15) and in §12.

### C.0 Contracts

| Slice | Edits | Unedited by this commit, and green |
|---|---|---|
| S0 | — | `packages/contracts/src/modules/operations.spec.ts`, `packages/contracts/src/modules/operations-vehicle-codes.spec.ts` (the moved functions keep their specs in the API, C.1 row S0) |
| S1 | `packages/contracts/src/modules/operations-crew-plan.spec.ts`: a sector block after the shift-type catalog's (`:38-71`, §12.1) | the rest of that spec |
| S2 | `packages/contracts/src/modules/operations-crew-plan.spec.ts:35-36`: the `plan` helper sends `branchId`, as the page does | the rest of that spec; `packages/contracts/src/modules/operations.spec.ts` |
| S4 | — | `packages/contracts/src/modules/atm.spec.ts`; `packages/contracts/src/modules/atm-settings.spec.ts` (its 17-collection move pin, `:356-357`, stays: G-21) |
| S14.1 (*§22*) | — (its cases are a new file, `atm-standing-crew.spec.ts`) | `packages/contracts/src/modules/atm-crew.spec.ts`; `packages/contracts/src/modules/atm-settings.spec.ts` (`ATM_BRANCH_MOVE_COLLECTIONS` unchanged, SC-23) |

### C.1 API

| Slice | Edits | Unedited by this commit, and green |
|---|---|---|
| S0 | — | `apps/api/src/modules/atm/leaders/leader-list.spec.ts`, `apps/api/src/modules/operations/crew/attendance-bucket.spec.ts` (through the re-exports); `apps/api/tests/integration/operations-crew-plan.spec.ts`, `apps/api/tests/integration/operations-crew-round32.spec.ts` (through the wrappers and the moved uncoded-car helpers); `apps/api/src/shared/base/branch-scope.spec.ts`; `manageActsInBranch` is not changed |
| S1 | `apps/api/src/modules/operations/operations.module.spec.ts` (`:1-7, 48-79`: route prefixes 13 → 14, collections 13 → 14, the header line) | every crew spec; `apps/api/src/platform/realtime/realtime-registry.spec.ts` (it derives the topics from the source's literal `{ moduleId, entityType }` pairs and pins `EXPECTED_DYNAMIC_SITES = 16`, `:65, 76-115`; the sector audit is a literal pair, §11.3) |
| S2 | **`apps/api/tests/integration/operations-crew-plan.spec.ts`:** the `save()` helper (`:259-263`) sends the fixture branch; every van its `mkVehicle(code)` (`:224`) creates gets the spec's **fixture cash operation** — one Fleet `operation` catalog item «نقل أموال», created in the spec's `beforeAll` and passed as `operationId`; assertions on the POST answer read the branched board. **Round 24** (`:2146-2197`) narrows the cash setting to its own R24 item (`setCashOperations([operationId])`, `:2179`), so after S2 its van-placing saves (`:2245-2535`, e.g. `:2357`, `:2376`, `:2400`, `:2439`) would answer `NOT_CASH` before the check each is written for (7e runs before the active and workshop checks): those saves run with the fixture cash operation added to the setting (`setCashOperations([r24, fixtureCash])` before each save, `[r24]` again before each unbranched `board()` read), so the free-car group cases (`:2199-2243`) and every unbranched assertion stay as written. The R24 item's id is today a `const operationId` local to the `beforeAll` (`:2155`, declared at `:2174`): it is hoisted to the describe scope (`let r24: string`, assigned there) so the saves can name it. The `NOT_ACTIVE` loop (`:2385-2394`) stays as written, its random `new Types.ObjectId()` included: an id Fleet does not know skips 7e (§7.6; re-run R3), and `parkedCar` and `goneCar` are in Fleet's facts under the fixture branch with the fixture cash operation. **`apps/api/tests/integration/operations.spec.ts`** (29 posts; its factory `mkVehicle(n)`, `:433`; its fixture item is named «نقل أموال الاختبار», because its standing-crew case adds an item named «نقل أموال» itself and Fleet refuses a second live item of one name), **`apps/api/tests/integration/operations-distribution.spec.ts`** (4; `mkVehicle(code)`, `:246`), **`apps/api/tests/integration/operations-crew-round32.spec.ts`** (1; `mkVehicle(code, plateNumber, type)`, `:111`): a `branchId` in each POST body, and each spec's own factory passes its fixture cash operation. 35 `POST /operations/crew-board` call sites in all — 29 + 4 + 1, and the crew-plan spec's one `save()` helper — counted at `20418203`. The fixture vans and employees already share the fixture branch, and every persona is granted at organization scope, so DC-8, DC-9 and K-3 change no persona. | `apps/api/tests/integration/operations-crew-departments.spec.ts`, `apps/api/tests/integration/operations-crew-armed.spec.ts` (the unbranched pool), `apps/api/tests/integration/operations-screens.spec.ts`, `apps/api/tests/integration/operations-navigation.spec.ts`, `apps/api/tests/integration/fleet.spec.ts`, `apps/api/tests/integration/auth-seed-login.spec.ts`, `apps/api/src/modules/operations/operations.module.spec.ts`, `apps/api/src/seed-navigation-operations.spec.ts`, `apps/api/src/platform/realtime/realtime-registry.spec.ts` |
| S4 | `apps/api/src/modules/atm/atm.module.spec.ts` (§11.1); `apps/api/src/modules/atm/atm-indexes.spec.ts` (`describe('atmIndexedModels')`, `:42-90`, gains "lists the crew board's three collections with their rows allowed in the log": `atm_crew_assignments`, `atm_crew_days`, `atm_crew_roles` → `rowsInLog: true`, so `ux_date_vehicle_slot`, `ux_branch_date` and `ux_employee` are pinned as built at boot, re-run R9); `apps/api/src/seed-navigation.spec.ts:99` (navigation rows 161 → 163, with a line in its history, `:68-98`); `apps/api/tests/integration/auth-seed-login.spec.ts` — `SEEDED_APPLICATIONS` (`:53`, navigation rows 161 → 163, with a history line, `:48-52`) and its per-module breakdown (`:336-347`: ATM 18 → 20, total 161 → 163), and (as built) two route pins beside the map's, `/atm/crew-board` and `/atm/crew-roles`; `apps/api/src/workforce-reset/targets.spec.ts` (the purge list, `:95-113`, gains `atm_crew_assignments` and `atm_crew_roles`) | every Operations spec; `apps/api/src/sync-indexes.models.spec.ts` (the deploy CLI's loader only); `apps/api/src/platform/realtime/realtime-registry.spec.ts` (the three ATM pairs are literal, §11.3); `apps/api/src/modules/atm/leaders/leader-list.spec.ts` |
| S14.2 (*§22*) | `apps/api/src/modules/atm/atm.module.spec.ts` (22 routes, 29 collections, the header line); `apps/api/src/modules/atm/atm-indexes.spec.ts` (the two collections with `rowsInLog: true`); `apps/api/src/workforce-reset/targets.spec.ts` (the purge list gains `atm_standing_crews`) | `apps/api/src/platform/realtime/realtime-registry.spec.ts` (the standing audit's pair is literal, SC-18) — it failed until the registry named `atm.standingCrew`; `apps/api/tests/integration/atm-crew-board.spec.ts` |
| S14.3 (*§22*) | `apps/api/src/modules/atm/crew/crew-board.spec.ts` (the day repository's mock gains `anyDayHead` and `liveForDate`, the standing repository is mocked with `liveForVehicles` alone; five new cases) | `apps/api/src/modules/atm/crew/crew-plan-checks.spec.ts` (the `…Details` answers are the same); `apps/api/tests/integration/atm-crew-board.spec.ts` (P11) |
| S14.6 (*§22*) | `apps/api/src/seed-navigation.spec.ts` (rows 166 → 167, with its history line); `apps/api/tests/integration/auth-seed-login.spec.ts` (167 rows, ATM 20 → 21, the route `/atm/standing-crew` named — not in S14.6's file list, §22.12) | every other API spec |

### C.2 Web — CIT (S3)

**Edited:**
- `apps/web/src/modules/operations/components/crew-board-head.spec.tsx:646-699`: `renderBoard` seeds the
  context and the branched keys; `boardOn` gains the branched fields (`cash.vehicles > 0`, so no notice
  renders).
- `apps/web/src/modules/operations/components/crew-slot-picker.spec.tsx`, two pins, each with its new
  value:
  - `:604` (the standing load, `toggleStanding`): `'standingForDay(standingSources, memberOf)'` →
    `"standingForDay(standingSources, poolMemberOf, { notInPool: 'leave' })"`;
  - `:619-622` (the pool's day): `"useOperationsCrewDirectory(day === '' ? null : day, day !== '')"` →
    `"useOperationsCrewBranchDirectory(day === '' ? null : day, branch)"`, and the order check reads
    `page.indexOf('useOperationsCrewBranchDirectory(')`; `:620`'s `not.toContain('useOperationsCrewDirectory(date)')`
    stays, with the same "never `date`, the board's own day" meaning.
- `apps/web/src/modules/operations/lib/crew-drag.spec.ts:407-411` (the page rebases on a same-board
  answer): `'if (seen !== null && seen.day !== null && seen.day === answeredDay && !plan.isPending) {'`
  → `'if (seen !== null && seen.day !== null && sameBoard && !plan.isPending) {'`, plus
  `expect(page).toContain('const sameBoard = seen?.day === answeredDay && seen?.branch === answeredBranch;');`
  and a title naming the branch ("…starts again on a new day, a new branch or its own save"). The
  `rebaseHistory` pin below it stays.
- `apps/web/src/modules/operations/components/crew-round32.spec.tsx:324`:
  `'const canPlan = mayPlan && !isRecord;'` → `'const canPlan = mayPlan && branchCanPlan && !isRecord;'`.
  `:323` (`const mayPlan = can('operationsCrew.plan');`), `:327` (two `mayPlan`) and `:328` (no
  `can('operationsCrew.plan') &&`) stay as written (§10.1 step 6).
- `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts:281-284`: `CrewBoardPage` moves from
  EXCLUDED to COVERED as `['modules/operations/pages/CrewBoardPage.tsx', ['date']]`, the reason kept
  as its comment. The page declares `const REMEMBERED_FILTERS = ['branch'] as const;` (§10.1 step 3).
- `apps/web/src/modules/operations/lib/crew-plan.spec.ts`: the §12.5 cases added, and one pin
  rewritten — `:921` (`toggleStanding`): `'standingForDay(standingSources, memberOf)'` →
  `"standingForDay(standingSources, poolMemberOf, { notInPool: 'leave' })"`. Its `standingSources`
  pin (`:931`, `direction: row.direction`) and every other case stay as written.
- `apps/web/src/modules/operations/operations-i18n.spec.ts`: the A.1 keys added to its `CREW_PLAN_KEYS`
  list, read in both locales (`ALL_KEYS`, `:1009-1026`).
- **As built (S3), one more edit:** `apps/web/src/modules/operations/components/crew-board-head.spec.tsx`,
  the Round 34 verifier case "the board asks it once, by the toolbar's own width (1280)" — its pin
  `'const countAt = filteredCountAt({ oneLineHead: useMinWidth(1280) });'` →
  `'const countAt = filteredCountAt({ oneLineHead: useMinWidth(1280) && barRoom });'` (the count's
  room in the bar, §10.2.1, K-6); its other lines stay.

**Unedited by this commit, and green** — the three pins first, because each holds a downstream reader
on the unbranched endpoints (DC-1):
- `apps/web/src/modules/operations/pages/secured-dispatch.spec.tsx:673` — the delivery-crew dialog's
  `useOperationsCrewBoard(day, crewOn)`;
- `apps/web/src/modules/operations/pages/secured-distribution.spec.tsx:1828` — the distribution
  screen's `useOperationsCrewDirectory(day, mayReadDirectory)`;
- `apps/web/src/modules/operations/pages/requirements-page.spec.tsx:510-511` — «كشف الأطقم»'s
  remembered filters and `useOperationsCrewDirectory(null)`;
- and `apps/web/src/modules/operations/`: `pages/crew-departments-page.spec.tsx`,
  `pages/standing-crew-page.spec.tsx`, `pages/day-board-filters.spec.ts`,
  `components/crew-departments-ui.spec.tsx`,
  `components/crew-plan-hover.spec.tsx` (flag filters on the CIT pool), `components/crew-pools.spec.tsx`,
  `components/crew-swap-dialog.spec.tsx`, `components/crew-plan-controls.spec.tsx`,
  `components/type-colours.spec.tsx`, `lib/type-colours.spec.ts`, `lib/crew-vehicles.spec.ts` (its
  van-cell regex, `:156-158`: the new tags go first on the second line, §7.10),
  `lib/crew-swap.spec.ts`, `lib/crew-swap-window.spec.ts`, `lib/crew-undo.spec.ts`,
  `lib/crew-plan-filter.spec.ts`, `lib/standing-load.spec.ts`,
  `lib/secured-distribution.spec.ts`, `lib/van-load-sheet.spec.ts`, `operations-navigation.spec.ts`.

### C.3 Web — catalog (S1)

Six kinds, «القطاعات» last (X-14):
- `apps/web/src/modules/operations/pages/catalogs-page.spec.ts:33-38` — `OPERATIONS_CATALOG_KINDS`
  gains `'sectors'` after `'shiftTypes'`, and the title and comment (`:26-31`) say so: "LAST, so every
  bookmarked tab keeps its place" (`:30-32`) is the precedent followed.
- `apps/web/src/modules/operations/lib/catalog-filters.spec.ts:29` — `KINDS` gains `'sectors'` last,
  and the four `kindStep` cases that took `'shiftTypes'` as the last kind follow it (re-run R2):
  - `:195` `kindStep(KINDS, 'banks', 'ArrowRight', 'rtl')` → `.toBe('sectors')`;
  - `:196` the wrap from the last: `kindStep(KINDS, 'sectors', 'ArrowLeft', 'rtl')` → `.toBe('banks')`;
  - `:201` `kindStep(KINDS, 'banks', 'ArrowLeft', 'ltr')` → `.toBe('sectors')`;
  - `:206` `kindStep(KINDS, 'areas', 'End', 'ltr')` → `.toBe('sectors')`.
- `apps/web/src/modules/operations/pages/catalogs-layout.spec.tsx` — the title "is a tablist of the five
  kinds" (`:258`) becomes six; its body (`:259-268`) reads `OPERATIONS_CATALOG_KINDS` and needs no other
  edit. **As built (S1)**, two more edits follow the six-card row of §6.3: the tablist case also pins
  `md:grid-cols-${OPERATIONS_CATALOG_KINDS.length}`, and the tablet case (`:306-324`, "from md to lg
  the icon sits above the name") reads "from md to xl", its class pins `lg:flex-row` / `lg:items-center`
  becoming `xl:flex-row` / `xl:items-center` (and `lg:flex-row` absent), its comment the six cards'
  widths.
- `apps/web/src/modules/operations/operations-i18n.spec.ts` — a `SECTOR_KEYS` list joins `ALL_KEYS`
  (`:1009-1026`); the tab-label case (`:1039-1046`) reads `OPERATIONS_CATALOG_KINDS` and needs no edit.

### C.4 Web — shared pieces (S5)

Unedited by this commit, and green: in `apps/web/src/modules/operations/`,
`components/crew-plan-hover.spec.tsx` (flags rendered by default, `:236-266`),
`components/crew-slot-picker.spec.tsx`, `components/crew-swap-dialog.spec.tsx`,
`components/crew-board-head.spec.tsx`, `components/type-colours.spec.tsx`, `lib/crew-swap.spec.ts`,
`lib/crew-swap-window.spec.ts`, `lib/crew-plan.spec.ts`, `lib/crew-drag.spec.ts`, `lib/crew-undo.spec.ts`,
`lib/type-colours.spec.ts`, `pages/standing-crew-page.spec.tsx`, `operations-i18n.spec.ts`. S3 edits
some of them for D1–D4 (C.2, R-6). S5's own cases are in two new files (§12.8). Edited:
`apps/web/src/modules/atm/atm-i18n.spec.ts` (the `ATM_WORD_KEYS` case).

### C.5 Web — ATM (S6, S7)

| Slice | Edits | Unedited by this commit, and green |
|---|---|---|
| S6 | `apps/web/src/modules/atm/atm-i18n.spec.ts` (§12.7, S6 cases); `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts`: COVERED gains `['modules/atm/pages/AtmCrewBoardPage.tsx', ['date']]` — the second element is what the page **excludes**; the page itself declares `const REMEMBERED_FILTERS = ['branch'] as const;` (§10.1 step 3, §10.5; re-run R1) | `apps/web/src/platform/realtime/realtime.spec.ts` (its rows landed in S1, S4 and this slice, §11.3); as built, `apps/web/src/modules/atm/steady-tables.spec.tsx`, which reads every ATM `DataTable` and finds the board's `steadyColumns` (§10.16) |
| S7 | `apps/web/src/modules/atm/atm-i18n.spec.ts` (§12.7, S7 cases); `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts`: COVERED gains `['modules/atm/pages/AtmCrewRolesPage.tsx', []]`, the page declaring `const REMEMBERED_FILTERS = ['branch', 'q'] as const;`; `apps/web/src/modules/atm/settings-leaders.spec.tsx:219-221` ("a save stales the pickers' names"): the invalidated keys `[['atm', 'leaders']]` → `[['atm', 'leaders'], ['atm', 'crewBoard'], ['atm', 'crewRoles']]`, in that order (§10.6; re-run R2) | the rest of `apps/web/src/modules/atm/settings-leaders.spec.tsx` (the card and its key list, `:352`; its hint keeps its key, App. A.4) |
| S14.3 (*§22*) | `apps/web/src/modules/atm/lib/atm-crew-plan.spec.ts` (its `board()` fixture gains `projection: null`); `apps/web/src/modules/atm/atm-crew-board-page.spec.tsx` (its `boardOf()` fixture, the same) | the rest of both |
| S14.4 (*§22*) | `apps/web/src/modules/atm/lib/atm-crew-plan.spec.ts` (`atmSentRows`; `atmPlanRefusal`'s `sent`); `apps/web/src/modules/atm/atm-crew-board-page.spec.tsx` (`BODY` beside `PAGE`; the import case split; the save case; one new source case) | its server-rendered cases, unchanged and green |
| S14.5 (*§22*) | `apps/web/src/modules/atm/lib/atm-crew-plan.spec.ts` (the projection's rows and counts); `apps/web/src/modules/atm/lib/atm-crew-export.spec.ts` (`name`, `trailer`); `apps/web/src/modules/atm/atm-crew-board-page.spec.tsx` (the standing mark, the past day's marks, «حفظ»); `apps/web/src/modules/atm/atm-i18n.spec.ts` (`atm.crew.standing.*`) | `apps/web/src/platform/realtime/realtime.spec.ts` |
| S14.6 (*§22*) | `apps/web/src/modules/atm/lib/atm-crew-plan.spec.ts` (the stale words); `apps/web/src/modules/atm/atm-crew-navigation.spec.ts` (`SCREENS`, the three cards); `apps/web/src/modules/atm/atm-crew-roles-page.spec.tsx`, `apps/web/src/modules/atm/settings-leaders.spec.tsx`, `apps/web/src/modules/atm/settings-crew-titles.spec.tsx` (each invalidation list gains `['atm','standingCrew']`); `apps/web/src/modules/atm/atm-i18n.spec.ts` (the standing page's keys, the stale words); `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts` (COVERED gains `['modules/atm/pages/AtmStandingCrewPage.tsx', []]`) | `apps/web/src/platform/realtime/realtime.spec.ts` (its `atm.standingCrew` row landed in S14.2) |

---

## Review log

### Review of §27 — 2026-12-30

Four lenses over the built change (the server, the ATM screens, cash transfer and the shared pieces, what a
person sees and these pages), each finding tried again by a second reader: 14 findings, all true in whole or in
part, two of them found more than once. Nothing on a cash-transfer screen had changed. Fixed, with their cases:

- **A nickname typed whole into the leader's box, then «حفظ», saved the row without that leader** and said that
  it was saved. The worst of them (NN-5).
- **A branch's desk was not told of a new nickname** on an open maintenances or feedings page, and a desk
  without the crew's permission never read it again; this page said five minutes (§27.2).
- **The new column pushed «ليس ضمن التشغيلة» past the table's edge on an upright tablet**, and in English up to
  1024 pixels: the four options stand two by two below 1024, and «لم يُحدَّد بعد» under them below 1100.
- **The toast cut the nickname it confirmed**; it is on the second line now. The board's lists found somebody by a
  nickname and showed it nowhere; the person's card says it (NN-4).
- **Text could be lost:** a refused nickname when a search took its row away, and one being typed when a
  re-read failed.
- **Smaller:** two desks naming one person together, one of them refused; an invisible mark saved as a
  nickname; «name (code)» no longer found in the close's picker; a column filter opened before the nicknames
  arrived; this page's search words cut in English.

Two readers then read those fixes, each finding tried again by another: five findings, all true, none in the server
or on a cash-transfer screen. Fixed: the first tablet layout held in Arabic only, and its narrower box cut ordinary
nicknames; a row that a search took away and brought back before its save was answered showed the text refused
before, and passing through the box saved that over the nickname just recorded (the page holds what is on its way
now, not the box); the layout had no case; and §27.3 named one rule where there are two.

Not changed: a nickname of a mark or an emoji alone («-») is stored as typed, though no search finds it.

### Review of §26 — 2026-12-24

Four lenses over the built change (the load in the browser, the server, «ليس ضمن التشغيلة», what a person
sees), each finding run again by a second reader: 20 findings, all true, several found twice. Fixed, each with
its case in the specs:

- **A crew that is a part of the other could not be loaded:** the press changed nothing and said that the crew
  was already there, with the other one still on the vans. The worst of them.
- **The list of what was not carried** named the first crew over lines about the second; a press that changed
  nothing wiped it; and an absence on a van that still held the first's people was no longer said. Each line
  now carries its crew (`linesAfterLoad`, `standingMarkOf`).
- **The other crew on a van** was told only by that day's own rows, so a van a load had filled short of
  somebody was taken for a hand's; a hand's van of the other crew alone was not counted; an empty van the
  other crew had brought stayed. A page of the first crew saved meanwhile came into a draft of the second.
- **A branch with everybody out** was told that nobody there holds the job titles. The board let somebody out
  of the crew be moved to another van, and the save then refused the whole day.
- **Words:** the count of vans emptied, the rule on «القادة والأخصائيون», TW-8, the rollback, and the dated
  notes missing from §8.2, §9.1, §11.4, §22.11, RT-6 and RT-13.

The load was then run over twenty thousand invented days, saved and not: no van a hand touched was changed, no
saved id was used twice, and loading the second and then the first left nothing to save.

Two lenses then read those fixes, each finding run again: 10 findings, 9 true, none of them a plan lost or
changed unseen. Fixed, with their cases:

- A press for a crew nobody set up said that it was loaded and changed nothing, once a hand had touched a van;
  it says that the crew is not set up. A first crew set up while a draft of the second was open came into it.
- Lines: one of the first crew came back after two presses; one about a van both crews man alike was said of
  the crew no longer on the screen.
- Vans off the roster: one a hand had added blank went with the crew; one the day itself shows blank did not
  come back with its crew.
- Words: the rule on «القادة والأخصائيون» holds for saved days; the mark's hint on a saved day names the crew;
  §10.8 and §10.10 lacked their notes.

### Review of §25 — 2026-12-23

Four lenses over the built change (time and concurrency, who may read what, what a person sees, the
wiring and the documents), each finding run again by a second reader: 19 findings, 16 true. Fixed, each
with its case in the specs:

- **One meaning of "out".** The crew could read a day by its time, a minute before its stamp; a time moved
  in that minute took the plan off their phones again. The stamp alone decides now.
- **A save as the day goes out:** somebody it took off was told he was on the plan and never that he was
  not (3 runs in 33). The stamp and its rows are one transaction, and each save compares its own rows.
- **RL-8** holds whatever the hour of the first time; the task reads each branch as it comes to it.
- **The card:** a notice tapped with the home page open left the old plan on the screen; past midnight an
  answer kept by the phone still said «غدًا»; a role on file after its holder left ATM kept the card; a
  failed read of a card nobody sees raised a message.
- **The window** says when tomorrow's plan would go at once too, takes the focus and keeps it; the settings
  screen says the time is each branch's own instead of one branch's; an administrator can reword and
  switch off all four notices.

Refuted: that a person could tell from two different waiting answers that they are seated — closed by
the same change all the same.

### Review of §24 — 2026-12-23

Five lenses over the built change (the row model under one desk's gestures, two desks at once, the
load, the server, what a person sees), each finding run again by a second reader: 23 findings, 22 true.
The worst: a desk's own save of a switched shift moved the van's row to the foot of the table and left
«حفظ (2)» live, and a second save would have deleted the saved row and made it anew — the read still
holds the rows from before the save when the answer becomes the draft (`followMoved` leaves a row that
already stands where the answer has it). Fixed, among the rest, each with its case in the specs:

- **Two desks:** a day never saved is followed by the row's content, as a saved one is by its id; two
  desks that did the same — loaded the standing crew, switched one van, emptied one van — end with one
  row, not two; a van held by a row added on this screen keeps its place; a van that left the page and
  came back is one row.
- **The row model:** an emptied row that had taken a saved row's id is counted; «إزالة السيارة» leaves a
  listed van its blank row; a second main row of one van is refused in its own words.
- **The load:** one saved id never lands on two rows; the list of what was not carried goes with the
  step of «تراجع» that made it, and a second press leaves it; an answer that comes after midnight, after
  another day opened, or under a filter chosen meanwhile is dropped or shown as it should be, and never
  holds another day's «حفظ»; its words are true when nothing was loaded, and on the cards.
- **The server:** two of one van's standing rows may stand aside at once (`leaveVanSlot`).

Refuted: a standing evening row whose people are all seated elsewhere is still laid, empty — the
projection of an unsaved day does the same (§22.6.2: a refused person empties the seat, not the row).

### Review of §23 — 2026-12-23

Three lenses over the built cards (the body's acts against the table's, the screen under a finger in
Chromium, the fit with the codebase and its specs), each finding tried again by a second reader: 39
findings, all true, several of them the same one twice. The worst: the words for a screen reader were
laid out against the page and made it as long as every card, so a phone could be swiped into a blank
screen without «حفظ». Fixed, among the rest: the fade of the table's totals was lost when a screen
opened narrow was widened, and the swap window started again when it was turned; the people were said to be
missing before they were read; a past day's line was marked stopped and a day never saved did not say
«للعرض فقط»; a card did not say to a screen reader what it holds; the end of a tablet's list of people
stood under the bar. The specs of §23 pin what a static render can.

**Not checked on a real phone:** the height of the screen in sight (`h-dvh`) was seen in Chromium only.

### Review of revision 6 — 2026-12-14

Six findings of a review of revision 6's fix (the ATM crew table's sideways scroll), from two lenses:
one measured the pages in Chromium over the real stack, one read the code. Each code fix was written
test first and seen failing on the fix as committed, then green, and measured again (revision 6's
note says what). Finding 2 was there before revision 6. None needed the owner: no GAP is new.

| # | Finding | Fix | Test | Text changed |
|---|---|---|---|---|
| 1, 5 | **The ⚠ on the card's wrapping second line made a row short of crew one line taller** wherever the van's column held the shift chip and «⇄» but not the ⚠ too (18 rows of 549 cells, +15.5–18px), and nothing said so. | A van's ⚠ sits beside its code, on a line that wraps (`besideCode`, `data-van-first-line`, `AtmCrewPlanBody.tsx:1649-1650, 1677-1690`); an evening half, an uncoded van and a van-less row keep it on the second line, where nothing short stands first. | `atm-standing-crew-page.spec.tsx`, `atm-crew-board-page.spec.tsx`: the ⚠ beside the code on a van's top half, on the second line elsewhere | revision 6's note (what changed, the matrix, the rows that still pay a line); §10's column row; SC-20 |
| 2 | **A 6px sideways bar stayed at the foot of the menu strip** with 15px scrollbars, at every width: its icons ran past the room its vertical scrollbar left them. | The body's frame asks (`data-nav-strip-fit`, `AtmCrewPlanBody.tsx:2006-2015`) and the strip's sides become 0 there (`Sidebar.tsx:797`): an opt-in, every other page's strip as it was. | `atm-crew-table-fit.spec.ts` (the strip's default and its opt-in; the CIT pages never ask) | revision 6's note |
| 3 | **Nine anchors of S14.4's note pointed at unrelated code** after the fix moved the body's lines, and the review log's bin anchor too; no test read them. | Re-pointed, with those of §10.12 and §22.17 the review's own change moved. | `standing-doc-anchors.spec.ts`: S14.4's note and §22.17's row for the body land on the code they name | S14.4's note, §10.12, §22.17, this log |
| 4 | **The wrench's words reached a mouse alone**: the tag takes no focus, a tip shows on hover only, and the standing page drew no key. | The standing page's strip says «في الصيانة اليوم» beside a wrench while a van of the page is in the workshop (`workshopKey`, `data-workshop-legend`, `AtmCrewPlanBody.tsx:1934-1936, 2075-2092`); no count (SC-20). | `atm-standing-crew-page.spec.tsx` (the key shown, its words; none without a wrench); `atm-crew-board-page.spec.tsx` (the board keeps its count) | SC-20, §22.8's table and as-built note, revision 6's note |
| 6 | **The CHANGELOG understated what remains**: a van code with letters still makes the table scroll, and 1360–1374 was missing from what the 2026-12-08 fix had missed. | The entry says both, and what still costs a line. | — | `CHANGELOG.md` |

### Third code review of §22 — 2026-12-13

One verified finding of a third code review of §22, from its lens on the bin's and the refusals'
words. The defect was on the board before §22 (§10.7's refusal words); the fixes of the second review
did not bring it, but its finding 4 fixed the same harm for `ATM_CREW_VEHICLE_REFUSED` only, while
§10.7's pointer and §22.17 said "on both pages". The fix was written test first and seen failing for
the defect (the zeros, and the raw id, in the words), then green. It needed no owner decision: Round
32's rule, an uncoded van goes by its plate, already decides it. No GAP is new.

| # | Finding | Fix | Test | Text changed |
|---|---|---|---|---|
| 1 | **On the board, a van another branch's row holds was named by a Fleet code that names nothing** («السيارة 0000 معيَّنة في الوردية نفسها في فرع آخر»), not by the plate its row shows, and a car Fleet no longer knows by its id. Save step 9 (`apps/api/src/modules/atm/crew/crew.service.ts:717-737`) and step 10's E11000 (`:760-770`) send Fleet's code, or the id when Fleet has no car by it; `atmPlanRefusal` put the page's name in place of the server's word for `ATM_CREW_VEHICLE_REFUSED` only. Board-only: the standing save never sends the code (§22.7.4). Minor, there before §22. | `atmPlanRefusal` names a taken van as it names a refused one: one helper, `van()` (`apps/web/src/modules/atm/lib/atm-crew-plan.ts:1183-1191`), words both (`:1192-1194`, `:1202-1204`). A code that names a car is kept as sent; when the page cannot name the van either, the server's word stands. | `atm-crew-plan.spec.ts` («0000», «٠٠», «-», blank: by the plate; the server's word when the page cannot name it; an id: by the row's van; failed with the zeros and with the id); the existing TAKEN case keeps a real code | §10.7's pointer; §22.8.3 (its anchor); §22.17; the CHANGELOG |

### Second code review of §22 — 2026-12-13

Four verified findings of a second code review of §22, from two lenses (the API's and the web's fixes
of the first review). Findings 2 and 3 are one defect — the bin emptied a row of a van the page no
longer listed instead of taking it off — seen from its two harms, and are fixed once. Each fix was
written test first and seen failing for the defect (a 200 that reverted another branch's row and
deleted its evening row; the van's row left blank and, on its return, unnamed; the zeros in the
refusal), then green. None was found not to be a defect, and none needed the owner: no GAP is new.
G-41 is closed on the standing page by finding 1's fix (integration case 18 failed with 200 without
it); the board's day save keeps it.

| # | Finding | Fix | Test | Text changed |
|---|---|---|---|---|
| 1 | **A van the page drew that Fleet moved away and back lost, unseen, what another branch saved for it meanwhile.** B's page changed its main row and added an evening row, moving B's head alone. A's old tab matched on its head, `filedAs` and `vehicleIds`, so its save wrote the old main row over B's change and deleted B's evening row, with a 200, against SC-4. The contract's comment, §22.7.3 step 2 and its note said such rows were never deleted unseen. | The page's read answers `rowsStamp`: the live standing rows of its vans, each one's id and write count, digested (`atmStandingRowsStamp`, `apps/api/src/modules/atm/standing-crew/standing-crew-snapshot.ts:60-76`; `standing-crew.service.ts:258`). The body sends it back (required, `packages/contracts/src/modules/atm-standing-crew.ts:64`), and standing step 2 answers 409 `ATM_STANDING_CREW_STALE` when the rows read again give another stamp (`standing-crew.service.ts:307-313`). The web sends the answer's (`apps/web/src/modules/atm/lib/atm-standing-plan.ts:117-141`). | integration case 17 (failed with 200: B's time reverted, B's evening row deleted); case 18 (G-41 on this page); `atm-standing-crew.spec.ts` (contracts: required, not empty, at most 128); `atm-standing-plan.spec.ts` (the stamp sent); the existing bodies send it | §22.7.2; §22.7.3 (step 2, a new note); §22.8.1; §22.8.3; §22.14 (G-41); §22.17; S14.2's note; the head's status, the ID legend and §14.2 (G-41); the CHANGELOG |
| 2, 3 | **The bin on a row of a van Fleet took off the page emptied it instead of taking it off.** The rebase keeps a changed row whose van the answer no longer lists, with `onRoster: true`, so the bin read it as a listed van's main row. The blank row stayed on the page and in the sheet, and when it was the only change «حفظ» stayed off (finding 3; §22.8.3 said "clears the row and saves"). When Fleet brought the van back, the re-read gave the blank row the van's saved id; blank, it was not sent, and the save deleted the van's standing row, with any change another branch made (finding 2). | On a page without van-less rows the body bins such a row as an off-roster van's: it leaves the page with its van's evening row, and the button and «تراجع» say «حذف» (`discardStandingRow`, `asStandingBinRow`, `apps/web/src/modules/atm/lib/atm-standing-plan.ts:154-171`; `apps/web/src/modules/atm/components/crew/AtmCrewPlanBody.tsx:1263-1285`). When the van comes back its rows arrive as saved. The board's bin is unchanged. | `atm-standing-plan.spec.ts` (the rebase, the bin, a later answer, the van's return with another branch's change; failed: the row stayed blank, then came back with the saved id and was not sent); `atm-standing-crew-page.spec.tsx` (the body's wiring; failed on the old body) | §22.8.1; §22.8.2; §22.8.3; §22.17; §10.7's pointer; the CHANGELOG |
| 4 | **A refused van whose Fleet code names nothing was named by that code** («السيارة 0000 تابعة لفرع آخر»), not by the plate its row shows. The server names a refused van by Fleet's code, and `atmPlanRefusal` put the page's name in its place only for an id. Reachable on the standing page since `6d6b47055` for every departed uncoded van the desk changed. | `atmPlanRefusal` names the van by the page's name when the server's word does not name it: an id, or a code `vehicleCodeNamesNothing` reads as naming nothing (`apps/web/src/modules/atm/lib/atm-crew-plan.ts:1183-1192`). A code that names a car is kept as sent. The function is shared: the board's newly placed vans are worded the same way. | `atm-crew-plan.spec.ts` («0000», «٠٠», «-», blank: by the plate; the server's word when the page cannot name it; a real code kept; failed with the zeros); `atm-standing-plan.spec.ts` (the standing case; failed on the old lib) | §22.8.3; §10.7's pointer; §22.17 |

### Code review of §22 — 2026-12-09

Five verified findings of a code review of §22 (S14), from three lenses (the API, the board's web, the
standing page's web). Findings 1 and 4 are one defect, seen from the API and from the standing page,
and are fixed once. Each behaviour fix was written test first: the case was seen failing for the
defect (a 200 that deleted the van's rows; the saved id sent again; the false empty words), then green.
The anchors are pinned by a spec that reads them, seen failing on the old text. None was found not to
be a defect. The second case of finding 1, a tab kept open on a source through a link and its removal,
is not closed by its fix and is recorded as G-41: the board's day save has the same property, and
closing it would change the board's heads (§8.6).

| # | Finding | Fix | Test | Text changed |
|---|---|---|---|---|
| 1, 4 | **A standing save deleted, unseen, the standing rows of a van that joined the page after the read.** Fleet moved the van into the branch, or made it an active ATM van again. The save read the vans again at save time and deleted every live row the body did not name. Fleet never moves the head, so the compare-and-set passed and the answer was 200. This went against SC-4 (a van "arrives there with its standing rows"). The stale words promise a Fleet move is caught, but only a van that left was caught. | `c69004e64`: the body sends the vans the page drew (`vehicleIds`, required, `packages/contracts/src/modules/atm-standing-crew.ts:60`). Standing step 2 answers 409 `ATM_STANDING_CREW_STALE` for a page van holding a live row that is not among them (`apps/api/src/modules/atm/standing-crew/standing-crew.service.ts:297-302`). A van that joined with no row is no conflict. The web sends the answer's vans (`toAtmStandingPlan(branch, data, draft)`). | `atm-standing-crew.spec.ts` (contracts: required, ids, at most 500); integration case 16 (moved in, an ATM van again, joined with nothing; failed with 200 and the row deleted); `atm-standing-plan.spec.ts` (the vans sent); `atm-standing-crew-page.spec.tsx` (the page's call) | §22.7.2; §22.7.3 (step 2, its note); §22.8.1; §22.8.3; §22.14 (G-41); §22.17; S14.2's note; the ID legend and §14.2 (G-41); the CHANGELOG |
| 2 | §22.17's table cited `standing-crew.routes.ts:139-158` and `standing-crew-snapshot.ts:180-204`, and S14.2's note cited `standing-crew-snapshot.ts:180-192`. All three are past the end of 38- and 58-line files, so they backed nothing. S14.2's note also never wrote a path out, and its bare `standing-crew.service.ts` names two files (cash transfer's and ATM's). | Words only (the documents' commit): routes `:19-38`, snapshot `:34-58` and `:34-46`; S14.2's note writes the service's path out. Every other anchor of §22.17 and of that note is moved to the code of this review. | `apps/api/src/modules/atm/standing-crew/standing-doc-anchors.spec.ts` (new): every anchor of §22.17 and of S14.2's note names lines its file has; a bare name resolves in the row's or note's folder, else must be the only file of that name. It failed on the old text with the three anchors and the ambiguous name. | §22.17; S14.2's note; §10.7's pointer (`atm-standing-plan.ts:62, 107`) |
| 3 | **The standing page could not be saved after Fleet took away a van whose row the desk had changed.** The stale save's re-read dropped the van, but the rebase keeps a changed row with its saved id (`rebaseAtmDraft`, `atm-crew-plan.ts:1013`). Every later save sent that id again and was 409 stale again, with a toast that pointed at no row. | `6d6b47055`: `toAtmStandingPlan` sends a row on a van the answer no longer lists without its saved id (`apps/web/src/modules/atm/lib/atm-standing-plan.ts:107-130`). The save refuses that van on its row in the board's words (`NOT_ACTIVE`, `NOT_ATM`, `OTHER_BRANCH`, standing step 3), as the board refuses a projected row's van. The desk clears the row and saves. The shared rebase and the board are unchanged. | `atm-standing-plan.spec.ts`: the rebase keeps the changed row, the body sends it without its id, and the refusal is worded on its row (failed: the id was sent) | §22.8.3; §22.17; the CHANGELOG |
| 5 | **A branch whose only active ATM vans have no code and no plate** showed the unidentified notice counting them and, under it, `atm.standingCrew.noVans` («لا توجد في هذا الفرع سيارات صراف آلي نشطة في «الحركة».»), which is false. | `a8ebb9dc4`: the page says `noVans` only while `unidentifiedVehicles` is 0, else the new `atm.standingCrew.noListedVans` («لا توجد سيارة تُعرض هنا.» / "No vehicle to show here."). The board counts its unidentified vans before it says it has none (`atmVanCount`). | `atm-standing-crew-page.spec.tsx` (the two drawn together; failed on the false words); `atm-i18n.spec.ts` (the key in ar and en) | §22.8.1; §22.8.2; §22.11; the CHANGELOG |

### Design review of §22 — 2026-12-08 and 2026-12-09

The review of §22 (S14), written while §22 was a design of its own, as its section 17; it moved here
when §22 was brought into this document (2026-12-09), and its section numbers are §22's. Reviewer item
IDs in this entry — Stage A's A1…A10, B's B1…B11, C's "design n", "structural n", "style n"; D's
D1…D5, IR1…IR19, CB1…CB17, EY1…EY21; the re-run's RI1…RI11, RC1…RC11 and its groups G1…G11 — are
this review's only: not the owner's A1–A5 or B1–B3, the decisions D1–D12, or the gaps G-n.

**2026-12-08 — the design-review method, Full preset** (`.claude/skills/design-review/SKILL.md`). Every
reviewer ran as its project subagent type (`.claude/agents/egm-*.md`); none failed, none ran by fallback,
and every stage is complete. "Dropped" below means dropped under the skill's step 5, criteria (a)–(d).
The one re-run of Stage E, 2026-12-09, is the third part below.

**Stages A–C.**

Reviewers: A `egm-zoom-out` (the whole design), B `egm-comprehension` (the whole design and nothing
else), C `egm-design`, `egm-structural`, `egm-style` (the feature range: the top through §22.11).

**Counts.** 67 findings raised (A 10, B 11, C 46: design 14, structural 13, style 19); 50 after merging
duplicates (structural 5 has two halves: one merged with design 2, the other with design 3). Dropped:
none. Fixed: 46. Fixed and escalated: 1 — past days (design 3 and structural 5's second half: SC-9 weighs
the alternatives, and question 19 offers the third) — **answered by the owner on 2026-12-09, «الطاقم
الثابت بعلامة»**, the default. Escalated, its default applied: 1 — the row colour (question 22; design
5, structural 6) — re-worded by the Stage E re-run, its default now «kept» (the re-run, below); **answered «kept» by the owner on 2026-12-09, «يحفظ اللون كمان»**. Declined (Nits): 2 — A10 (code-level passages in §22.9.3 and §22.10.1:
the host document's style; §22.9.3 now states the rule first, and §22.10.1's wrong counts were fixed under
style 8) and style 18 (dense Reason cells: the host's table style; SC-2's, SC-4's and SC-8's were
rewritten for other findings). Contested: none. Accepted: none. Open: none.

**What changed.** The standing row stores no branch: it follows its van, as Fleet's and cash transfer's
do, so a van Fleet moves takes its rows, and the filing rule, the marked vans, `ATM_STANDING_VEHICLE_TAKEN`
and the draft's gaps for a moved van and for «نقل البيانات» are gone (A1, design 6). The web is one body
and two thin pages, not a `source` flag over a day-shaped answer (A2, design 8). The direction goes
through the save's own `directionResolver`, judged twice, instead of a third copy (A3, design 7, style
7). Removing a projected row counts as a change, so an emptied projected day can be saved (design 1, the
Blocker). A past day with a projection shows no record mark (structural 8); a projected day's Excel says
it is not saved (design 4). SC-8 states the departure from Fleet's per-vehicle test, its reason and its
cost (design 2, structural 5), SC-9 the alternatives weighed (design 3). The seat's own words for a new
seat ringed as held (`atmSeatHeld`, numbered P9 in that draft — since the merge of main P9 is §21's
tone context, §21.13) are deferred as G-40 (A4); the wire's `planned`
flag is dropped (A5); the contract shapes are derived (A6); the checks get structured cores (A7); SC-9
names the one read of a day's crew (A8). The IDs follow G-35 and question 18 (style 6); the
references to this document were marked «AB» (B1, structural 2; here they are its own section numbers); §22.3.3–§22.3.4 describe the board, its
save's steps, branch links, the crew and the slot rule, and gloss the IDs (B2–B4, B5–B9, B11); §22.1 is the
record of the owner's words, without workflow notes (A9, B10, structural 3–4, style 1–4); §21's state is
re-anchored at `f5d2ed26` (style 5); K-13 and K-14 are new (design 14, structural 7).

**Stages D–E.**

Reviewers: D `egm-zoom-out` (the whole design, with Stage A's findings: what changed since A, and
whether the changes added risk or complexity); E `egm-implementation-readiness`, `egm-codebase-details`,
`egm-style` (the detailed range: §22.12 to the end, this review included). Code checked at `f5d2ed26`. IDs: D1–D5; IR1–IR19
(implementation readiness), CB1–CB17 (codebase details), EY1–EY21 (style). (The re-run, below, checked
at `9cf720bb`.)

**Counts.** 62 findings raised (D 5: 1 Major, 4 Nits; IR 19: 1 Blocker, 5 Major, 13 Nits; CB 17: 1
Blocker, 7 Major, 9 Nits; EY 21: 6 Major, 15 Nits); 38 after merging duplicates into 16 groups — the
body's props and seam (D1, IR2, CB3); `projection` before its read, the Blocker (IR1, CB1); the
`onRoster` rename (IR3, CB2); page-spec cases needing clicks or a clock (IR4, CB14); the van-only main
row and the save's untested paths (IR5, IR16, CB8); the standing stale code's words (IR6, CB4); unnamed
functions and the unit spec's mocks (IR7, IR8, CB6, CB7); the gates rule and the shard counts (IR11,
CB9, EY1); P11's phantom case (IR12, CB10, EY9); the navigation spec (IR13, CB15); same-tab refreshes
and S14.2's case (14) (IR14, CB13, EY10); the i18n split (IR15, CB12); the rollback (IR17, CB17, EY4);
K-13's measurement (IR18, EY18); file-list precision (IR19, CB11); §22.16's omissions (CB16, EY5).
Dropped: none. **Fixed: 38**, all applied above. Contested: none. Accepted: none. Declined: none.
Escalated: none new. Open: none. Items fixed in A–C and raised again, so re-opened and fixed again: A2
(D1: the body's seam), A8 (D5: the read's name), A1's release words (D4), SC-10 (D3). A settled item
(A10, style 18) was not raised again.

**What changed.**
- **Slices (D2, IR1, CB1).** Seven slices: the body's move is its own slice with no change of behaviour
  (S14.4), before the board's projection lands on it (S14.5) and the standing page (S14.6). The board's
  required `projection` field lands in S14.3 with the read that sets it and the two web fixtures, so no
  slice fails its typecheck.
- **The body (D1, IR2, CB3, IR10).** §22.8.1 writes out `AtmCrewPlanBodyProps` and the slots' API:
  `identity` (what starts a new draft), `frozen` and `onLost` (a record), `projected`, the leave guard
  handed to the slots, `save(sent)` over `atmSentRows`, `savedKey`, `onVanRefused`, the Excel options,
  and where the colour picker and the van picker are drawn; who owns `isRecord`, `lostOnRecord`, the
  guard and `sent`. (Revised by the re-run's G1–G2: the van-less rows and both pickers are the body's,
  `save` takes the draft, and `onVanRefused` is gone.)
- **No rename (IR3, CB2).** `onRoster` stays (the shared `PlanRow`'s); the standing page sets it `true`,
  and the ATM rules decide as for a roster van. The fixture edits in three specs are gone.
- **The save (IR5, IR16, CB8, CB6).** A main row with nothing but its van is not kept, in §22.7.3 and its
  test alike; `liveByIds` lets a moved van's row answer 409, not 400; S14.2 tests `UNKNOWN_ROW`, the
  E11000 path, a van slot deleted and re-created in one save, the rate limit, `canPlan`, the `own`
  reader, and the two unique partial indexes.
- **Named code (IR7, IR8, CB6, CB7).** The checks' cores (`AtmCheckRefusal`, `vanRefusals`, …), the
  projection's input, `anyDayHead`, the order of the unsaved-day reads, and the unit spec's new mocks.
- **The web's words (IR6, CB4, IR9, IR15, CB12).** `atmPlanRefusal` words `ATM_STANDING_CREW_STALE` and
  takes the shared row shape; a left-off entry carries its `shift`; each slice adds the keys it reads.
- **Tests that can be written (IR4, CB14, IR13, CB15, IR14, CB13, EY10, CB5).** Each interactive case is
  a library case, a source assertion or a server render; the past words follow `isCrewRecord`; the
  navigation spec's two edits, the three pinned invalidation lists, and the same-tab invalidations are
  stated; S14.2's case (14) asserts what an API spec can see; `targets.spec.ts`'s failing reason is
  corrected.
- **Rollout (IR17, CB17, EY4, IR18, EY18, EY12, EY13).** The rollback retires the navigation row and
  drops the collections the reverted reset would not find; a staging step measures K-13 and counts the
  vans; the pre-deploy index command reports, and builds only in apply mode; "reads exactly as before"
  is "shows the same rows".
- **Accuracy of claims (D3, D4, D5, EY2, EY3, EY6, EY7, EY8, EY11, EY14–EY17, EY19–EY21, IR11, CB9, EY1,
  IR12, CB10, EY9, IR19, CB11, CB16, EY5).** SC-10 names its cost; a moved van takes its rows, not its
  people; SC-9 names `atmCrewService.read()`; the owner is told "the next time the board is read", "even
  with one row changed", "the standing crew as it is now", and questions 20–21's defaults (21 answered
  by the owner on 2026-12-09, «تظهر بطاقمها»); G-37, K-14 and
  §22.6.2 say a roster van entering the workshop keeps its seats; the counts of Stages A–C add up; the gate rule is
  one rule, with CI's four shards and the local ten; §22.16 lists §2.1, §10.5–§10.7, §13.2–§13.3 and
  Appendices A and C; the CHANGELOG's list is complete; G-38 cites Fleet; G-40's reason is the
  governing rule; §22.15's quote is the code's own words.

**Re-run.** Stage E's fixes changed §22.8.1 and §22.12 materially (the body's props, the seventh slice); the
one re-run of Stage E that the skill allows (step 7) ran on 2026-12-09: below.

**Stage E re-run — 2026-12-09.**

The one re-run the skill allows (step 7), after Stage E's fixes changed §22.8.1 and §22.12. Between Stages D–E
and this run, the branch merged main's ATM board revisions 4 and 5 (`b8a4d3af`); the code was read at
`9cf720bb`. Two reviewers' findings reached this triage: `egm-implementation-readiness` (RI1–RI11)
and `egm-codebase-details` (RC1–RC11), over the detailed range
(§22.12 to the end) and the sections §22.12 depends on (§22.5–§22.11). No `egm-style` findings were part of this
run's input. Each finding was checked against the code at `9cf720bb`. The owner's two answers of
2026-12-09 are applied with them.

**Counts.** 22 findings raised (RI 11: 1 Blocker, 6 Major, 4 Nits; RC 11: 1 Blocker, 8 Major, 2 Nits);
11 after merging duplicates. Dropped under (a)–(d): none — each statement about code was true at
`9cf720bb`. **Fixed: 11**, all applied above; one of them (G4) stays escalated, re-worded. Contested:
none. Accepted: none. Declined: none. Open: none. Settled items (A10, style 18; triage of A–C) were not
raised again. Items of Stages A–E raised again: the body's seam (A2, D1) and the anchors (style 5),
re-opened and fixed again; question 22 (design 5, structural 6), still escalated, its premise
re-worded and its default changed (G4).

**The groups, and what changed.**

- **G1 — the body's seam (RI1 Blocker, RC2, RI11).** Verified: since revision 5 the van-less cell, the
  add-row act, giving a van and the van picker read state only the body holds. That state is the
  filters, the refusal, the scroll, a pair's rows, the people's absence and roles, and the picker's
  exclusivity with the slot list, the selection, «تبديل» and «تراجع» (`AtmCrewBoardPage.tsx:855-904,
  1095-1101, 1140-1146, 1203-1245, 1289-1294, 1547-1564, 1643-1666, 2387-2417`). The "no branch"
  prompt and the notices read the context and the board's van count (`:1821-1850, 2195-2241`). Fix:
  - The van-less rows, the van picker, the colour picker and the card move into the body: the van-less
    rows and the picker behind `vanless`, null on the standing page.
  - The slots are `bar` and `marks`, and their API is `canPlan` and `confirmLeave`.
  - `branch` carries the context's state and its empty words.
  - `noVans` and `noRows` say which «no vans» words show.
  - The standing page counts unidentified vans in a notice (SC-28), and its header comes through `head`.
  - §22.8.1 maps each piece of today's page state to the prop that replaces it; SC-26 records the slot
    alternative and why it was rejected.
  - One key is new: `atm.standingCrew.branchNone`.
- **G2 — the save's rows (RI2, RC9).** `atmSentRows` is new; `toAtmPlan` keeps its signature and answer,
  so its cases stay; `atmPlanRefusal`'s `sent` is `AtmSentRows`, and its spec's one shared `sent` line
  changes. The body calls `save(draft)`, and each page builds its own body from the same draft. S14.4
  names the page-spec cases that split or change (the imports, now from `'../../../operations/'` in the
  body; the save path), and the rule for the rest.
- **G3 — the pair token (RI3, RC3).** Verified: `pairToken` is in `SaveAtmCrewRowSchema`,
  `AtmCrewRowDto` and `AtmPlanRow`, and `PAIR_TAKEN` is refused on a row with a van (`atm-crew.ts:142,
  213-228, 325`; `atm-crew-plan.ts:77-81`). The fix leaves it out of the standing schema (strict, so a
  sent token is a 400), both DTOs and the projection. `toAtmStandingPlan` strips it, and
  `toAtmStandingRows` and a projected row set it null. The standing schema refines with the board's
  own `atmCrewPlanIssuesToZod`, and §22.7.3 and §22.6.2's row 8 say why `PAIR_TAKEN` cannot arise. New
  cases: S14.1 (1), S14.2 (7), S14.3 (8) and P1, S14.6.
- **G4 — question 22 on a false premise (RC1 Blocker, RI4).** Verified: at `9cf720bb` the type's
  colour never paints an ATM row, and an evening row takes a colour like any other
  (`AtmCrewBoardPage.tsx:687-692, 1759-1774`; `crew-assignment.model.ts:47-51`). The question said the
  type's colour stays visible, and its «kept» option said "never on an evening row"; both were false.
  - The question is re-worded against the code.
  - Its default is now **kept**, since its reasons fell: «كل حاجة في الصف», and the colour picked on a
    row is now the only colour the row has. Not kept, every projected day would arrive uncoloured.
  - SC-3, §22.1, §22.2, §22.3.4 (DA-10, DA-9), §22.5.1, §22.6.1–§22.6.2, §22.7.2, §22.8.1–§22.8.2, SC-18, S14.1–S14.3, S14.5–S14.6,
    the CHANGELOG and the release words follow the new default.
  - It stays a question for the owner (§22.15) — answered after this re-run, the same day: «يحفظ
    اللون كمان», the default it set (ST-colour).
- **G5 — the navigation count (RI5, RC5).** Verified `seed-navigation.spec.ts:102-104` pins 166 (main's
  «إضافي السائقين»): §22.10.2 and S14.6 say 166 → 167 with its history line, failing first on 166.
- **G6 — file lists (RI6, RC7).** The four web registry rows that gain `['atm','standingCrew']` land in
  S14.6, which lists `invalidation-registry.ts`; §22.10.4 says which slice lands which row. S14.6 lists
  `AtmCrewPlanBody.tsx` (`head`, `excel.name`, the standing `savedKey`). The export's `name` case moves
  to S14.5, where the option lands and the case fails first, and `atm-crew-export.spec.ts` leaves S14.6.
- **G7 — old tabs (RI7, RC8).** Verified: the old `toAtmRows` reads no projection, a projected
  off-roster van's blank main row is content (`atm-crew-plan.ts:884-893`), and the save creates a van's
  row however empty (`crew.service.ts:169-179`). §22.13's deploy step 1 now reloads open board tabs before
  the first standing save; §22.6.3 and the release words say so, as revisions 4 and 5 do.
- **G8 — the pair case (RI8, RC10; Nits).** S14.4's `atmSentRows` cases add a van-less pair: its token
  is sent while the pair is whole, and as null once it is orphaned.
- **G9 — P-numbers (RC6, RI9).** G-40 cites P9's `heldKey` (`CrewPlanSlot.tsx:164-169`, the board's
  `extraRole` at `:646-651`), and its ring at `:1436`; a new prop would be P10. Stages A–C say its old P9
  was renumbered. SC-10's "P9", a leftover that read as the prop, now says S14.3's integration case
  (P9).
- **G10 — anchors (RC4, RI10).** Re-stated at `9cf720bb` in every file the merge changed: the board
  page, the row library and both its specs, `atm-crew.ts`, `crew.service.ts`, `crew-board.spec.ts`,
  the integration spy (`:1226-1227`, on `dayVersion`), `seed-navigation.ts`, `targets.ts`,
  `app-icon.tsx` and the contracts index. The head's code anchors and §22.12's Depends-on name the merge,
  and the head summarises revisions 4 and 5 as this design reads them.
- **G11 — the card on the standing page (RC11; Nit).** §22.8.2 keeps a van's two rows as one card
  (`atmCardHalves`), and S14.6's page spec renders it.

**The owner's answers (2026-12-09).** Question 19: «الطاقم الثابت بعلامة» and question 21: «تظهر
بطاقمها», both the defaults; recorded in §22.1 (ST-past, ST-off), SC-9, SC-10, SC-11, G-36, §22.13's release
words and §22.15. Question 20 stays with its default applied. **Question 22**, asked again after this re-run (the
board's revision 4 had made the hand-picked colour a row's only colour), was answered the same day:
«يحفظ اللون كمان» (ST-colour) — the default this re-run set, so no decision changed; SC-3, §22.1,
§22.5.1, §22.8.2, §22.13's release words and §22.15 now record it as the owner's answer, and the words
that called it a default or said "until he answers" are gone (when §22 was brought into this
document).

**Slices changed by main's merged revisions.** S14.1 (case (1): `pairToken` refused, the colour taken),
S14.2 (cases (5), (6) and (7)), S14.3 (the fixture and mock anchors, case (8), P1), S14.4 (rewritten:
the seam, `atmSentRows` and `toAtmPlan`, the page spec's cases), S14.5 (a projected row's colour and
token, the export's `name`, `BODY` and `PAGE` assertions), S14.6 (the body and the web registry in its
files, the export spec out; the colour picker, the card, the notices, 167 rows). S14.7 is unchanged.

The skill allows one re-run of a stage; these fixes are not reviewed again.

**When §22 was brought into this document (2026-12-09; not a review).** Its head and §22.16 were
written for their new place, S14.7's «Does» names only what that move leaves to it, question 22's
answer was recorded (above), and every section reference became this document's (§22.n for §22's own
parts). No decision, slice or test changed.

### Code review of §21 — 2026-12-08

Two verified findings of a code review of §21 (S13), from two lenses (the API contracts, the web).
They are one defect, fixed once. The behaviour's fix was written test first (the cases seen failing
for the defect, then green); the words' fix is pinned by a test that reads them (seen failing on the
old text). Neither was found not to be a defect: the owner's words of RT-cit came after §21's design
and are the more specific, so they decide over item 6's reading of S8's «والعكس».

| # | Finding | Fix | Test | Text changed |
|---|---|---|---|---|
| 1 | The cash-transfer half of §21 — S8 by job title (RT-15 as first written) — was built and still on the branch, against the owner's later words (RT-cit, «نقل الاموال ليه قادة واخصائيين تانيين ملكش دعوة به دلوقتى هبقى ابعتهملك»: nothing of cash transfer changes now). Once titles were ticked, a holder of one in a cash-transfer department left the CIT pool, «كشف الأطقم», «حضور الطاقم» and the dialogs' pool, and the flag write, the board's save and the standing crew's save refused him `OPERATIONS_CREW_MEMBER_ATM`: a change to cash transfer. §21.13 said «Gaps — none new», though the owner's words leave one open. | Operations back to main (`eb3a928f`): `crew-departments.ts`, `crew-requirements.service.ts`, `crew.service.ts` and `standing-crew.service.ts` as at `ac4ad0a6` — `atmStaffDepartmentIds()` reads the leader key alone, and its four callers ask the department only. The contracts' `isAtmStaffPlacement`, which served that subtraction alone, is removed; `atmCrewStaff` stays (RT-4). `operations-crew-atm-separation-no-atm.spec.ts` is main's again (its §21 case pinned the titles read). The open question is G-35; G-32 is folded into it. | `operations-crew-atm-separation.spec.ts`, the §21 block: titles ticked, the titled cash employee is still on the four lists and taken by the three writes (2 of its 4 cases failed before the revert); `crew-departments.spec.ts`, main's spec, whose read pin now also says «never `atm.crewJobTitleIds`» | the Status line; the ID legend; §3.1 (RT-cit); S8-2; §14.3 (question 18); §14.5; §21's head; §21.1 (RT-cit, item 6 withdrawn); RT-4, RT-15, RT-17; §21.3; §21.7; §21.8; §21.9; §21.10 (commit 1, check 2, the CHANGELOG); §21.11; §21.12 (G-31, G-32, G-34, G-35); §21.13 (B-4, the tests, the gaps) |
| 2 | The same defect seen from the web: the words promised it too — the registry description of `atm.crewJobTitleIds` («every cash-transfer crew screen leaves them out (S8)»), the key's contracts doc (`atm.ts`), `CrewJobTitlesCard.tsx`'s head, the leader service's `source()` comment, the settings queries' head, the CHANGELOG, `atm-operations-port.md` §6h and `cross-module-dependency-audit.md` §1.1. | Words only (`a9d4792d`, and the documents' commit): the registry description says cash transfer does not read the key and a holder in a cash-transfer department is offered there as before; each comment and document says the same; the audit's §1.1 is main's again, with one sentence that Operations does not read the titles key. No UI word changed: no `i18n.ts` key spoke of cash transfer. | `atm.settings.spec.ts` (the description word for word; failed on the old text) | §21.7 (the description); the CHANGELOG; `atm-operations-port.md` §6h; `cross-module-dependency-audit.md` §1.1 |

### Plan check of §21 — 2026-12-08

- **Preset:** Plan check (`.claude/skills/design-review`, steps 5–8), on §21 as first written (S13,
  lines 4445–4797 then). **Reviewers run:** egm-implementation-readiness and egm-codebase-details
  (`implementation-readiness-standard.md`), egm-style (its persona); each returned a complete review,
  none was retried or not run. Step 5's checks were the author's, against the code at `ac4ad0a6`; no
  separate verifier ran.
- **41 reviewer items** (readiness 12, codebase 8, style 21) **merged into 31 findings** (11 Major, 20
  Nit). **Dropped: none** — no finding contradicts an owner decision, an ADR, a recorded item or the
  code. **Contested: none. Accepted: none. Escalated: none** — every finding is an engineering or
  wording choice; G-30 and G-33 stay the owner's open questions (§14.3 questions 16, 17).
- **Fixed, 31** (one Nit in part):
  1. (Major; readiness 1, codebase 1) The first commit broke the web typecheck (`SAVED_KEY:
     Record<AtmCrewRole, string>`). §21.10's commits are now whole features — the titles setting, then
     the reserve with every reader of the widened type, then the documents — and §21.9 names the
     gates after each.
  2. (Major; readiness 2, codebase 3) `atmPoolListing`'s return (`AtmPoolListing`), `isReserve`'s
     type, what N counts (every reserve, before the search) and when the heading is drawn (only while
     the tail lists someone), and the empty line's gate: RT-10, P8, §21.9.
  3. (Major; readiness 3, codebase 5 in part) The roles screen's arrows: both directions named, round
     at either end, the direction from `state.locale.dir`, each arrow a press; `roleStep` and its end
     cases: RT-13, §21.9.
  4. (Major; codebase 2, readiness 6, style 19) The card's role pill had no token: P9 gains `pill`
     (§21.6), the card keeps CIT's `captain` attributes; the chip's accessible name ends « — {word}» in
     each of its three branches; `CrewPlanPools` reads P9 for the heading's dot: RT-16.
  5. (Major; style 1) The opening and the Status line said B2 changes only while a title is ticked; it
     changes on every install.
  6. (Major; style 2) "The behaviour agreed" named no source: §21.1's list is now this design's reading
     of the owner's words.
  7. (Major; style 3) "(G-33 confirms)" and RT-17's reason: the colour beyond the pool is called this
     design's extension, open as G-33.
  8. (Major; style 4) "Active employee" → every employed person (HR's four employed statuses); "the
     exited left out".
  9. (Major; style 5) G-31 and RT-15 no longer claim to know who falls out: an example, and the count
     is §21.10 check 3.
  10. (Major; style 6) RT-1's and RT-14's reasons quoted rules not recorded here: restated as this
      design's reasons, RT-14's on the governing rules at the head of this document.
  11. (Major; style 7, readiness 10, codebase 6) The opening's "every" claims: citations may be a
      symbol or a section; tests added for RT-3's `missing`, RT-4's unchanged leader pickers
      (`atm-leaders.spec.ts`), RT-5's link, the heading's N, the schema's `max(100)` and `strict`
      (`atm-settings.spec.ts`), a leader's refused drop, and `atmRoleOfMember`'s spec lines.
  12. (Nit; readiness 4) `atmStaff()` clashed with its callers' `const atmStaff`: `readAtmStaff()`.
  13. (Nit; readiness 5, codebase 4) Retired titles: `inactive` and `missing` defined from the record
      (a deleted record is `missing`, its name kept); the `unknown` label; options by name, as HR's
      own filter; the GET answers ids lower-cased; the card's states, count and reset: RT-3, §21.3.
  14. (Nit; readiness 7, codebase 5 in part) `atmCrewPeople` reads the titles through
      `crewJobTitlesService.configured()`; `crew-people.spec.ts` mocks that service: RT-4, §21.9.
  15. (Nit; readiness 8, codebase 5 in part) `extraLast` only while the branch has a reserve; no source
      line for `none`; `sayRefusal`'s test; the `crew` section right after `maintenance`.
  16. (Nit; readiness 9, codebase 5 in part) Both registry descriptions written out (§21.7).
  17. (Nit; readiness 11) The CHANGELOG says "offered on no cash-transfer crew screen" (G-32).
  18. (Nit; readiness 12) A title save stales no cash-transfer query, as a leader-card save today:
      recorded in G-34, no behaviour added.
  19. (Nit; codebase 7, style 11) The hover under white was 4.0:1: the reserve's hover darkens
      (`purple-700`, dark `purple-800`); the emerald aside dropped (§21.6).
  20. (Nit; codebase 8, style 21) §21.11 lists §15 and Appendix A.4, both now pointing here; the Status
      line says S13 is still to build.
  21. (Nit; style 8) RT-15's first sentence rewritten.
  22. (Nit; style 9) "Already treats right" → a pointer to §21.5's adapter.
  23. (Nit; style 10) RT-2 is "the leader card's rule, applied to job titles".
  24. (Nit; style 12) In part: the tone's "not" list and the cues now live in §21.6 and RT-11, the step-5
      order in §21.5, the realtime clause in G-34. **Declined** the rest: item 7, RT-17 and §21.8's
      "Not edited" are a summary, a decision and a file list.
  25. (Nit; style 13) English strings quote card names in "…", not «…».
  26. (Nit; style 14) "In his own words" → words that name him a reserve; "he" → the owner in RT-4;
      "the seat axis" and "blue ones" replaced.
  27. (Nit; style 15) G-30 quotes «فى الاخر خالص» as the owner wrote it.
  28. (Nit; style 16) §21.1's quote separates the three messages with " / ", as §3.1.
  29. (Nit; style 17) The deploy step names what is set for the newly listed.
  30. (Nit; style 18) Every "of 75" in `SettingsPage.spec.tsx` is listed.
  31. (Nit; style 20) Three citations corrected (`CrewPlanChip.tsx:202-204, 296`; `directory/index.ts:
      112-122` and `:123-134`; `AtmCrewRolesPage.tsx:189-199`).
- **Open:** none. No product code changed.

### Second review of §20's fixes — 2026-12-06

Three verified findings of a review of the fixes above. The behaviour fix was written test first
(the test seen failing for the defect, then green); the two documents' fixes are pinned by tests of
what they now say. None was found not to be a defect.

| # | Finding | Fix | Test | Text changed |
|---|---|---|---|---|
| 1 | A van given on «لوحة التشغيلة» to a row holding somebody ticked neither in «قائد الطاقم»: Round 23's misfit check (`rowMisfits`, `crewRoleOf` reading him a specialist) ran first and told the planner to move him to a slot that fits (`vanWrongSlotWho`) — a move `resolveDrop` (`noRole`) and the save refuse him. The class of finding 4, fixed then for the ring only. | `giveVan` asks the §20 check (`mayBeSeatedAnew`, `vanNoRoleWho`) before Round 23's; the refusal and its first line unchanged. | `crew-drag.spec.ts` (the misfit and the refused move, on the libs; the order, on the page — seen failing on the old order) | §20.3, §20.4, §20.5, §20.6; CHANGELOG |
| 2 | §20.3 and the CHANGELOG said every ATM gesture refuses an unrecorded person «in `NO_ROLE`'s words»; only the toast of a drop, a pick or «ضع هنا» does — «تبديل» says `swap.reason.noRole` and the slot under a drag `wrongSlot.over.noRole`, as §20.5 lists. The behaviour was right. | Words only: §20.3's ATM row and §20.5's ATM gesture row name the three; the CHANGELOG the same. | `atm-crew-board-page.spec.tsx` (the toast alone names `NO_ROLE`; the swap and the slot the shared keys, both languages) | §20.3, §20.5, §20.6; CHANGELOG |
| 3 | The Review log's finding 2 said `crew-role-marks.spec.ts`'s standing-crew case refuses the unmarked sent in capitals; it checked only a 200. The server refused him (`refuseWrongSlots`, pinned pure in `crew-roles.spec.ts`). | The case now sends somebody marked neither in capitals to a new seat and expects `NOT_A_SPECIALIST` with the id as sent; the Review log's words stand. | `crew-role-marks.spec.ts` | §20.6 |

### Code review of §20 — 2026-12-06

Five verified findings of a code review of §20 (S12). Each fix was written test first (the test seen
failing for the defect, then green); a comment's fix is pinned by a test that reads it (seen failing
on the old text). None was found not to be a defect.

| # | Finding | Fix | Test | Text changed |
|---|---|---|---|---|
| 1 | The save contracts (`PlanOperationsCrewRowSchema`, `SetOperationsStandingCrewRowSchema`) still gave Round 23 as `fitsCrewSlot`, under which «أخصائي 1/2» takes somebody marked neither (`crewRoleOf` reads him a specialist); the save refuses him since §20. The same in the requirements' head (`operations.ts`), `crew-requirements.model.ts`, and `atm-crew.ts`'s head («a person with no role recorded is a specialist (D7, the CIT convention)»), though the ATM save refuses him newly placed. | Comments only: both schema docs name `crewMarksFitSlot` and say nobody marked neither «قائد» nor «أخصائي» fits any slot newly; the requirements' head and the model's name it as what decides the slot; `atm-crew.ts`: D7's specialist holds only on a seat already held, and the save refuses an unrecorded person newly placed (`NO_ROLE`). | `packages/contracts/src/modules/operations-crew-plan.spec.ts` (2 cases); `apps/api/src/modules/operations/crew/crew-roles.spec.ts` (the model's head) | — |
| 2 | The CIT slot rule looked the marks up by the id as sent, while `crewRolesOf` keys them by the stored (lower-case) id and `objectId()` takes A–F: a marked person sent in capitals was read as marked neither and refused in every slot (`NOT_A_CAPTAIN` / `NOT_A_SPECIALIST`), and the same person already seated, sent in capitals, too. The ATM save lower-cases its ids first; the two CIT saves do not. | The minimal fix the finding offered: `refuseWrongSlots` asks the marks and the held seats by the id in lower case; `crewRolesOf` keys by it. The rest of the two saves unchanged — their other raw-id compares (Q11, absence) are the pre-existing class the finding names, not touched. The refusal still names the id as sent. | `crew-role-marks.spec.ts` (2 cases: the board and the standing crew take the marked in capitals, keep a held seat, refuse the unmarked); `crew-roles.spec.ts` (new: the same, pure — seen failing on the pre-fix code) | §20.4 |
| 3 | Both boards still read a seated unmarked (CIT) or unrecorded (ATM) person as a specialist, so a drag, a pick, «ضع هنا», «تبديل» and «الطاقم الثابت»'s captain's move took him to a new seat that «حفظ» then refused (`NOT_A_SPECIALIST`, `NO_ROLE`). `crew-drag.ts`'s promise «a loose drop never lands anybody where the save would refuse him» and «الطاقم الثابت»'s «nobody ticked, is a specialist» were false. | Every new-seat gesture asks the save's rule. CIT: `mayBeSeatedAnew` / `mayTakeNewSeat` (`lib/crew-plan.ts`; the roster's unnamed are not judged here, as before); `resolveDrop`'s `marked` refuses `noRole` anywhere but the held slot; «الطاقم الثابت»'s riders follow by `mayTakeNewSeat`; `SwapRules.marked` keeps him on his row. The board's van given to a row without one makes its seats new (`crew.service.ts` `seatedOf`), the same rule the van check was written to mirror, so a row holding him gets none either, said by name (`vanNoRoleWho`) — not named by the finding, which asked for every new-seat gesture. ATM: `atmResolveDrop`'s `recorded` and `SwapRules.marked`, from `roleRecorded`; the toast says `NO_ROLE`'s words. New words §20.5; the comments corrected. | `crew-drag.spec.ts`, `crew-plan.spec.ts`, `crew-swap.spec.ts`, `standing-crew.spec.ts`, `atm-crew-drag.spec.ts`; page pins in `crew-drag.spec.ts`, `standing-crew-page.spec.tsx`, `atm-crew-board-page.spec.tsx`; two older pins of the call's shape and of the old `fits` (`crew-slot-picker.spec.tsx`) updated | RM-2, RM-5, §20.3, §20.4, §20.5, §20.6 |
| 4 | The held-seat ring of somebody ticked neither in «قائد الطاقم» advised «… أو انقله إلى خانة أخصائي» (`wrongSlot.held.notCaptain`), a move the save refuses since §20. | `heldWordsOf` picks the ring's words: the slot's for the marked, and for somebody ticked neither his own, `operations.crewPlan.wrongSlot.held.noRole` («… أخرِجه، أو علِّمه في الكشف.»), on «لوحة التشغيلة» and «الطاقم الثابت». A specialist-only keeps the current advice. | `crew-plan.spec.ts` (`heldWordsOf`); `standing-crew-page.spec.tsx` (the ring's title, rendered); `operations-i18n.spec.ts` (both words, both languages); `crew-drag.spec.ts` (the two pages); one older pin (`crew-slot-picker.spec.tsx`) updated | RM-2, §20.4, §20.5 |
| 5 | The rewritten ATM heads still said «القادة والأخصائيون» lists «the people the board offers» and that «a person with no role recorded is a specialist» (`crew-roles.service.ts`, `crew-people.ts`, `AtmCrewRolesPage.tsx`), though since §20 the board offers only the recorded (RM-5). | Comments only: the roles screen lists every ATM person of the branch; the board offers only those whose role is recorded (§20, RM-5); D7's specialist holds only on a seat already held, and the save refuses him newly placed (`NO_ROLE`). | `apps/api/src/modules/atm/crew/crew-people.spec.ts` (2 cases), `apps/web/src/modules/atm/atm-crew-roles-page.spec.tsx` | — |

### Superseded by §20 — 2026-12-06

The owner's words of §20.1 replaced §18's job titles the same day. Gone from the code, named here only
for the record: `packages/contracts/src/modules/crew-job-titles.ts` and its spec (`crewJobTitleKind`,
`isCitCrewJobTitle`, `isAtmCrewJobTitle`, `atmCrewRoleOfJobTitle`), `arabic-name-fold.ts` (the fold
moved back into `atm-departments.ts`), `atmCrewRoleOf`'s second argument,
`apps/api/src/modules/operations/crew/crew-job-titles.ts` (`citCrewTitled`), the error code
`OPERATIONS_CREW_MEMBER_JOB_TITLE` with its detail `JOB_TITLE`, its words in `errors.ts` and the key
`operations.crewPlan.refused.jobTitle`, the badge «حسب الوظيفة» and the counts' «المحدَّد هنا», and
`apps/api/tests/integration/crew-job-titles.spec.ts` (replaced by `crew-role-marks.spec.ts`). The
findings of the code review of §18 (below) and finding 3 of §19's concerned that rule; their fixes
went with it, and the words they wrote are §20.5's now. JT-9 (the day box) stays.

### Code review of §19 — 2026-12-06

Three verified findings of a code review of §19 (S11), all leftovers in text, comments and
descriptions: none changes where a page opens, what it reads or what a save accepts. Each fix with a
test was written test first (the test seen failing for the defect, then green); finding 1 is design
text, which no test reads.

| # | Finding | Fix | Test | Text changed |
|---|---|---|---|---|
| 1 | D1's row of "How this spec applies them" still said a page opens "on the top bar's branch, else the only one" — re-run Z3's rule, which §19 replaced — without pointing to §19, and §19.6 did not list it, though it says every statement §19 changes points there. (The finding placed the row in §4; it is §3.2's, under the quoted D1–D12.) | Text only: the row keeps Z3's words marked as Z3's and states OB-1 "since §19" (the top bar's branch when offered, else the caller's own HR branch when offered, else the first «الفرع» lists), with §19 among its places. | — (design text) | §3.2 (D1's row), §19.6 |
| 2 | «تعيين طاقم التسليم»'s header said «الفرع» opens on "the top bar's branch when offered, else the only one, else the reader chooses" — the rule §19 replaced — while the same file's §19 note said it opens on the context's default; that note and the shipment form's called the default "the caller's branch", though it can be the top bar's branch or the first listed. | Comments only (`AssignDeliveryCrewDialog.tsx`, `ShipmentFormDialog.tsx`): the header states OB-1 and that «الفرع» switches among several; both notes say "the context's default". | `secured-dispatch.spec.tsx`, `shipment-form-crew.spec.tsx` (source, a case each) | §19.5 |
| 3 | The server's own registry descriptions of `operations.crewDepartmentIds` ("whose employees ARE the operations crew", the fallback "whoever already holds a crew-requirements row") and `atm.maintenanceLeaderDepartmentIds` (its employees populate the ATM crew board and «القادة والأخصائيون», no title) still made the claim commit `092494ed` corrected in the System settings catalog. `GET /settings` sends them as `definition.description`, and the settings row prints that when the catalog lacks the key. | `operations.settings.ts`: the departments' employees holding a cash-transfer crew leader or specialist title (`isCitCrewJobTitle`) are the crew, the fallback those already on a crew-requirements row with one of these titles; `atm.settings.ts`: the leader pickers unchanged, the two ATM crew screens only an ATM crew leader or specialist title (`isAtmCrewJobTitle`), each in their branch. | `apps/api/src/modules/operations/operations.settings.spec.ts`, `apps/api/src/modules/atm/atm.settings.spec.ts` (new) | §18.5 (a note), §18.6, §18.7, §19.6, the Status line |

### Code review of §18 — 2026-12-06

Verified findings of a code review of §18 (S10). Each fix was written test first (the test seen
failing for the defect, then green). Where the text described the behaviour, it now says what the
code does.

| # | Finding | Fix | Test | Text changed |
|---|---|---|---|---|
| 1 | The specialists were matched by a prefix on their full names, so any title starting with «أخصائي نقل أموال» or «أخصائي صراف آلي» was crew — «اخصائى صراف الى ( صيانة )», «أخصائي نقل أموال متدرب», «اخصائى صراف الى - مشرف» — though none is among the owner's seven and he complained of more people than there should be. | `crewJobTitleKind`: the three specialist titles shown in full exactly («أخصائي نقل أموال», «اخصائى صراف الى», «اخصائى صراف الى ( تحميل )»), folded; a prefix only for the two cut off on his screen («اخصائى نقل اموال مندوب خ», «اخصائى صراف الى ( موتوسي»). | `crew-job-titles.spec.ts`: ten titles that only start with a specialist's name, or stop short of a cut-off one, move to the near misses; the cut-off ones continued stay crew | Status, §3.1, §5.4, §5.5, §5.6, §13.1 item 7, §18.1, JT-1, §18.3, §18.6, G-28; CHANGELOG |
| 2 | Two settings hints still said every employee of a ticked department is crew: «إدارات العمليات» («مَن يُعيَّن في إدارة مختارة يظهر تلقائيًا»), though a «سائق» hired there appears nowhere and its count counts the titled only (JT-4); and «موظفو الصراف الآلي — قائمة القائد», which named its departments' employees leaders and specialists on the two ATM crew screens, though only the ATM crew titled appear (JT-6). | `operations.crew.departments.hint` and `atm.settings.leaders.hint` reworded in both languages: the crew is the departments' employees who hold «قائد طاقم» or a «أخصائي نقل أموال» title; of the leader list's employees, the crew board and «القادة والأخصائيون» offer only an ATM crew leader or specialist title (the maintenance leader list unchanged, JT-10). Not in the finding and left as they were: the system settings' descriptions of the two keys (`systemAdmin.settings.descriptions.operations.crewDepartmentIds`, `….atm.maintenanceLeaderDepartmentIds`), which said the same of the crew — reworded since, with §19 (§18.5). | `operations-i18n.spec.ts`, `atm-i18n.spec.ts`: the two hints' words pinned in both languages | §10.14, §18.5, §18.6, App. A.1, App. A.4 |

### Code review of §17 — 2026-12-02

Fifteen verified findings of a code review of §17 (S9). Each fix was written test first (the test seen
failing for the defect, then green); a finding found not to be a defect says why. Where the text
described the behaviour, it now says what the code does.

| # | Finding | Fix | Test | Text changed |
|---|---|---|---|---|
| 1 | The unbranched board read by a desk who is not organization-wide dropped another branch's unheld roster van from its rows but named that van's roster drivers in `freeVehicles`. | `read()`: with `within`, a free car's `drivers` are named only when `listedDuty` lists its van. | `operations-crew-pickers.spec.ts` cases 16, 17 (a synthetic driver on PK-B02) | CP-10, `boardWithin`'s comment |
| 5, 9 | The saves checked the captain's HR branch (`OPERATIONS_CREW_CAPTAIN_OUT_OF_REACH`), so a captain seated on the desk's own row whom HR places elsewhere — listed by the board, offered by the three screens and proposed by «توزيع المحصنات» — was always refused. | `assertLegCrewInReach` asks the row's stored branch whenever the save newly takes the row or a captain on it; the shipment form asks the row only; `assertCaptainInReach` and the code removed. | cases 7, 9, 9b (a captain switch on another branch's row the leg rides → `ROW_OUT_OF_REACH`), 11 | CP-8, §17.3, §17.4, §17.5, `crew-pick-reach.ts`'s header, the CHANGELOG |
| 8 | `/directory` and `/attendance` without `branchId` had been narrowed too, changing «كشف الأطقم», «الطاقم الثابت», «إدارات العمليات», «حضور الطاقم» and «تسليم المحصنات»'s captain card, which the owner's question did not name. | Restored: both answer the whole company's people, whoever asks; the unbranched board alone is narrowed. | cases 17, 18; `operations-crew-branches.spec.ts` case 5 | CP-10, CP-11 (replaced), Status, governing rule, §1.4, §3.1, X-2, DC-1, §7.2, §7.9, §7.11, §12.3, §13.3, K-12, G-4 (open for the pool), §14.3 question 15 (new), §14.5, §16.3, the CHANGELOG |
| 15 | The board and pool queries' contract comments and `board()`'s said the unbranched reads were company-wide and read by the two dialogs. | Comments only (`operations.ts`, `crew.service.ts`). | — | §17.5 (the contracts file listed) |
| 2 | G-26 offered the owner "two reads and one save" as what still reaches every branch's crews, leaving out `GET /operations/assignments/route` and `PUT /operations/assignments/order`, which take any captain by an id from the client; and it wrote the leg save without its router prefix. | Text only: G-26 (both rows) counts three reads and two saves and names both, CP-12 and §17.3 list them with the legs, §14.3 question 14 asks about them, §7.9 splits out the route's read; the leg save is `POST /operations/assignments/shipments/:id/assign-pickup` everywhere. No code changed (not asked; the owner decides). | — | G-26, CP-12, §17.3, §14.3, §7.9 |
| 10 | «توزيع المحصنات» was split only in the browser: `GET /operations/secured/distribution` still sent a branch desk every branch's vans and captains. | `branchId` on the read (contracts); `distribution-reach.ts`: the branch checked against the crew reach, the branch board's rows kept, another branch's carrying van marked `otherBranch`, directions to unlisted vans dropped; without a branch, a crew desk who does not read the vault gets his branches' only. The page sends «الفرع» and lists what the server answers (`branchCrewIds`, `vansOfBranch` removed). | `operations-crew-pickers.spec.ts` cases 3, 3b, 19; `operations-distribution.spec.ts` (contracts); `secured-distribution-wire.spec.ts`; `secured-distribution.spec.tsx` («reads the branch's vans from the server») | the governing rule, §7.9, CP-3, CP-5, CP-12, G-26 (both rows), §17.5, the CHANGELOG |
| 3 | The shipment form showed «راجع القيم» for `OPERATIONS_CREW_ROW_OUT_OF_REACH`, not the §17.4 words. | `shipmentSaveErrorKey` returns null for it (`errorMessage` words it); not in `NOT_ABOUT_THE_VALUES`, which the branch form shares. The captain's code is gone (5, 9). | `shipment-form.spec.ts` | §17.4 |
| 6 | «نقل إلى…» offered a captain switch on another branch's van, which the save refuses. | `switchableCaptains`: none on an `otherBranch` van. | `distribution-branch.spec.ts`; `secured-distribution.spec.tsx` (source) | CP-5 |
| 7, 14 | «تعيين طاقم التسليم» said a pick was cleared «لأنه من فرع آخر» on moving to the branch of the row's own crew, which the key held while the boxes showed «اختر», and then opened on no crew. | `changeBranch` judges by what the boxes show (`chosen`) and goes back to the row's crew: `pickAfterBranchChange(shown, held)`. Finding 14's variant (keep the held key, say nothing when the key is the held crew) was not taken: when the boxes SHOWED the row's crew and the new branch lacks it, CP-4 says the line. | `distribution-branch.spec.ts`; `secured-dispatch.spec.tsx` (source; the screens' specs render statically, so the change itself is pinned in its pure function) | CP-4 |
| 12 | With no branch shown, «توزيع المحصنات» said «للعرض فقط — يتطلب التوزيع صلاحية تعديل الشحنات.» to a holder of that grant. | No day note while a holder of the edit grant has no branch shown; «الفرع»'s own line says why. | `secured-distribution.spec.tsx` (several offered; none offered) | CP-6 |
| 13 | The empty lines said the day had no crew where only the branch had none. | `noCrewForDay` and `dispatch.noCrew` reworded for the branch (reached only with one shown); `operations.distribution.noVansBranch` new for a split reader. | `secured-distribution.spec.tsx`, `secured-dispatch.spec.tsx`, `shipment-form-crew.spec.tsx`, `operations-i18n.spec.ts` | CP-6, §17.4 |
| 4, 11 | A failed branch-board read left «توزيع المحصنات» spinning for ever, with no error and no «إعادة المحاولة». | With finding 10 the page reads no branch board: the branch's vans come in the distribution read itself, whose failure shows the page's error with «إعادة المحاولة»; «الفرع» is drawn over that error so another branch can be chosen. | `secured-distribution.spec.tsx` («a failed read for the branch says so …») | CP-6 |

Fourteen verified findings of a code review of the whole work. Each fix was written test first (the
test seen failing for the defect, then green); the two test-only findings were checked by mutating the
line they guard. Where the text described the behaviour, it now says what the code does.

| # | Finding | Fix | Test | Text changed |
|---|---|---|---|---|
| 1, 3 | The D6 plan rules compared ids as sent; the save lowercases them only afterwards, so one person or van spelled in two cases passed them and was stored twice in a shift, a slot or a van slot. | `atmCrewPlanIssues` compares ids lowercased — the schema's `superRefine` and the web's pre-save check run it. | `atm-crew.spec.ts` (two cases); `atm-crew-board.spec.ts` case 11b | §8.1, §8.10 Ids, App. B.5, §12.1, §12.4 |
| 2 | The board read its head and its rows together, so a save committing between them could label old rows with the new version, and that draft's save undid the other desk's work without a 409. | `read()` reads the head first, then the rows and catalogs (as `map.service.ts` `zones()` and the CIT board). | `atm-crew-board.spec.ts` case 14b (a spy on `dayVersion`) | §8.6 step 2, §12.4 |
| 4 | Binning an off-roster van's evening row left its blank «صباحي» row, which the save then created. | `discardAtmRow` drops that unsaved blank off-roster main row with the evening row. | `atm-crew-plan.spec.ts` (three cases) | DA-8, §10.7, §10.9, §12.7 |
| 5 | The shift chip's list took no focus, walked by no arrow, and dropped the focus after a pick. | `ShiftChip`: focus on open, `walk`, focus back to the chip (`SectorPicker`'s pattern). | `atm-crew-board-page.spec.tsx` (source) | §10.9, §12.7 |
| 6 | «+» showed on a van the save refuses for a new seat (no longer ATM; off the roster in the workshop). | `canAddEvening(rows, row, workshop)` checks `isAtmVan` and the workshop; the page passes `workshopIds`. | `atm-crew-plan.spec.ts`; `atm-crew-board-page.spec.tsx` (render) | DA-9, §10.7, §12.7 |
| 7 | The swap moved an archived «القطاع» to another row, which the save refuses. | `SwapRules.fieldMayGo` (optional; CIT passes none) keeps it; refusals `archivedSector` / `archivedSectorPair`, words in both locales. | `crew-swap-model.spec.ts`; `atm-crew-board-page.spec.tsx` (source) | §10.12, App. A.3 |
| 8 | A new van-less row whose only change was its shift was counted and sent, and the server dropped it. | `isAtmContent`: a NEW van-less row needs a person or a field (the server's `isNothing`); a saved one keeps its shift as content. | `atm-crew-plan.spec.ts` | §8.7, §10.7, §12.7 |
| 9 | A van-less «مسائي» row showed a colour picker that did nothing and wore its type's tint. | The colour picker, the night tone, the colour marks and the chips' contrast follow `row.shift === 'evening'`. | `atm-crew-board-page.spec.tsx` (render) | DA-10, §10.9, §12.7 |
| 10 | The wrong-slot toast explained CIT's «قائد وأخصائي معًا», which ATM does not have. | `sayRefusal` explains with `atm.crew.refusal.person.WRONG_SLOT`; `ATM_WORDS` unchanged (four keys). | `atm-crew-board-page.spec.tsx` (source) | §10.10, App. A.3 |
| 11 | «حضور الطاقم», a cash-transfer crew screen, listed and counted ATM's staff. | Decision (b) below: the pool leaves ATM's staff out unconditionally, so `attendance()` → `directory(day)` never lists them. | both separation specs («حضور الطاقم» cases) | §7.11, §14.2 G-22, §14.5, §16.3, §16.6, §16.8 |
| 12 | «والعكس» after a reclassification: an ATM row keeps a van or person that left ATM while the CIT board takes it too. | **Not changed — recorded as G-24.** Two paths (hide on ATM as S8-7 hides on CIT; or a cross-board guard) change DA-14 and what the owner was told (§16.1 item 4); the owner's rule is not to guess. | — | §14.2 G-24, §14.3 11b, §14.5, §16.8 |
| 13 | No test held DC-6 on the CIT save (a branch desk addressing a row with no branch). | Test only. | `operations-crew-branches.spec.ts` case 17b (fails with `unattributed = true`) | §12.3 |
| 14 | No test held that an ATM save of branch A leaves branch B's rows of the date alone. | Test only. | `atm-crew-board.spec.ts` case 12, extended (fails with `liveForDate`) | §12.4 |

Two findings the verifier marked not a defect, decided by the implementing session:

- **(a) "The per-branch CIT board can be bypassed by omitting `branchId`."** No code change: the
  unbranched `GET /operations/crew-board` and `GET /operations/crew-board/directory` are the recorded
  exception G-4 (K-12; the governing rule names it) — today's behaviour for «تعيين طاقم التسليم», the
  shipment form and «توزيع المحصنات». It goes to the owner as question 1 of §14.3, which now says so.
- **(b) The owner's S8 words cover every cash-transfer screen that offers crew people**, not only the
  three crew screens: the subtraction of ATM's staff list is unconditional in `pool()` — the
  unbranched pool the two dialogs and «توزيع المحصنات» read, and «حضور الطاقم» (finding 11) — and the
  opt-in `withoutAtm` is gone (contracts, controller, service, web; refused now as an unknown key).
  «إدارات العمليات»'s card is unchanged (a ticked ATM department adds nobody). Tests: the separation
  specs (the dialogs' pool with a day and without, unconfigured / ticked / ATM's card ticking another
  department; «حضور الطاقم»; `withoutAtm` → 400), the no-ATM spec (both unbranched reads), CIT case 5,
  `operations-queries.spec.ts` (the crew list is the pool's read for no day). Text changed: the
  governing rule's exception, the out-of-scope list, X-2, §7.9, §7.11, §12.3 case 5, §14.3 question 1,
  §14.5, §16.1 item 5 (amended), S8-8, §16.3, §16.5, §16.6.

### Review — 2026-12-01

- **Date:** 2026-12-01. **Preset:** Full (`.claude/skills/design-review`). **Reviewers:** every
  reviewer ran as its own subagent type, with no fallback; the verifier of each pass was a `Plan`
  agent (read-only), given the drop rules (a)–(d) of the skill's step 5.
- **Stages A–C** (revision 1 → revision 2) — egm-zoom-out, egm-comprehension, egm-design,
  egm-structural, egm-style.
  - 75 reviewer items merged into 50 findings. **46 fixed** in revision 2.
  - Items 48–50 dropped by the verifier; the drops stand (48 also narrows DC-1's wording):
    - 48 — `PUT /requirements/:employeeId` stays company-wide: D2 keeps «كشف الأطقم» unsplit. DC-1's
      "every write is branch-checked" was overstated and now names the board's save only.
    - 49 — the setting's description in the settings UI (`operations.settings.ts:10-11`) stays true:
      the standing crew still reads empty as no filter (X-1).
    - 50 — `AtmCrewBoardDto` carries `today`, an ISO instant, and `past`: the pair `isCrewRecord`
      reads from a board (`lib/crew-record.ts:22-38`). Its `date` is `'YYYY-MM-DD'` because ATM keys
      days as strings (DA-1); CIT's `date` is an instant (`crew.service.ts:470`; §8.6).
  - **Reversed:** 47 — the reviewer asked for a boot back-fill instead of read-time attribution; the
    stage A–C verifier dropped it under (a) as an owner decision, but D2 is the implementing
    session's decision, not the owner's (§3.2). Adopted: `migrateCrewRowBranches` (DC-6, §7.4, K-11).
- **Stages D–E** (revision 2 → revision 3) — stage D: egm-zoom-out (the whole document, with stage A's
  findings); stage E: egm-implementation-readiness, egm-codebase-details, egm-style (§15 to the end).
  - 63 reviewer items (zoom-out 8, readiness 16, codebase 21, style 18) merged into 46 findings.
  - **Dropped, 2, both under (d)** — the claim contradicts the current code:
    - #15 (readiness R8, the S2 fixtures): the fixture vans and employees already share the fixture
      branch and every persona is granted at organization scope
      (`apps/api/tests/integration/operations-crew-plan.spec.ts:165, 171-200, 224-237`), so DC-8,
      DC-9 and K-3 change no persona (now said in App. C.1).
    - #23 (readiness R16, unchecked anchors): the anchors are correct (`i18n.ts:16478-16508`,
      `:34163-34192`; `errors.ts:138, 295`).
  - **Sub-claims dropped inside kept findings:** #31's half on drop 49, under (c) — it repeats drop
    49, already settled above; #40's `columns.actions` point, under (d) — CIT labels that column
    «اللون» too (`i18n.ts:13481, 31259`).
  - **Kept 44** (3 Blocker, 16 Major, 25 Nit): **42 fixed, 2 Nits declined.**
    - Declined #34 (T-6; zoom-out Z6, two pull requests): one pull request stays — the owner asked for both
      boards now and to merge when CI is green (§3.1); a revert of the squash commit is the rollback;
      a CIT-only rollback, if ever needed, is a targeted revert pull request of the CIT hunks (§2.4,
      §13.2 item 1; restated by re-run R4, below — not a revert of the S2–S3 files).
    - Declined #33 (T-7; zoom-out Z5, steering by line numbers): this is an implementation document for the
      next session, and anchors pinned at `20418203` are deliberate (the header's "Code anchors"). Its
      two cheap parts are fixed: the POST count names its noun (K-4, App. C.1), and B.7 points at
      `ROW_BAR`'s real lines and says the row's class is `cn(EVENING_ROW, ROW_BAR)`.
  - **Five of the implementing session's decisions changed** (the D–E triage's T-1…T-5), each
    recorded with its reason in §3.2's table and carried through every section, table, appendix,
    test case, i18n list and slice:
    - T-1 → "D1 — who may plan a branch": no rule added to `shared/base`; CIT's
      `cashCrewPlansInBranch`, ATM's `keyReachesBranch`; `branchChoices` takes a predicate (R-2, DC-4,
      DA-2, DA-23, K-3, §7.1, §8.5, App. B.1–B.2, §12.2, §12.3 case 4, §12.4 case 6).
    - T-2 → "D8 — who is ATM in HR": one setting, `atm.maintenanceLeaderDepartmentIds`, read as the
      leader list reads it (R-5, DA-19, §5.5, §8.4, §9.2, §10.14, App. A.4, K-10).
    - T-3 → "D4 — CIT people": no cross-module setting read; the ATM-name exclusion on the fallback only
      (R-4, DC-9, DC-10, DC-17, §5.4, §7.6, §7.11, §12.3 cases 15 and 18).
    - T-4 → "D8 — branch links on the board's rows": rows read through `branchesFiledAs`, the version
      the board branch's own head; the move does not carry the crew collections (X-9, DA-18, §8.2, §8.6–§8.7,
      G-20, G-21, F-6, §12.4 case 4).
    - T-5 → "D1 — ATM reads": `branchId` required on the reads (DA-2, §8.5, §8.8, §12.4 case 3).
  - **Owner question added:** §14.3 question 13 — one ATM-staff setting for the leader pickers and
    the crew board. Not blocking; the default, one setting, is applied.
  - **Where each kept finding was fixed:** #1 §11.3, S4; #2 and #19 — no setting is added (R-5), so
    `SettingsPage.spec.tsx` and `settings-catalog.ts` are untouched, and S0 says "no change to existing
    behaviour"; #3 §11.1 (workforce reset), S4, App. C.1; #4 R-2; #5 and #6 R-5, §8.4; #7 DC-17; #8
    X-9, G-21; #9 §10.4, §12.8, App. A.3; #10 §15 (one path per file, "(new)", no globs); #11 §12.8;
    #12 §15 (one template; hooks per slice, §10.6); #13 §13.3; #14 §8.3, §12.2; #16 §8.1, B.5; #17
    §8.1, B.5, §12.4 case 11, §12.7; #18 §15 ("Files more than one slice edits"); #20 App. A.1
    (`branchSelect`), A.3 (`{{van}}`, `short.leader`, `refusal.OUT_OF_REACH`), §10.1, §10.9; #21 S5,
    S6; #22 "Renumbering" below; #24 App. C.1 row S2; #25 §12.9; #26 §11.1, App. C.1 row S4; #27 X-14,
    §6.3, App. C.3; #28 B.3; #29 B.4; #30 §10.9, B.7; #31 §8.6 and drop 50 above; #32 App. C.0; #35
    §8.5, §12.4 case 3; #36 DA-18, G-20; #37 §15's Gate; #38 App. A's preamble and `atm.crew.viewOnly`;
    #39 `atm.crew.saved`; #40 App. A's key notation; #41 App. A.1 (exact `errors.ts` lines) and A.3
    (the unchanged shared keys named); #42 App. C (edited and unedited columns, nouns and starting
    values); #43 App. C, §15 ("unedited by this commit"); #44 B.2; #45 and #46 this log.
- **Re-run** (the skill's step 7, the one permitted; on revision 3) — reviewers egm-zoom-out (the
  whole document) and egm-implementation-readiness (§15 to the end); the verifier applied the drop
  rules (a)–(d), and none dropped anything (a 0, b 0, c 0, d 0).
  - 16 reviewer items (zoom-out 6, readiness 10), no duplicates: **16 findings — 3 Blocker, 1 Major,
    12 Nit. Dropped: 0.** Written «re-run Z1…Z6» (zoom-out) and «re-run R1…R10» (readiness).
  - **Sub-claims refuted inside kept findings, 2:** re-run Z6's "§13.2 only says never `own`" — it
    already named branch scope for a branch desk and organization for HQ; re-run R8's "`test:unit`
    runs `src` with no database" — specs under `src` start an in-memory Mongo
    (`apps/api/src/modules/fleet/violations/violation-period.spec.ts:19`).
  - **Verifier's verdict before the fixes:** not ready until re-run R1–R3 and Z1 are fixed.
  - **All 16 fixed** in revision 3; after the fixes the design is **ready to implement**. **No open
    findings.**
  - **Five more of the implementing session's decisions changed** (re-run Z1, Z2, Z3, R1, R3), each
    recorded with its reason in §3.2's second table.
  - **Where each was fixed:**
    - re-run Z1 (Major, `filedAs` on the board and the save): §2.2, X-9, §8.1, §8.2, §8.5, §8.6 (the
      DTO), §8.7 (the schema, step 1, the window left), §8.8, §10.7 (`toAtmPlan`), §10.12, §12.1,
      §12.2 (`crew-board.spec.ts`), §12.4 case 4 (both cases), App. A.3 (`ATM_CREW_PLAN_STALE`'s
      words).
    - re-run Z2 (a kept row keeps its `branchId`): §8.2, §8.7 (whole-day semantics, step 10), G-21,
      §12.4 case 4.
    - re-run Z3 (no home step in `branchChoices`): §7.1, App. B.2, §12.2 (`branch-choices.spec.ts`),
      §12.4 case 3.
    - re-run Z4 (DC-17's own read): DC-17, §5.4.
    - re-run Z5 (§1.2 says what the save checks): §1.2 item 1.
    - re-run Z6 (finer `atmCrew.plan` grants plan nothing): §13.2 item 4.
    - re-run R1 (Blocker, the census): §10.1 (no `BOARD_REMEMBERED`; each page's own
      `REMEMBERED_FILTERS`), §10.2, §10.5 (COVERED names the excluded params: `['date']`, `[]`),
      §12.7, S3, S6 and S7 Files, App. C.2, App. C.5.
    - re-run R2 (Blocker, pinned specs): §7.10 and §10.2 (the tags go first on the van's second
      line, so `crew-vehicles.spec.ts:156-158` stays unedited), §10.1 step 6 (`mayPlan` kept
      verbatim, `branchCanPlan` joins `canPlan`), §10.2 (each changed line, within the print width),
      §10.6, §12.5, S1, S3 and S7 Files, App. C.2 (`crew-drag.spec.ts:407-411`,
      `crew-plan.spec.ts:921`, `crew-slot-picker.spec.tsx:604, 619-622`,
      `crew-round32.spec.tsx:324`), App. C.3 (`catalog-filters.spec.ts:195, 196, 201, 206`), App.
      C.5 (`settings-leaders.spec.tsx:219-221`).
    - re-run R3 (Blocker, a van Fleet does not know): §7.6 (7e), §8.7 step 4 (ATM answers the same),
      §12.3 case 13, App. C.1 row S2 (`:2179`, the R24 id hoisted from `beforeAll`, the `NOT_ACTIVE`
      loop kept).
    - re-run R4 (bisect and the CIT-only rollback): §2.4, §13.2 item 1, §15's opening, the #34 line
      above.
    - re-run R5 (the registry spec reads literal pairs): §11.3, S1 and S4 Files and Tested by, App.
      C.1 rows S1 and S4, "Files more than one slice edits".
    - re-run R6: S5's Tested by. Re-run R7: §12.2's header. Re-run R8: §12.2's title and its Seam
      column. Re-run R9: S4 Files, App. C.1 row S4 (`atm-indexes.spec.ts`). Re-run R10: §2.3 (both
      automation patterns, verbatim).
  - **Owner question 13** (§14.3 — one ATM-staff setting for the leader pickers and the crew board):
    applied with its default (one setting, `atm.maintenanceLeaderDepartmentIds`) and reported to the
    owner.
- **Status: the review is complete** — stages A–E and the re-run; §15's Gate is open.

### Moved here from revision 1's body

- **Withdrawn or closed:** C-5 (the ATM section read the top bar as D1's selector; withdrawn by R-1).
  Old G-5 ("ATM's set must return every branch copy"; closed by R-5). GAP-A1 ("a branch selector on the
  ATM page too?"; closed by R-1). GAP-A10 («القطاع» names the map's zones and the new list; known and
  chosen, R-13 covers it).
- **The two drafts' positions** (revision 1's §D.3 columns, now §4.2): R-1 — the CIT draft used an
  in-page selector, the ATM draft the top bar. R-2 — CIT: `keyActsInBranch` (ATM's act-at-home rule
  promoted); ATM: `keyReachesBranch`. R-3 — CIT: `fleet/catalogs/operation-kinds.ts`; ATM:
  `vehicle-kinds.ts` with an `override`. R-4 — CIT: an `operations/atm-boundary.ts`; ATM: "Operations
  cannot import ATM". R-5 — CIT: ATM must return every branch copy; ATM: raw ids. R-6 — the two drafts
  listed spec edits as a whole; now per slice. R-7 — CIT: no signal; ATM: a branch signal. R-8 — CIT:
  no manifest change; ATM: one bump. R-9 — D2's "standing crew not split" against DC-12. R-10 — CIT:
  day-wide numbering; ATM: not stated. R-11 — both drafts left the Excel file name without the
  branch. R-12 — neither draft checked the other board for the same person. R-13 — neither draft
  raised the two meanings of «القطاع».
- **Renumbering:** revision 1 had D-C1…D-C17 and D-A1…D-A24. D-C1…D-C16 kept the CIT draft's
  DC-1…DC-16 and D-C17 came from R-5; D-A1…D-A21 kept the ATM draft's DA-1…DA-21 and D-A22…D-A24 came
  from R-1, R-2 and R-10. Revision 2 writes them DC-n and DA-n again (see below).
- **Superseded in revision 2:** the promoted `keyActsInBranch` (then `crewActsInBranch`, R-2; itself
  superseded in revision 3, below); `operations/atm-boundary.ts`, its lint block,
  `atm/leaders/leader-source.ts` and its cycle pin, and old risk K-5 (the two-way module edge) (now
  R-4); raw ATM crew ids (old D-A19 and R-5; widened in revision 2, raw again in revision 3 as the
  leader list's reading); `attributeDayRows` and the read-time attribution (now the back-fill, DC-6);
  `cash.rule` in the board answer (no reader); the deploy groups S0 / S1 / S2+S3 / S5 / S4+S6+S7 (now
  one pull request, §13.2); ATM's `crewAvailabilityOn` and uncoded-car imports from Operations (now
  contracts and `platform/directory`, §8.3).

### Superseded in revision 3 (stages D–E and the re-run)

Every symbol below is gone from the design; it is named only where the record of the change needs it
(§2.4's alternatives, §3.2's tables, this log).

- **T-1:** `crewActsInBranch` and its spec `crew-acts-in-branch.spec.ts`, its note on the two
  headers (`shared/base/branch-scope.ts`, `atm/shared/branch-scope.ts`), and `branchChoices`' `planKey`
  argument → CIT's `cashCrewPlansInBranch` in `operations/crew/crew-branch.ts`, ATM's
  `keyReachesBranch`, and a `canPlan` predicate.
- **T-2:** the setting `atm.crewDepartmentIds` (`AtmSettingKeys.CrewDepartmentIds`) and its
  declaration; the card variant `'crew'` of `LeaderDepartmentsCard` and its mount on
  `AtmSettingsPage.tsx`; `GET/PUT /atm/leaders/crew-departments` and `crewDepartments` /
  `saveCrewDepartments`; `useAtmCrewDepartments` / `useSaveAtmCrewDepartments`;
  `atm/crew/crew-departments.ts` and `atmCrewDepartments()`; the contracts functions
  `atmDepartmentSource` and `atmCrewDepartmentSource` and their spec; the `MANAGED_ELSEWHERE` row; the
  `SettingsPage.spec.tsx` edit; the i18n keys `systemAdmin.settings.keys.atm.crewDepartmentIds`,
  `systemAdmin.settings.descriptions.atm.crewDepartmentIds` and `atm.settings.crewDepartments.*`
  (with `widened`) → the leader list's own source over `atm.maintenanceLeaderDepartmentIds`.
- **T-3:** `resolveAtmCrewDepartmentIds()`, the `SETTING_UNKNOWN_KEY` probe and G-19 →
  `atmNamedDepartmentIds()` on the unconfigured fallback.
- **T-5:** the ATM reads' fallback to the work branch (`readBranch`) and `ATM_WORK_BRANCH_REQUIRED` on
  them → `branchId` required.
- **Also replaced:** `atm.crew.short` with `{{what}}` → `atm.crew.short.leader` and CIT's two
  specialist words; `isCalendarDay` (never defined) → `isYmd`.
- **Re-run:** `BOARD_REMEMBERED` (re-run R1) → each page's own `const REMEMBERED_FILTERS = [...] as
  const;`; `branchChoices`' home step (re-run Z3) → none (since §19, OB-1, the home step is back, after the
  top bar's branch, and the first offered after it); the re-filing of a kept ATM row under the
  board's branch (re-run Z2) → a kept row keeps its `branchId`; `useOperationsCrewBranchDirectory`'s
  `enabled` argument (re-run R2) → enabled when the day and the branch are both known; "a revert of
  the S2–S3 files" (re-run R4) → a targeted revert pull request of the CIT hunks.

### ID changes (revision 2 → revision 3)

- New: X-14 (the tab goes last), G-21 (the branch move and the crew collections), F-6 (its
  follow-up). §14.3 question 13 is new.
- Retired: G-19 (the CIT board no longer reads ATM's departments; its row is kept in §14.2, marked
  retired). No ID was renumbered.
- Reworded under the same ID: R-2, R-4, R-5, R-12; X-3, X-4, X-9; DC-4, DC-9, DC-10, DC-17; DA-2,
  DA-18, DA-19, DA-23; K-3, K-9, K-10; G-18, G-20; F-4.
- §9 is now the roles screen only (§9.2 points at the existing card); §10.14 records that the settings
  page gains no card; Appendix C gains C.0 (contracts).
- The re-run added no ID and renumbered none: its findings are named «re-run Z1…Z6, R1…R10» (ID
  legend). Reworded under the same ID by the re-run: X-9, DC-17, G-21; §3.2 gains its second
  table, and §12.2 a Seam column.

### ID and section renames (revision 1 → revision 2)

- Corrections: C-1→X-6, C-2→X-7, C-3→X-8, C-4→X-9, C-6→X-10, C-7→X-11, C-8→X-12, C-9→X-13 (C-5
  withdrawn). X-1…X-5 kept.
- Designer decisions: D-C1…D-C17 → DC-1…DC-17; D-A1…D-A24 → DA-1…DA-24.
- Gaps (one prefix): G-1…G-4 kept; G-6→G-5, G-7→G-6, G-8→G-7, G-9→G-8, G-10→G-9;
  GAP-A2…GAP-A9 → G-10…G-17; GAP-X1→G-18; GAP-X2→G-19; G-20 new.
- Risks: K-1…K-4 kept; K-5 removed; K-6→K-5, K-7→K-6, K-8→K-7, K-9→K-8; K-9…K-12 new.
- Sections: §1 kept and extended; §2 Architecture new; Decisions D.1–D.2 → §3.2, §4.1, D.3–D.5 →
  §4.2–§4.4; old §2→§5 (its §2.6 → §2.3), §3→§6, §4→§7, §5→§8, §6→§9, §7→§10, §8→§11, §9→Appendix A,
  §10→§12 (its per-spec lists → Appendix C), §11→§13, §12→§14, §13→§15.

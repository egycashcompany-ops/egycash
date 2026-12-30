# The licence import — a button on both registers

## Why this document exists

The two licence registers are filled from paperwork that arrives as Word files: «بيان كشف السلاح»
and «بيان كشف المزاولة», one per branch, straight from the Interior Ministry's own sheets. Until
now the only way in was `npm run import:licences`, a command run from a machine that holds the
database connection. The owner asked for the obvious thing instead (2026-12-29):

> أعمل زرار Import زى بتاع الـ HR
>
> و خلي بالك ان هيبقا فالصفحه بتاعت رخص اسلاح و الصفحه بتاعت المزاوله

So: a button on **both** registers, the HR roster import's shape, and the run happening on the
server where the database already is. The command stays for an operator sitting at a machine that
has the connection; this adds the way in that does not need one.

This document is the agreed shape, settled with the owner before any of it was built. It supersedes
nothing: `docs/12-planning/security-module-design.md` holds the module's design, and this is the one
screen that design does not cover.

## 1. What arrives

Eleven files in the set the registers were first filled from — four weapon sheets, seven practice
sheets — each a Word document holding one table per branch. Two facts about them shaped everything
below:

- **They are Word, and they will stay Word.** Of the twenty-nine files the owner has sent for these
  registers, not one was a spreadsheet. A button that only took `.xlsx` would hand him a conversion
  chore every month, so this one reads `.docx`.
- **A sheet is one branch.** Importing a set means eleven uploads unless the dialog takes several
  files at once, so it takes several.

The weapon sheets and the practice sheets are separate documents, which is why one button per
register is the honest arrangement rather than one button that sorts them out: the page the operator
is standing on already says which register they mean.

## 2. Where the button lives

`PageHeader` carries an `actions` slot distinct from its `toolbar`, and that is the right home: an
import is an ACTION, not a filter or a summary. It also keeps the two pages consistent without
disturbing what each header already has — the practice page's row of stage badges, the weapon page's
breadcrumb trail.

```
SecurityWeaponLicensesPage · SecurityProfessionalLicencesPage
└── PageHeader
    └── actions
        └── Can  (the import permission)
            └── Button  sm · secondary · upload icon  →  opens the dialog
```

Gated with `<Can>` the way the roster import is, and on a key of its own rather than on
`weaponLicense.edit` or `professionalLicence.edit`: one upload writes across every branch in the
register, which is a different amount of authority from correcting one row. `employee.importRoster`
is separated from `employee.view` for the same reason.

The dialog is lazy-loaded from the page, as `RosterImportDialog` is.

## 3. The dialog

ONE component serves both registers — `LicenceImportDialog`, taking `register: 'weapon' |
'practice'`. The steps are identical and only the columns differ; two components would be two places
to fix the same bug.

```
Dialog  (dismissOnOutsideClick={false})
├── 1. Pick the files
│   └── FileUpload  ·  .docx, several  ·  one line naming which sheets this page takes
├── 2. While it reads
│   └── Spinner  with the file names
├── 3. The preview — counts, as cards
│   rows read · holders matched · to write · already right · repeats skipped · needs you
├── 4. “Needs you” — one line per row
│   the name as the sheet wrote it  →  the suggested employee, code and branch  ·  a tick
│   the ticked ones ride along on apply
├── 5. “They disagree” — the register says one thing and the sheet another
│   listed, never written
├── 6. “Could not read” — rows with a cell that would not parse
└── 7. The foot
    ├── Button  apply  (primary · disabled until a preview exists)
    └── Button  close  (secondary)
```

`dismissOnOutsideClick={false}` is not decoration. The roster dialog carries a spec pinning it,
because a click that missed the panel used to throw away an upload somebody had just waited on.

### The states

| State | What stands there |
| --- | --- |
| Empty | The picker and the one line about which sheets. Nothing else. |
| Reading | A spinner with the file names. |
| Failed | The error inside the panel, **and the files still selected**, so a retry costs one click instead of picking them again. |
| Applied | The same counts, now reading as what happened. The dialog stays open to be read. |

### The two-step contract

The files are posted **twice**: once as a preview that writes nothing and reports exactly what it
would write, and once for real after somebody has looked at that and said yes. The same `File`
objects are posted both times, so the run cannot differ from the preview that was agreed to, and
nothing is held on the server in between. This is the roster import's own arrangement, for the
roster import's own reason: one upload writes across a whole register with no undo.

### How an unresolved name gets resolved

The matcher resolves a row by four forms of the name and then stops — exactly one employee, or
nothing is written — and that rule is not loosened by this screen. What the screen adds is the
other half: for every row the matcher could not settle, it shows the nearest employee it found, with
the code and the branch, and the operator ticks the ones that are right.

A tick is a DECISION and is recorded as one: `licence-import/decisions.ts` already refuses a
decision aimed at a row the matcher resolved, and refuses a code the directory does not hold. The
screen is a way of writing those decisions, not a second matcher.

This is the part the command line solved with a decisions file, and the part that matters most: on
the set the registers were filled from, the name alone resolved 835 of 1 025 rows. The remaining 190
were nearly all one man under two spellings — a surname the sheet dropped, one letter written
differently — and each needed a person's eye, not a looser rule.

**Where the names beside a held row come from, and why it is a separate file.** The two holds are
different questions. An AMBIGUOUS row's candidates are the matcher's own — the people who really do
answer to that name, one of whom is certainly the man. An UNMATCHED row has none by construction:
nobody answers to the name, so there is nothing to look up. `licence-import/suggest.ts` goes looking
for near-misses instead, down a ladder tried most-exact-first and stopped at the first rung that
finds anybody:

| | The rung | What it catches |
| --- | --- | --- |
| 1 | the spaceless names, one a prefix of the other | a name the station cut short, or one HR holds with a surname the sheet left off |
| 2 | the spaceless names within two letters | a spelling, a dropped hamza, one letter mistyped |
| 3 | word for word in the same position, each within one letter, last on last | a middle name written differently |
| 4 | the same, HR allowed extra words in the MIDDLE | HR holds five names and the sheet wrote four of them |
| 5 | the same, HR allowed to CONTINUE past the sheet's last word | **the commonest case of all** — the station writes the first three or four of a six-name chain |
| 6 | the same, with one of the sheet's words allowed to land nowhere, three still landing | a family name the station wrote differently, or two names in the other order |

A word is compared with its definite article taken off — a family name written «الـ…» on one side
and bare on the other is one family name — and «عبد الله» is joined back to «عبدالله» before
anything is counted. Every rung needs three names on the sheet's side: two names begin the names of
dozens of men here, and five of them beside one row is a list somebody scrolls past rather than a
question anybody answers.

**Rungs 5 and 6 are why this is a separate file from `match.ts`.** Each is wrong often enough that
nothing may be written on it and right often enough that a reader recognises the man at a glance —
which is a great deal of value as a suggestion and none at all as a match. The only thing keeping
the two apart is which file the rule is written in, so the rule is written here.

Measured against the owner's own answers rather than against itself — the 189 rows he confirmed by
hand are the key — the ladder puts the man he picked FIRST for 187 of them, offers a wrong name
ahead of the right one for none, and answers 186 of the 188 held rows with exactly one name. It
costs under a second against 2 986 employees. The one row it cannot answer has a shape worth
recording: the sheet and HR agree on the opening names and then disagree about where «ابو» belongs,
HR joining it to the family name and the sheet to the word after it, so neither lands on the other.

**So a held row with no suggestion takes a typed employee code** (D-9). «Almost every row» is not a
design, and a row that cannot be answered at all is a licence that cannot be filed. The code goes
into the same map a tick does, so the server checks it exactly as it checks a tick and refuses one
no employee holds.

## 4. The practice licence's stage

A practice licence is not a row of data; it is a process with six stages:

> لم يبدأ ← المستندات جاهزة ← مقدَّمة للقسم ← تحت الفحص الجنائي ← **صادرة** / مرفوضة

and the contract is emphatic that only the transition map may move one along that chain. `plan.ts`
honours this and sets no status at all, which left a real problem: of the 774 practice rows in the
owner's set, **764 carry a licence number and 765 a date of issue**. They are issued licences, in
his hand, on paper. Imported with no status they would all sit at «لم يبدأ», and the stage badges
the practice page counts would read 774 at «لم يبدأ» and none issued — the register telling a lie
about documents that exist.

Put to the owner as a choice between leaving the stage alone and letting the import set it, he chose
the second (2026-12-29: «ب»).

**So the import sets «صادرة» on a row that carries both a licence number and a date of issue, and
leaves every other row where it found it.** The ten rows with no number stay «لم يبدأ», because
nothing has in fact been issued for them.

Why this does not undo the rule it looks like it undoes: the transition map exists so that nobody
skips the paperwork by pressing a button. Importing a licence that already exists on paper is not
skipping the paperwork — it is RECORDING HISTORY, which is a different act, done under a different
permission, by somebody holding the sheet. The code says so where it does it.

## 5. What the import does not do

- **It does not move a weapon licence's anything.** Weapon rows have no chain to move along.
- **It does not delete.** A row in the register that the sheet does not mention is left alone: a
  sheet is one day's paperwork, not a census.
- **It does not overwrite a value with a different value.** Where the register holds something and
  the sheet holds something else, neither is written and the row is reported — `plan.ts`'s second
  rule. One of the two is out of date and the code cannot know which.
- **It does not write a licence twice.** A sheet that repeats a licence — the owner's set repeats 16
  of them, ten three times over — has its copies after the first reported and skipped, judged on the
  holder and the reading rather than the text, so two spellings of one man count once.
- **It does not invent a holder.** A row whose name matches nobody, and that nobody has ticked, is
  reported and left out. The register is keyed to an employee; there is no row to write without one.

## 6. The server

```
POST /security/licences/import
  authenticate
  authorize(<the import key>)
  upload: multer memory storage, several .docx, a size cap
  handler: a thin adapter over licence-import/run.ts
```

In memory and never spooled to disk, for the roster import's reason in its own words: writing a file
with hundreds of people's names onto the server's disk to read it back a line later would leave a
copy of the sheet lying around for no gain.

## 7. What already exists

Most of this is wiring. The parts that do the thinking are built and under test:

| Piece | Where | State |
| --- | --- | --- |
| Reading Word tables | `modules/compliance/documents/preview.ts` | exists — JSZip, zip-bomb guards, a deadline |
| Reading a row and its dates | `licence-import/reading.ts`, `dates.ts` | exists, specced |
| Resolving the holder | `licence-import/match.ts` | exists, specced |
| What to write, and what never to overwrite | `licence-import/plan.ts` | exists, specced |
| The operator's decisions, and repeated rows | `licence-import/decisions.ts` | exists, specced |
| The run itself | `licence-import/run.ts` | exists |
| Upload, cap, permission gate | `employee.routes.ts` → `rosterUpload()` | the pattern to copy |
| The dialog | `RosterImportDialog.tsx` | the pattern to copy |

New: a reader that turns the sheets' tables into rows, the route and its permission, the dialog, and
the report's contract.

## 8. Decisions

| | Decision | Why |
| --- | --- | --- |
| **D-1** | The import sets «صادرة» where a row carries a licence number and a date of issue | The owner's choice (2026-12-29, «ب»). Recording a licence that exists on paper is not skipping the transition map; 764 of 774 practice rows are issued licences. |
| **D-2** | `.docx`, and several files at once | Twenty-nine files from the owner, not one a spreadsheet; a set is eleven sheets, and eleven upload-preview-apply cycles is not a feature. |
| **D-3** | One button per register, on the page the operator is already standing on | The weapon sheets and the practice sheets are separate documents; the page says which register is meant without the import having to guess. |
| **D-4** | The button sits in `PageHeader`'s `actions`, not its `toolbar` | An import is an action. It also leaves the practice page's stage badges and the weapon page's breadcrumbs undisturbed. |
| **D-5** | Its own permission key | One upload writes across every branch in the register — a different authority from correcting one row, as `employee.importRoster` is from `employee.view`. |
| **D-6** | An unresolved name is resolved by a tick in the preview, recorded as a decision | The matching rule is what stops a legal document being filed against the wrong man, so the screen adds a person's judgement rather than a looser rule. |
| **D-7** | Preview and apply post the same files; nothing is held between them | The run cannot differ from the preview that was agreed to. |
| **D-8** | Near-misses for an unmatched row are suggested from their own file, on rules `match.ts` may not use | A rule wrong one time in fifty is worth a great deal as a suggestion and nothing as a match. Without it the screen offers nothing for 189 of the owner's 190 held rows and the button cannot finish the job it exists for. |
| **D-9** | A held row with no suggestion takes a typed employee code | The ladder answers 187 of 189 and will not answer everything. A row nobody can answer is a licence nobody can file; the server validates a typed code exactly as it validates a tick. |
| **D-10** | Two rows of ONE upload about one holder are folded into one licence, before the register is consulted | Learnt from the first real import (2026-12-30): nine people ended with two rows, because both registers are read once into a snapshot and the second row of a pair was planned against a register from before the first was written. Folding first makes it impossible rather than catching it afterwards; a field the two rows disagree on becomes a conflict and neither value is written. |

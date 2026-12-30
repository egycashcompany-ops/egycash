# Compliance and Risks — «القوائم السلبية» (design and delivery record)

Module `compliance`. A folder of «الملفات» ([design](compliance-files-design.md)) may open on a
table of the negative lists instead of on its files. Delivered with the code it describes; each
section is cited from the code as `§n`.

## 1. What was asked

The owner, 2026-12-30, with a picture of the folder «القوائم السلبية» and the workbook filed in it:

> أنا محتاج الملف يبقي مش مجرد ملف .. ولكن لكون جدول بـ Form input + إمكانية Bulk Upload وبردو لما
> أضغط على زرار فوق شكل الفولدر يظهرلى نفس شكل الفورلدر المرفق دا … كمان عايز فلتر + إمكانية طباعة
> الفلتر

and then:

> بردو الجدول مش أى حد هيشوفه فقط المسموح لهم مثل الملف بالظبط ولكن مع إمكانية إدخال بيانات والتعديل
> عليها (كل شخص هيشوف بياناته فقط) .. لكن مدير إدارة الألتزام والمخاطر فقط هيشوف كل حاجة

| # | Requirement | Where |
|---|---|---|
| R1 | The folder opens on a table, with a form for a row | §2, §4, §8 |
| R2 | A bulk upload from Excel | §6 |
| R3 | A button above the folder still opens the folder as it was | §8 |
| R4 | A filter, and a printed page of what it finds | §5, §8 |
| R5 | Only the people the folder is shared with reach the table | §3 |
| R6 | They enter rows and change them, each seeing their own alone | §3 |
| R7 | The manager of the department sees everything | §3 |

**Which folders.** `table` on a folder: `negativeLists`, or null for one that opens on its files. It
is a tick in the folder's form. The folder the owner had already made is found by its name at the
first boot and opens on the table from then on (`folders/table-migration.ts`); each folder is
settled once, so what the form then says is never undone by a later boot. Turning the table off
hides it and keeps its rows. Deleting the folder takes the rows out of reach with it, and the
question asked first says how many they are.

## 2. The lists and their rows

Three lists, as the department's workbook has three sheets; the names, the columns and their order
are the workbook's (`COMPLIANCE_LIST_FIELDS`):

| List | Columns |
|---|---|
| `persons` | name, other name, national number, passport, nationality, case, listing decision, publishing date, issue |
| `entities` | name, country, name in English, name in the country's language, case, Gazette issue, updates |
| `companies` | name, commercial register, head office, case, Gazette issue, updates |

A row is one document in `compliance_list_entries`: `folderId`, `list`, `ownerEmployeeId` (§3),
`values`, and what is read out of the values when they are written — `key`, `nameKey`, `searchText`,
`days`, `firstDay`, `choices` — so a filter reads fields and never parses text. **A cell is kept as
the list was published**: stars where digits are hidden, a decision and its extensions each on a
line. Only the name is required, and a dash or a row of stars is not one.

**What makes two rows one** (`complianceEntryKey`): a person's name, national number and case, since
the lists name a person once per case; an entity's or a legal person's name. Compared folded, so
«أ» and «ا» or a doubled space are one spelling. `ux_owner_key` holds it, per folder, list and owner.

## 3. Who sees a row

- **The table opens as the folder does**: `getReadable` first, so somebody off the folder's list is
  answered 404, exactly as for the files, and so is a folder with no table.
- **`ownerEmployeeId`** is the person who entered the row — the employee, not the login, as
  everywhere in this module. A person on the list is sent the rows that are theirs and no others.
  The rule is one filter, `visibleRows`, that every read starts from and no query can widen.
- **Nothing says that somebody else's row exists.** Another's row is a 404 to an edit; duplicates and
  an upload are compared with the caller's own rows; the choices of a filter are read from them; who
  entered what, and how many rows a folder holds (`tableRows`), are sent to the manager alone.
- **The manager** is the holder of `complianceFile.manage`. They see and change every row, with who
  entered it. What they enter or upload is the department's: `ownerEmployeeId` is null, so it does
  not leave with whoever held the post.
- **Deleting a row is the manager's alone.** The others were given «إدخال بيانات والتعديل عليها».

So the rows the manager uploads are seen by the manager alone. Somebody the folder is shared with
who should read the whole list opens the workbook itself, while it is filed in the folder. The page
tells them so (§8).

## 4. The form

The list's own columns. An edit sends the cells whose text changed, under the version the form opened
on. When somebody saved the row meanwhile, the save is refused, the form reads the row by itself —
their change may have moved it off the page behind — and goes on from it as it now is, with this
person's changes still in it; saved again, both changes stand. A box typed in and put back as it was
is no change, and never undoes theirs. A row deleted meanwhile says so. An answer that arrives after
the form was closed neither closes nor changes the one opened since.

A publishing date typed in the form has to hold a day that can be read, or the date filter would never
find the row; a workbook's is only reported (§6), since it was published so, and stops nobody
correcting the rest of its row.

## 5. Reading and filters

- `search`: every word, anywhere in the row's text, folded and with the spaces of a name taken out. A
  letter drawn out («محـمد») or two joined in one sign are undone on both sides, as the row's key undoes
  them: a gazette sets names so, and a name on the list must be found by its plain spelling. A whole
  national number also finds the hidden one that shows its first or last four digits: it may be
  that person, and the person reading decides. A search with no letter or digit in it finds nothing.
- a value of nationality, country, case or decision, offered from the rows the caller sees;
- a period: a row is in it when **any** day it names is — its publishing or an extension;
- for the manager, who entered it, or the department;
- ordered by name, by the first day named, or by when it was entered.

`print` answers the same filters with every row they find, up to 10,000, and with how many that is:
when it is more, the page says it holds only the first.

## 6. The bulk upload

One `.xlsx`, up to 20 MB and 20,000 rows a sheet, read by the module's own workbook reader under its
own limits (`readWorkbook`): several times the department's workbook, and small enough that a crafted
one cannot hold the server.

- **A sheet is known by its headings**, wherever it stands and whatever it is called; a title above
  them and a note under a heading are read past. Hidden sheets are not read.
- **Read twice.** The first call writes nothing and answers what the workbook would do; the second
  sends the same file with `apply`. The browser holds the file between the two, so nothing of it
  waits on the server.
- **Set against the caller's own rows**: a new one is added, one with a changed cell corrected, an
  equal one left. An empty cell never clears a stored value.
- **Reported, not guessed**: a row with no name, one repeated in the workbook or one with a cell past
  its length is left out; a date that is not read is kept and said; so are the sheets and the filled
  columns nothing reads. No cell is ever stored cut short.
- **A number Excel made a date of** — «8-2017» typed in an ordinary cell becomes the first of August —
  is no longer in the workbook as it was typed. A real date in a column that says no day therefore
  leaves its row out, with the reason; a text that reads as one does not. The rows of that name are not
  counted as missing from the file, and when it is the name that was made a date, no row of the list is.
- **Never read in part.** A workbook past a limit is refused: a list cut short looks like rows taken
  out of it.
- **`removeMissing`** also deletes the department's rows the workbook no longer has. The manager's
  alone, never ticked beforehand, with their number beside it; a person's rows are never touched, nor
  is a row somebody changed after it was compared.
- **The folder is asked again** once the workbook is read and before every 500 rows written: a person
  taken off its list, or a folder deleted, stops the upload there.
- One audit row says what was written, of an upload that stopped too. Sent again, the same workbook
  writes the rest and repeats none.

«تحميل النموذج» in the dialog is a workbook with the three sheets and the headings the reader knows,
its columns set to text, so that Excel leaves a decision's number and a date as they are typed.
Some programs write each Arabic letter by its number (`&#1605;`); the shared `decodeXml` reads those
as well, for every module that reads workbooks through it.

## 7. API

Under `/compliance/folders/:id`, by either page key, but for the deletion:

| Method | Path | |
|---|---|---|
| GET | `/entries?list=` | a page of rows, with §5's filters |
| GET | `/entries/options?list=` | what the filters offer |
| GET | `/entries/print?list=` | every row found, and how many |
| GET | `/entries/:entryId` | one row as it now is |
| POST | `/entries` | `{ list, values }` |
| POST | `/entries/import` | multipart `file`, `apply`, `removeMissing` |
| PATCH | `/entries/:entryId` | `{ values, version }` |
| DELETE | `/entries/:entryId?version=` | `complianceFile.manage` |

Refusals of its own: 409 `COMPLIANCE_ENTRY_DUPLICATE`; 422 `COMPLIANCE_IMPORT_UNREADABLE`, with
`unreadable`, `noList` or `tooLarge`. Audited as `compliance.listEntry`. For realtime the topic takes
`complianceFile.manage`: the others join no room, and their page reads again when it regains focus,
as the files' does.

## 8. The page

`/compliance/files/:folderId`. The shelf opens it for a folder with a table, and carries **«ملفات
المجلد»** above that folder's drawing: it opens the folder's dialog as it has always been — its files,
who it is shared with, the upload, its edit and its deletion. The page has the same button.

- a tab for each list, in the address as `tab`. The browser remembers each tab's page size and order,
  and **not what was looked for**: the memory is the browser's, and a name or a case searched by the
  manager would open in front of the next person to use it. A change of tab takes the filters off, so
  that a case chosen on one list never empties another;
- the table in the board frame, with a running number, the list's columns, and for the manager who
  entered each row. For anyone else a line above the rows, and on the printed page, says that they are
  their own, and that a name missing there may still be on the department's lists: somebody who looks a
  person up and finds nothing must not take that for an answer;
- «طباعة»: a page of its own in the company's look, with the folder, the list, the filters in words
  and the count above the rows. A column no row fills is left off. It is the module's own copy of the
  look of HR's attendance report, since a module imports no other's code.

The seen report («اطّلع n من m») counts files. Opening the table is not an opening of the workbook
filed beside it, and is not recorded as one.

## 9. Tests

- Contracts: the columns and their lengths, the days read from a text, the keys, the search words.
- API unit: who a filter reaches, hidden numbers, the reader (headings, notes, dates, limits, letters
  written by number), the plan.
- API integration (`tests/integration/compliance-negative-lists.spec.ts`, real HTTP, RBAC and Mongo):
  the folder settled once; 404 for a stranger on every route; a person who never meets another's row
  in the list, the print, the choices, a refusal or an upload; the manager's reach; the version; the
  upload written, repeated, with rows removed, beside somebody's edit, and stopped half-way by the
  person leaving the folder.
- Web: what the address asks, what an edit sends, the empty workbook against the reader's headings,
  the printed page, what the table offers to whom, the button on the shelf, an upload's report.

# Security Administration — delivery plan

**Date:** 2026-11-30 · **Owner of the answers:** EGYCASH · **Design:**
[security-module-design](security-module-design.md) ·
**Decision:** [ADR-042](../03-decisions/ADR-042-weapon-licences-leave-the-employee-record.md)

This is the *order of work* and the *decision queue*. What each slice contains is
[§11 of the design](security-module-design.md#11-delivery-slices); what the entities look like is
§3. Neither is restated here.

It exists because the design's slice table says "SEC-2 onwards each wait on a question in §9", and
that reading is **too pessimistic**. Re-reading §4 against what SEC-1 shipped, a substantial part of
the licence packet is not blocked on anything. §3 below is that finding; §5 is the work it unblocks.

---

## 1. Where this stands

| Slice | State |
|---|---|
| SEC-1 | ✅ The module, its manifest, and «بيانات الموظف الرئيسية» read through the directory seam |
| SEC-1b | ✅ That screen, its route, its navigation row and its bilingual strings |
| SEC-3 | ✅ «رخص السلاح»: the collection, the register's API, ADR-042, the platform seam, HR's contract variable switched to it, and the backfill CLI |

Everything else is ahead. Nothing is deployed: SEC-3 sits on `claude/ecms-security-qh12d7` with no
pull request, which is why §2 is the first section and not the last.

---

## 2. The one time-sensitive thing: releasing ADR-042

ADR-042 splits the field move into **expand → migrate → contract** so a rollback never needs a
database rollback. Between the first two steps there is a window where HR's `officer.weaponLicense`
can still be edited while Security's collection is authoritative, and the two can disagree. The
window is **not open yet**, because nothing is deployed. It opens the moment SEC-3 does.

Closing it is a sequence, not a slice:

| # | Step | Who |
|---|---|---|
| 1 | Merge and deploy SEC-3. `db:sync-indexes` runs in Railway's pre-deploy, so the four indexes are built before the api starts | — |
| 2 | On the service shell: `node apps/api/dist/weapon-licence-backfill.cli.js` — **dry run**. Read the plan it prints: holders found, rows it would file, rows it would skip, rows it cannot map | me, then you read it |
| 3 | Same command with `--write`. Rows are attributed to the seeded administrator unless `--actor <userId>` names somebody | me |
| 4 | Answer **Q8** (below) about the «motorcycle» rows, then re-run `--write` to pick them up | you, then me |
| 5 | SEC-3b — freeze HR's field. Then run the backfill once more, to catch anything typed into HR between steps 3 and 5 | me |
| 6 | SEC-3c — remove the field from the model, the DTO and the import vocabulary | me |

Steps 2–4 take minutes. **Step 5 is what shuts the window**, so it should follow the SEC-3 deploy
by days, not weeks — which is why it sits above the new screens in §5's order even though a screen
is the thing you would see.

The backfill is re-runnable on purpose: it is keyed on (employee, ownership), so a second run writes
nothing it already wrote and never overwrites a correction a clerk made in the new register. Running
it again is the documented remedy, not a risk.

---

## 3. What is NOT blocked — the finding

The design marks SEC-2 as waiting on Q3 and Q6. Splitting it shows that only part of it is:

**Documents 1–4 of the packet print exactly four facts per person** (§4): الاسم، الرقم القومى،
العنوان، الوظيفة. SEC-1 already answers all four — the name and the address from
`DirectoryEmployee`, the national ID from `DirectoryIdentityFacts`, the job from the organization
catalogue. **Nothing new is collected to produce them, and no licence state is printed on them.**

So the four letters can be written now, as a print-only slice, against the register that already
exists. They need:

- the owner's four layouts reproduced verbatim, the way `hiring-papers.ts` holds his fourteen
  hiring papers (824 lines for fourteen — these four are the same shape of work);
- `platform/pdf`, as `contract-pdf.ts` uses it;
- one Files category, `security-licence-documents`, following `ensureEmployeePhotoCategory`;
- the batch/single pair treated as **one template with a different row set** (§4 consequence 2),
  because document 1 *is* document 2 with more rows.

What stays blocked is the licence **entity and its lifecycle** — the `extractionStatus` column whose
vocabulary is Q3, and the `kind` whose two words are Q6. A letter does not print either.

This is a re-slice, not new scope. §11 of the design is updated to match: **SEC-2a** is the four
letters, **SEC-2** keeps the entity and the lifecycle, **SEC-2b** keeps the relatives form.

---

## 4. The decision queue — seven questions, yours to answer

Grouped so they can be answered in one sitting. Each row gives the **smallest answer that unblocks
the work**, and what I will assume if the answer does not come — where an assumption is safe. Where
it is not safe the row says so, and that slice waits.

The questions are written in Arabic because they are addressed to the owner; his own words appear in
«...» as everywhere else in these documents.

### 4.1 Blocking a slice that is otherwise ready

| # | السؤال | أصغر إجابة تكفى | إن لم تأتِ إجابة |
|---|---|---|---|
| **Q8** | حقل السلاح في ملف الموظف يأخذ ثلاث قيم: `personal` و `company` و**`motorcycle`**. وورقة «رخص السلاح» فيها نصفان فقط: «عهدة الشركة» و«شخصى». فما هي الـ `motorcycle`، وإلى أي نصف تنتمي؟ | كلمة واحدة: «عهدة شركة» أو «شخصى» أو «شيء آخر وليست رخصة سلاح» | تبقى هذه الصفوف في حقل الـ HR القديم دون نقل. لن أصنّفها بالتخمين: تصنيفها «عهدة شركة» يعني أن الشركة مسؤولة عن سلاح ليست مسؤولة عنه، وتصنيفها «شخصى» يعني إخفاءها |
| **Q3** | «موقف إستخراج الرخصة» — العمود موجود في ورقتك، أما مفرداته فغير موجودة. التصميم يقترح ست حالات: لم يبدأ ← المستندات جاهزة ← مقدَّمة للقسم ← تحت الفحص الجنائي ← صادرة ← مُجدَّدة، وبجانبها: مرفوضة | المفردات التي تستخدمها فعلًا، بأي ترتيب. وإن كانت الستّ صحيحة فكلمة «تمام» تكفي | يتوقف SEC-2 (كيان الرخصة ودورة حياتها). لن أختار مفردات ستُطبع على شاشة وفي تقارير ويصعب تغييرها بعد ذلك |
| **Q6** | «مؤمنة» و«مؤقتة» — الكلمتان تظهران على **رخصة السلاح ورخصة مزاولة المهنة** كلتيهما. فما الفرق بينهما عندك؟ | جملة واحدة | رخص السلاح تعمل بالكلمتين كقائمة من قيمتين (ADR-042 سجّل أن هذا غير متوقف عليك)، والذي يتغير هو نصّ المساعدة على الشاشة فقط. وSEC-2 يأخذهما بالشكل نفسه |

### 4.2 Blocking the most sensitive thing in the module

| # | السؤال | أصغر إجابة تكفى | إن لم تأتِ إجابة |
|---|---|---|---|
| **Q7** | «نموذج أقارب طالب الترخيص» يجمع **الأرقام القومية لأشخاص لا يعملون في الشركة**: الإخوة والأعمام والأخوال وأزواج الأخوات. والرخصة تُجدَّد كل بضع سنوات، أما النموذج فيُعبَّأ مرة واحدة. فإلى متى تُحفظ هذه البيانات؟ وإلى متى يُحفظ سجل دخول الزائرين، وهو يحمل أسماءهم؟ | مدة لكل منهما: «سنتان» أو «خمس سنوات» أو «حتى ترك الموظف للشركة» | **يتوقف SEC-2b، وهذا قراري.** كل كوليكشن آخر هنا يحمل حقائق عن موظفين لدينا؛ هذا وحده يحمل بيانات أشخاص لا علاقة لهم بالشركة. ولن أفتح كوليكشن لها قبل أن يكون معروفًا متى تُمحى |

### 4.3 Blocking the gate logs and the dashboard

| # | السؤال | أصغر إجابة تكفى | إن لم تأتِ إجابة |
|---|---|---|---|
| **Q4** | «رفع البطاقة» — هل **يأخذ** الحارس بطاقة الزائر ويعيدها إليه (أي علامة واحدة)، أم **يصوّرها** (أي ملف مرفوع)؟ | «يأخذها» أو «يصوّرها» | يتوقف SEC-5. الفرق بين الاثنين هو الفرق بين خانة اختيار وبين تخزين صورة بطاقة رقم قومي لزائر، وهذا قرار يتعلق ببيانات شخصية لا تفصيلة شاشة |
| **Q5** | «تحت الإصلاح» في تقرير المعدات — هل هي حركة ثالثة (دخول / خروج / تحت الإصلاح)، أم حالة تبقى فيها المعدّة بين خروج ودخول؟ | «حركة ثالثة» أو «حالة للمعدّة» | يتوقف جزء المعدات من SEC-5. ويمكن أن يسبقه جزء الزائرين وحده إن أردت |
| **Q2** | «إجمالى عدد المواقف الأمنية» — رقم في تقاريرك لا شاشة له ولا كيان. فهل هو **سجل حوادث أمنية** (كيان جديد)، أم **عدّ نقاط الحراسة** (سؤال عمليات أو حضور)؟ | «حوادث» أو «نقاط حراسة» | ينزل SEC-6 بستة تقارير من السبعة، ويبقى السابع فارغًا مكتوبًا بجانبه أنه ينتظر إجابة. ولن أخترع كيانًا من اسم عمود |

---

## 5. The order I propose

Blocked slices are left out of the numbering until their answer lands.

| # | Slice | Why here | Size |
|---|---|---|---|
| 1 | **Release SEC-3** — merge, deploy, backfill dry run, `--write` | §2. The window opens when it deploys, so everything after it is measured from here | — |
| 2 | **SEC-3b** — freeze HR's field, re-run the backfill | Shuts the drift window. Small and dull, and it is the step that is easy to postpone and expensive to have postponed | ~150 lines |
| 3 | **SEC-3w** — the «رخص السلاح» screen | The first thing you will actually see from SEC-3. Its API, its i18n keys and its permissions all exist | ~450 lines |
| 4 | **SEC-2a** — the four letters | §3. The biggest piece of value that waits on nothing | ~600 lines |
| 5 | **SEC-4** — the attachments screen and the `employee-documents` seam | Waits on no question (§10 D2 is decided); it needs a new platform seam, which is the only reason it is not earlier | ~500 lines |
| 6 | **SEC-3c** — remove `officer.weaponLicense` | Last of the ADR-042 three. Deliberately after the screens: there is no hurry once the field is frozen, and a removal is cheapest when nothing has changed around it | ~100 lines |
| — | SEC-2 | needs **Q3** (+ Q6 for the help text) | — |
| — | SEC-2b | needs **Q7** | — |
| — | SEC-5 | needs **Q4**, **Q5** (+ Q7 for the gate log) | — |
| — | SEC-6 | needs SEC-2…SEC-5, and **Q2** for the seventh report | — |

Sizes are the diff I expect, for the <500-line review guideline — a template-heavy slice like SEC-2a
runs over it the way `hiring-papers.ts` does, and that is reviewed as data, not logic.

**If every question is answered, the whole module is six more slices after #1.** If none is, four of
them still ship (#2–#5 and #6) and the module stops with the register, the letters and the
attachments working — which is most of what the department does on paper today.

---

## 6. Side item: the four presentation decks

Not module work, listed so it is not forgotten. The four `.pptx` decks (security EN/AR, lifecycle
EN/AR) carry **wrong statistics**: the repository was still being checked out when the first counts
were taken, so roughly half the codebase was not counted. Every wrong figure was an
**understatement** — 95,000 lines against 295,472 actual, 7 modules against 10, 148 collections
against 223, and nine more.

**No wrong figure reached the repository** — not the docs, not the code, not a commit message. The
error is in the four files and in what was said in chat.

The generator scripts were in the session scratchpad and are gone, so rebuilding a deck means
rewriting its generator: roughly half a session per deck, less if all four share one rewritten
generator. **Waiting on your answer:** all four, or only the one you are presenting next?

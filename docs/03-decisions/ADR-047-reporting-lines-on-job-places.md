# ADR-047: A job place may carry a reporting line, and other flows read it

**Status:** Accepted (the owner approved the behaviour on 2026-12-23; design review recorded in
[reporting-lines-design.md](../12-planning/reporting-lines-design.md) §10) · **Date:** 2026-12-23 ·
**Amended:** 2026-12-24 (a place may answer to several) · **Relates to:**
[ADR-030](ADR-030-requisition-names-its-placement.md) (no seat or headcount entity),
[ADR-031](ADR-031-org-units-defined-once-declared-per-branch.md) (the company catalog) · **Supersedes in part:**
[ADR-038](ADR-038-job-titles-placed-in-the-structure.md)'s "these job places describe the structure; no other flow
checks them"

## Context

ADR-038 let a job title name its places in the company structure and said that nothing else reads them. Who manages
whom was recorded elsewhere: one login id on each employee's file, set by hand and empty for everybody, and lists of
named officers who settle absences.

The owner asked to say it once, by job and not by person, on the org chart: «لأ أنا عايز أحدد مسميات وظيفيه مش أشخاص …
عايز نظبط دا من خلال شجرة الهيكل التنظيمي». The same line decides who settles an absence, who approves a leave first,
and who shows as «المدير المباشر».

## Decision

**A job place may carry a reporting line: the job places it answers to, with optional exceptions per branch. A person's
managers are the people who hold those places, computed when they are needed and stored nowhere.**

- **The line is on the place, not on the title.** One title in two sections answers to two different heads.
- **It may name several places** (the owner, 2026-12-24: «عايزك تسمح بإن المسمي الوظيفي يتبع أكثر من مسمي أخر»). They
  count alike: the holders of all of them are the managers, any one decides, and a request goes up only when nobody in any
  of them can. A branch's exception replaces them there.
- **It names places, never people.** Whoever holds a superior place is the manager, from the day they hold it. The
  holders in the employee's own branch come first; with none there, the holders elsewhere if one branch has them all; of
  several, any one decides. Otherwise that place is vacant for that employee, and when every place named is, the next
  level up answers.
- **It is acyclic in every branch.** A save that closes a loop, by any of the places named, is refused.
- **A place that others answer to cannot be removed.** Moving it inside its department keeps its identity and its line.
- **One resolver** answers for every reader (leave, punch corrections, absences, reviews, notices, the profile). A flow
  does not walk the lines itself, and does not read `employment.managerId` for this question.
- **Exceptions to the chart are explicit:** a personal line on one employee, or an exception group for people with
  nobody above them. Both are data somebody wrote, shown as such.
- **Lines route nothing until they are switched on**, once for the company, when the chart has been filled in.
- **What ADR-038 decided otherwise stands.** Places are still not enforced on registration, transfer, promotion or
  hiring, and still carry no headcount, seat or vacancy. "Vacant" here means that nobody holds the place today; it
  reserves nothing.

## Consequences

- ✅ A hire, transfer or promotion changes the managers of everyone concerned with nobody editing them.
- ✅ One edit on the chart reaches absences, leave and the profile together.
- ⚠️ Where a person sits now matters. An employee whose title is not placed in their department has no line, and their
  requests go to HR as before. The profile says so.
- ⚠️ A chart edit changes who may decide other people's requests. It takes its own permission
  (`jobTitle.manageReporting`), is audited, and cannot give the editor reports of
  their own.
- ⚠️ Reading a manager costs a pass over the employed people. That is right for a company of under two
  thousand; a much larger one would need a stored answer, and a new ADR.

## Alternatives considered

- **Store each employee's manager and refresh it.** Rejected: the answer changes for people nobody touched, and a missed
  refresh routes a request to the wrong person.
- **Put the line on the job title.** Rejected: a title in two sections could not answer to two heads.
- **Keep the lines in a collection of their own.** Rejected: moving or removing a place has to carry or guard them in
  the same transaction.
- **Have every place named approve in turn**, when a line names several. Rejected: a second holder of one place has
  always been enough by themselves, and a sequence of approvals is what the approval chains are for.
- **Use the platform's approval chains.** Rejected for this question: a chain's step is a permission and a reach, which
  is right for money and says nothing about who manages one employee.

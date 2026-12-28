# HR home page — `/hr-dashboard`

The HR manager's home page, asked for by the owner («عايزك تعمل Dashboard لـ مدير الـ HR وريني الأول») and built
as the sample they approved («ابني لوحة HR»). Route `/hr-dashboard`, menu row «الرئيسية», first in Human Resources.

It owns no data. **Every figure is counted by the read that serves the list it opens**, so the number on the page and
the number of rows behind it are one count.

## 1. Who sees what

`hrDashboard.view` opens the page and gives no figure by itself. Each panel rides the permission of the lists it
counts, under the data scope of that permission, and a panel its reader may not see is not asked for.

| Panel                                                     | Permission                                                                                                                                                                                                                              |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Employees, needs follow-up, twelve months, movements      | `employee.view`                                                                                                                                                                                                                         |
| Came, not in yet, off, and the day's columns by branch    | `attendance.view`                                                                                                                                                                                                                       |
| Fingerprints of nobody we know                            | `attendanceDevice.view`                                                                                                                                                                                                                 |
| Awaiting a decision, per row                              | `leave.approve`, `jobOffer.view`, `attendance.decideRegularization`, `employeeLoan.view`, `jobRequisition.view`. Leave and regularizations are the reader's own queues, so a manager with no grant sees the row while their team waits. |
| Recruitment, per stage                                    | the stage's own, as in the sidebar's counters                                                                                                                                                                                           |

The update grants `hrDashboard.view` to no role.

## 2. What the figures mean

- **Employees** are the company's own (`origin` recruitment or direct). Somebody else's staff working here are on the
  daily sheet and not in the headcount.
- **The day** puts everybody on the daily sheet in one part (`HR_DAY_PARTS`): came (a mission is work), off, not in yet,
  no fingerprint on a machine and no phone registered, and — only while working times are in force — no schedule. «لم
  يحضروا بعد» reads «لم يُسجَّل حضورهم» once nobody is still expected.
- **Attendance** is came ÷ due, as on senior management's screens. Somebody with nothing registered is due like
  anybody else, and their number is written beside the rate.
- **Late** is shown while working times are in force.
- **Needs follow-up** counts people in service. Probation includes one already past its end with no decision.
- **Hired and left** are people, each once a line: somebody hired twice in twelve months is one person in the total and
  one in each of the two months.
- **Turnover** is those who left in the twelve months ÷ those employed now. A department is one line whatever its
  branches, as in every HR filter. When one of its branch copies is closed its figures open no list, because the list
  cannot be asked for a closed unit.
- **A decision** is late (red) after 7 days; **a hiring stage** is slow (amber) when somebody has waited over 14 days.
  Ages are Cairo days since the request was filed: a requisition's from its creation, a loan's from its submission.
- **Movements** are the latest to take effect up to today: hired, rehired, transferred, confirmed, left. Somebody who
  did not pass probation left, by termination.

## 3. The department filter

One department, every branch of it the reader is shown, remembered between visits. It narrows the people and the day. What waits for a
decision, recruitment and the unknown fingerprints stay the whole company's and say «كل الإدارات» meanwhile.

## 4. What the lists gained

A figure needs a list that can be asked the same question.

| List                                  | Address                                                                 | Meaning                                                               |
| ------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `/employees`                          | `attention`                                                             | «يحتاج متابعة», always offered and remembered                         |
| `/employees` (all, or those who left) | `hiredfrom` `hiredto` `leftfrom` `leftto` `exittype` `service`          | when somebody came or left, how, and after how long; not remembered   |
| `/attendance/daily`                   | `show=came\|anyLate\|notCome\|off`, `registered=any\|none`              | the page's parts of the day; not offered, shown and cleared once used |
| `/applicants`                         | `cf` `ct`                                                               | the days they applied, in Cairo; not remembered                       |
| `/job-requisitions`                   | `status`                                                                | opens the list at a status                                            |

The employees' Excel file and the daily sheet's print and Excel follow the same filters.

## 5. Reads

`GET /api/v1/hr/dashboard/` `today`, `people`, `turnover`, `moves` (each takes `departmentId`), `waiting`,
`recruitment`, `unknown-fingerprints`. Each is asked for apart. One that fails says so where its figures would stand
and never reads as 0; the rest of its panel stays.

A change made by anybody marks the figures it moves stale at once and re-reads them at most every 30 seconds
(`invalidation-registry.ts`); the page also re-reads itself every five minutes, since people become late by the clock.

## 6. Left out

Payroll, training, performance, medical insurance and contracts, as agreed with the sample.

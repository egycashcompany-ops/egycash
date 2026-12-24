# IT — Taking leavers off the fingerprint machines: the queue

How «فحص من انتهت خدمتهم» (IT › أجهزة البصمة, `/it/fingerprint-machines/leavers`) removes people from
the machines, one after another, and puts them back. The code is
`apps/api/src/modules/it/fingerprint-fleet/leavers.service.ts` (the queue and its rules),
`removal-queue.ts` (when a queue stands still, how long is left) and `fleet.service.ts` (what is handed
to a branch server, and what times out).

## 1. Why ECMS keeps the queue

On 2026-12-24 about 500 people were removed at once from two machines and most rows failed. ECMS made
one command per person on the spot and handed over twenty at every report, so within a minute the
branch server held them all. A machine does one person at a time, several seconds each, and the
branch program (1.1.3 and older) gives up on whatever has waited more than two minutes.

So the rest wait in ECMS, where nothing expires.

## 2. One removal, start to finish

| Status                         | What it means                                                                     | Locks the row |
| ------------------------------ | --------------------------------------------------------------------------------- | ------------- |
| `scheduled`, `pendingApproval` | The automatic mode planned it: the grace period, or a run over its limit          | No            |
| `skipped`                      | An admin told the automatic mode to leave this person                             | No            |
| `waiting`                      | In ECMS's queue. Never expires                                                    | Yes           |
| `backingUp`                    | The machine was asked for the fingerprints (`export_person`)                      | Yes           |
| `commanded`                    | The backup is kept and sealed, and the deletion was asked for (`delete_person`)   | Yes           |
| `done`, `failed`, `cancelled`  | Over. It is history, whatever it says: the machine's own list says who is on it   | No            |

- **How many at once, per machine:** 10; 3 while its branch server is on 1.1.3 or older, or reports no
  version (`itFpRemovalsAtOnce`). A restore is not counted.
- **The rules are read again** (exited, not rehired, not an admin, no scan in the last 14 days, the id
  still theirs) before the backup and before the deletion, and once more when a command that was made
  earlier is handed over (`notToHandOver`). A person they no longer allow is closed as `cancelled`,
  with the reason.
- **No backup, no deletion.** The deletion is only ever made from a removal that holds its own backup.
- **One at a time per person per machine:** `ux_open_removal` refuses a second open removal. Asking by
  hand for somebody the automatic mode had planned or was skipping closes that one («Asked for by hand
  instead») and starts a new one.

## 3. What times out, and from when

| Command                             | Ends after                             | Counted from                           |
| ----------------------------------- | -------------------------------------- | -------------------------------------- |
| A removal's, made and not handed over | 2 minutes, back to the queue           | when it was made                       |
| A removal's, handed over, no answer | 15 minutes, back to the queue          | when it was handed over                |
| A removal's, taken                  | 6 h 30, or 30 minutes with no answer about any removal from that machine; back to the queue | when it was handed over |
| A restore's                         | 15 minutes; 2 hours once taken         | when it was made; when handed over     |
| Any other                           | 15 minutes; 2 hours once taken         | when it was made                       |

The branch program's own «did not pick this up» goes back to the queue as well. The fifth in a row
fails that person: «The branch server did not get to this in time. Nothing was deleted. Try again.»

## 4. When a branch or a machine goes away

The machine's queue pauses and nobody fails. The page says which it is: the branch server is offline,
its connector is not running, the machine does not answer, or it is turned off there. A machine that
did not answer is tried every two minutes with one person, and an answer opens its queue again. One
that is missing from its branch server's reports is waited for, for an hour; after that, or when
somebody took it off, its people fail and say so.

**A green live light is no proof that a machine answers.** A try that came to nothing counts against
the person only when the machine answered somebody else since they were last tried, or when they are
among the last three and that happened to them before (`isTheirOwn`). Five of those in a row and that
person fails, alone.

**A deletion that worked and whose answer was lost** is asked for again after thirty seconds. By then
the machine's new list, or its answer «nobody with that ID», says that the person is off it, and the
removal ends as done with its fingerprints kept.

## 5. Stop and «Retry all failed»

- **Stop** cancels who has not started, and those in progress finish. A deletion the machine had
  already done when it was stopped is written down as done.
- **Retry all failed** takes the failed rows of one machine, or of the list on screen. The server
  first answers how many would go and why the others would not (`preview`), and writes nothing. The
  press then uses the same queue and the same checks. A failed removal with a later one is left alone.

## 6. Put back, and removed again

- A person put back is on the machine and is ticked, selected and removed like anybody else. Removing
  them again makes a new removal with its own backup; the earlier one keeps its backup and its
  restores.
- They can be put back from their last removal that kept a backup.
- **The automatic mode leaves them** until an admin removes them by hand or presses «إلغاء الاستثناء»
  (`autoSkipClearedAt`). This is worked out from the removal, not stored: it holds for everybody put
  back before 2026-12-24 too. A later removal by hand that failed or was stopped changes nothing about
  it; one cleared after that is looked at again like anybody else. Nor does one that found the person
  off the machine already (`itFpTookNobodyOff`): it took nobody off, so it never stands in for the
  removal that did.
- Putting a person back once more, and failing, leaves them put back.

## 7. What the page reads

`GET /removals/live?since=` answers each machine's numbers and the removals changed since, worked out
from the stored rows on every call; a refreshed page or another person's shows the same. The time left
comes from the last 20 finished ones, and is not shown before three have. `GET /removals?search=`
finds one person past the newest five hundred.

`message` is kept in English and `itFpRemovalReason` (contracts) gives each one its code; the page
writes the code in the reader's language and shows the branch server's own words under «التفاصيل». A new
message needs its code and both texts: the specs fail without them.

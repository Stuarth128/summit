# Missed tasks: what the app does today, and a proposed recovery flow

Status: **proposal, with three rules approved by the owner on 28 December 2026 (below). Nothing is built, and
nothing is to be built until Gate B3's three-day check and its clean-up are complete and an explicit reviewed
handoff says to start.** (On 30 December the owner set B3's idle validation to the one-day and three-day checks;
if a seven-day check is separately decided, see the note under "Implementation sequence".) This branch (`claude/missed-task-recovery-plan`, from `main` at v12)
holds this one document. Examples are made up.

## What happens today when a scheduled task is missed

Read from the v12 code (`js/core.js`, `js/views.js`, `js/pages.js`, `js/main.js`) and the sender in the private
repository. An occurrence is a task on a date; the only records are `done:<date>:<task>` (1, or 0.5 for the
low-energy version) and `skip:<date>:<task>`.

| Where | What actually happens |
| --- | --- |
| The day itself | Same-day nudges exist: before a timed task, 20 and 60 minutes after its time, "still open" in the late afternoon, and time-left messages at night. |
| After midnight | **Nothing.** Today opens on the new day. Yesterday's open task is not shown, not mentioned and not asked about. There is no "missed" state: it is simply an occurrence with no `done` record. |
| Finding it again | Only by stepping Today back a day, or Plan, then that day's pill. It can be ticked there. That writes `done` for the original date with no sign it was settled late, and awards full XP. |
| Plan | The day pill is coloured "none" or "part". No text, no list, no ageing. |
| Weekly review | A percentage and a verdict ("under 70%…"). It does not list what was missed or ask what to do about it. |
| Streaks and goals | The task's streak breaks silently. A goal or course that the task feeds just does not move; nothing connects the gap to the missed session. |
| Skip | `skip:` is honoured by the schedule, the widget and the sender, but **no screen writes it**. There is no way to say "not doing this one". |
| Reschedule, shrink | Do not exist. The low-energy version exists only on the day, when the day is marked low. |
| Nudges | Nothing ever refers to a previous day's open task. The only next-day messages are about not opening the app at all. |
| Time zone | The app uses the phone's local date. The sender uses the time zone in the profile. They disagree when travelling. |

So the report is accurate: a missed session just sits in the past, and the app neither asks nor adjusts.

## Approved by the owner, 28 December 2026 (08:41 Honduras time)

Exactly as proposed:

1. **Moving holds the streak only if the moved occurrence is completed before the task's next scheduled
   occurrence.** Otherwise the streak breaks at the original date.
2. **Skipping neither grows nor breaks the streak.** The skip stays visible.
3. **The existing morning nudge includes one concise clause** when something is unresolved. No new notification
   type, no repeats.

Conditions on the work, when it starts: implementation of R1, R2 and R3 on an isolated branch; free options
only; the made-up acceptance cases below verified before any deployment is asked for. The other rows of
"Honest numbers" remain recommendations until confirmed.

## Principles

1. **Ask once, in the app, at the next check-in.** Not a badge, not a stream of notifications.
2. **The person decides.** Nothing is marked done, moved or dropped without a tap.
3. **History stays true.** The original occurrence keeps its date. What was decided, and when, is recorded
   beside it. Stored facts and worked-out numbers stay separate, as XP already is.
4. **One occurrence, one identity.** Saturday's session and next Saturday's are different things. Settling one
   never touches the other, and a move never creates a second task.
5. **Quiet by default.** A decision ends the matter. No decision ages out of Today into the weekly review; it
   does not keep interrupting.

## Proposed flow

**An occurrence becomes "unsettled"** when its day has ended, it has no `done` record and no decision. Worked out
from records every time; never stored.

**Today shows one compact review card** above the next action, only when something is unsettled:

> From Saturday · 1 of 2
> **Evening class, 10:00** · feeds "Finish the course"
> [ I did it ] [ Move it ] [ Do a smaller version ] [ Skip ] [ Later ]

| Choice | What it records | Effect |
| --- | --- | --- |
| I did it | `done:<original date>:<task>`, with a mark that it was confirmed afterwards | Counts on the day it was done. Full credit. Streak repaired. |
| Move it | A decision on the original occurrence: moved to a chosen day, optionally a time. The picker offers the next few days with what is already on them | It appears on the target day as "moved from Saturday". Done there, it counts on the day it was really done. The original day still shows it as moved, not done. |
| Do a smaller version | Same as Move, to today, flagged small. Uses the task's own short version if it has one, otherwise asks for one line | Counts as a half, like the existing low-energy version. |
| Skip | `skip:<original date>:<task>` with an optional reason (a few fixed choices and free text) | Leaves that day's total. Shown and counted as skipped in the weekly review. |
| Later | A snooze on the card, not on the occurrence | Hidden until the next day. Allowed twice per occurrence. |

**Ageing.** Items are offered oldest first, one at a time. After two snoozes, or seven days unsettled, an item
leaves the Today card and is listed only in the weekly review as "unresolved". It is never converted into done
or skipped by the app.

**Weekly review gains one section, "Left open":** every occurrence from the week that was missed, moved, shrunk
or skipped, each with its age and its state, and the same five choices for anything still unsettled. Planning the
next week starts from this list.

**Goals.** Where a task feeds a goal or course, the card says so, and the goal shows "1 session behind" while an
occurrence is unsettled or skipped. This is a worked-out line, not a stored number.

## Honest numbers (the two streak rows are approved; the rest are recommendations)

| Question | Recommendation |
| --- | --- |
| XP for "I did it" confirmed later | Full. It was done. |
| XP for a moved occurrence | Full when done, on the day it is done. Nothing before. |
| Smaller version | Half, as the low-energy version already is. |
| Streak when moved (**approved**) | Holds if the moved occurrence is done before the task's next scheduled occurrence. Otherwise it breaks at the original date. |
| Streak when skipped (**approved**) | Does not break, does not grow. The skip is visible. |
| Day and week score | A moved occurrence counts against its original day until done, then counts on the day done. A skipped one leaves the total but is counted in "Left open". |
| Is "confirmed afterwards" visible | Yes, a small mark in the day view and the review, so a week of back-filled ticks reads differently from a week done on time. |

## Records

All ordinary records in the existing store, merged the same way, so they work offline and need no service.

- `done:<date>:<task>` unchanged; value may carry a "confirmed afterwards" mark.
- `skip:<date>:<task>` already read everywhere; gains an optional reason.
- New `res:<date>:<task>`: the decision on one occurrence: moved (to which day, optional time, small or not),
  or snoozed (count, until). One key per occurrence, so two devices or a reconnect can never create two.
- A moved occurrence is **not** a new task record. Screens work it out from `res:`. Its completion is recorded
  against the target date with the original date attached.

The widget script and the sender share the schedule rules and must learn `res:` in the same change.

## Offline, two devices, time zones

- Every choice is a local write that syncs later. The card never needs a connection.
- Two devices settle the same occurrence differently while offline: the later decision wins, as for any record.
  Done on either device is never undone by a decision made elsewhere: if a `done` exists, the occurrence is done.
- The plan's calendar day is judged in the **profile's time zone**, in the app as well as the sender, so a day
  ends at the same moment everywhere and travel does not make a task "missed" early or late.
- The card is worked out when the app opens and when the day changes while it is open.

## Nudges

No new notification type and no paid service. The existing free sender (a scheduled job every 20 minutes) is
enough. One change only: the existing **morning** message gains a clause when something is unsettled ("and one
from Saturday to settle"). No separate notification, no repeats through the day, nothing once the item has aged
out. **Approved.**

## Acceptance cases (made-up data)

1. **Missed recurring session.** "Evening class", Saturdays 10:00. Saturday passes with no tick. Sunday, opening
   the app shows the card for Saturday's class and nothing for next Saturday's. Choosing Move, Tuesday 19:00:
   Saturday shows "moved to Tuesday"; Tuesday lists it as "moved from Saturday" beside Tuesday's own tasks; next
   Saturday's class is untouched. Done on Tuesday: XP lands on Tuesday; the streak holds.
2. **Done but not ticked.** "Read 20 pages", daily. It was read on Friday but never ticked. Saturday's card: "I
   did it". Friday shows done with the afterwards mark, Friday's score and the streak are repaired, and no second
   record exists.
3. **Repeated reopening.** The card for one occurrence is dismissed with Later on Sunday. Opening the app five
   more times on Sunday shows no card for it. Monday it returns once. Later again. Tuesday it is gone from Today
   and appears under "Left open" as unresolved, two days old. No notification was sent for it beyond at most one
   morning clause.
4. **Offline.** In airplane mode on Sunday: Skip with the reason "travelling". The card closes at once. A second
   device, also offline, chooses Move to Monday an hour later. Both come online: both show "moved to Monday"
   (the later decision), exactly one decision record exists, and nothing is duplicated.
5. **Time zone rollover.** Profile zone is the home zone. The phone is two hours ahead. At 23:30 phone time on
   Saturday (21:30 home), Saturday's class is still today's and no card shows. At 01:00 phone time Sunday (23:00
   Saturday home) the same. After midnight home time it becomes unsettled, once, on every device.
6. **Never silent.** Across all cases: no occurrence becomes done, moved or skipped without a tap; XP, streak and
   scores can each be recomputed from the records and match what the screens show.

## Implementation sequence

**Entry condition for any of it:** B3's three-day evidence accepted, B3 clean-up done and read back, and an
explicit reviewed handoff. If the owner separately chooses to leave the installed Preview on the phone for a
seven-day check, that is on a different origin and does not technically conflict with planner work; whether R1
may start meanwhile is part of that decision.

**Rules for all three milestones:** an isolated branch from `main`, never the account-sync branch; free options
only; made-up data only; the acceptance cases above automated and passing, with the existing regression and
tab-switching suites, before any deployment is asked for; each milestone is its own release with its own version
bump in `sw.js`, and each needs its own approval to merge.

**Approved rules built in from R1:** (1) a moved occurrence keeps the streak only if completed before the task's
next scheduled occurrence; (2) a skip neither grows nor breaks the streak; (3) the existing morning nudge carries
one concise clause when something is unresolved (R3).

| | R1: ask and record | R2: review and honesty | R3: outside the app |
| --- | --- | --- | --- |
| Goal | After a missed occurrence, the next check-in asks once and records the answer | Nothing is buried; late ticks are visible | Widget, nudges and time zone agree with the app |
| Builds | Unsettled detection (worked out, never stored). The `res:` record. The Today review card with all five choices. Move picker. Skip with reason. Streak rules 1 and 2. Moved occurrences shown on their target day | "Left open" in the weekly review with ageing. Card ageing (two snoozes or seven days). The goal line "1 session behind". The "confirmed afterwards" mark. Day and week score rules | `widget.js` and the sender learn `res:` and the mark. The plan day judged in the profile's time zone in the app. The morning clause (rule 3) |
| Touches | `js/core.js` (rules, streak), `js/views.js`, `js/main.js`, `css/app.css`, `sw.js` version | `js/pages.js`, `js/views.js`, `js/widgets.js`, `js/core.js` (scores), `sw.js` version | `widget.js`, the sender in the private repository, `js/core.js` (dates), `sw.js` version |
| Does not touch | Widget, sender, sync files, migrations | Widget, sender, sync files, migrations | Sync files, migrations, the sender's schedule |
| Acceptance | Cases 1, 2, 4 and 6; case 3 up to the second "Later" | Case 3 in full; scores and XP recomputed from records match the screens | Case 5; the widget and a dry run of the sender agree with the app on the same made-up plan |
| Known gap while it is the only one released | The widget and nudges still treat a moved occurrence as absent on its new day | Same | None |
| Needs from the owner | Go-ahead; then release approval | Remaining "Honest numbers" rows confirmed; release approval | Approval to change the private repository's sender; release approval |

R3 is the only milestone that changes the private repository, and only its sender script, not the plan or the
schedule. It needs that named explicitly in its approval.

**After R3:** when the app is later wired to account sync, `res:` is added to that work's key list. No other
change is expected.

Not checked while writing this: what the app does if it is left open across midnight, and how the widget shows a
past day.

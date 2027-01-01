# IF-B001 / IF-B021 — Slice 3A Acceptance Evidence

## Scope and contract

Slice 3A adds a read-only canonical resolver for an explicitly selected local calendar date. A single active, date-covering mesocycle takes precedence over the legacy weekly schedule, including when that mesocycle has no occurrence on the date. Multiple active date-covering plans are reported as ambiguous without selecting one or falling back to the weekly plan. When no plan covers the date, the existing weekly schedule is used. Recovery/rest is reported only when existing plan or schedule evidence supports it.

The result carries the selected date, source, mesocycle and revision identity, week, occurrence identity, workout label, lifecycle state, explicit session link where present, and resolution limitations. Multiple same-date occurrences remain separate. Older-revision scheduled entries are not treated as current; historical started/completed/skipped evidence remains visible. Completed sessions without an explicit occurrence link are listed separately and are never associated by date or exercise-name similarity.

## Consumer integration

| Consumer | Resolution behavior |
| --- | --- |
| Start / Today's Actions | Uses the date resolver; a governing mesocycle cannot be contradicted by the legacy weekday assignment. Shows readable plan/week/workout and lifecycle-aware actions. |
| Gym Coach Handoff | Receives the same selected-date result and presents its source, state, occurrence and limitations. |
| Coach Export / Training Exposure schedule context | Uses the same resolution; recurring weekly configuration remains context for other days but does not override the selected date. |
| Mesocycle planning presentation | Uses the selected-date plan and lifecycle, including revision and explicit session association. |
| Planned mesocycle workout start | Revalidates that the occurrence is the authoritative scheduled occurrence inside the existing transaction before creating frozen session evidence. Existing atomicity and duplicate protections remain in force. |

Today's Actions is the existing section moved to the top of Start. No second Today card was added. Existing current-main actions and shortcuts remain present; occurrence actions are limited to scheduled review/start, linked in-progress continuation, and linked completed-session review. Skipped and completed occurrences are not offered as new starts.

## Verification

- Independent focused Chromium acceptance passed 8/8 canonical-schedule and Start-shortcut cases.
- The independent Chromium mesocycle/export parity case passed 1/1 after aligning its assertion with the actual export contract (`Authoritative schedule for <date>: mesocycle; state scheduled.`).
- Independent actual iPhone WebKit acceptance passed 8/8 canonical-schedule and Start-shortcut cases.
- End-to-end mesocycle/Handoff/Coach Export parity passed 1/1 in Chromium and 1/1 in actual iPhone WebKit.
- `npm run build` passed. Existing warnings remain for large chunks and mixed static/dynamic imports; this slice does not change PWA routing or bundle strategy.
- `git diff --check` passed at the latest checkpoint; rerun before commit.
- A transactional ambiguous-start test passed in Chromium (1/1) and actual iPhone WebKit (1/1). Its fixture models invalid/legacy state directly because supported activation correctly rejects overlapping active date ranges; it verifies the start operation rejects ambiguity without creating sessions, items, or sets and without changing occurrence state.
- The executed total is Chromium 10/10 and actual iPhone WebKit 10/10 across those three bounded groups. Pure resolver tests include a covered date with no occurrence (and no legacy fallback), ambiguity, weekly recovery, and a separately surfaced unlinked completed session. Full UI lifecycle acceptance for completed/skipped occurrences, an end-to-end mismatched unlinked session, and explicit timezone-boundary cases was not separately run. Broader Gym duplicate/replay safeguards were not rerun; existing safeguards were preserved, and the focused planned-start path was exercised.
- No production data or configuration was accessed or changed. Resolver reads are read-only. The explicit Gym start path retains its existing transaction and writes only when the user starts the authorized occurrence.

## Backlog and limitations

IF-B001 and IF-B021 remain partial pending Preview, owner, and physical iPhone acceptance. The resolver is reusable for arbitrary dates, but no calendar UI is included. Reviewed substitutions/rescheduling, weekly calendar and full calendar navigation, and retrospective association of existing sessions remain future work. No automatic completed-session association was introduced. The December 30 evidence counts recorded under IF-B043 are owner-reported and were not re-inspected against private Production evidence in this slice.

Synthetic Preview review should compare an active mesocycle date against a conflicting weekly assignment across Start, Coach Export and Gym Coach Handoff; check a covered date with no occurrence, two ambiguous active plans, a multiple-occurrence date, and scheduled/started/completed/skipped lifecycle presentation. Verify the existing Today section is first on a phone viewport and its existing shortcuts still work.

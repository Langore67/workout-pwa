# IF-B021 — Slice 3C Full Training Calendar

## Scope and schedule authority

The dedicated `/training-calendar` page is a read-only review surface. Start's
existing Today's Actions links to it, and Templates and Mesocycles expose the same
destination without adding a primary navigation item. Direct routes remain intact.

For active dates and weekly fallback, each visible local date is resolved through
`readTrainingSchedulesForDates` and the Slice 3A canonical resolver. Active
mesocycle precedence, overlapping-plan ambiguity, an empty governed date, explicit
recovery, and fallback outside coverage therefore retain their established meaning.
When a user explicitly chooses a completed, retired, or draft mesocycle for review,
the calendar displays that plan's persisted effective occurrence and revision
records directly. This is historical/planning review, not an assertion that the
selected plan governs today's schedule. No occurrence is created, activated,
associated, or rewritten.

Planned occurrences and completed sessions are separate records. A completed
occurrence is called associated only when the stored explicit occurrence/session
link exists. Sessions without a planned occurrence link are labeled completed but
unassociated; the calendar does not infer substitution, missed training, or
completion. Planned exercise rows use the occurrence's frozen prescription snapshot
when available, otherwise the selected definition's stored prescription. Names are
shown in the normal view; IDs are not shown.

Progress labels define their populations: unique effective occurrence records in
the selected mesocycle; explicitly linked completed occurrences; skipped
occurrences; future scheduled occurrences by local date; past scheduled occurrences
without a lifecycle update; and completed, non-deleted sessions whose local end date
falls within the mesocycle range and which have no explicit planned occurrence link.
These are counts, not a shared denominator or adherence score. Missing associations
are not classified as failed training.

## Verification

Synthetic page tests are in `tests/training-calendar.spec.ts`. The final focused
suite passed serially: Chromium 8/8 and Playwright iPhone WebKit 8/8. Coverage
includes active and historical plans, resolver precedence and ambiguity, weekly
fallback, empty governed dates, lifecycle states, multiple sessions and occurrences,
progress counts, prescription and History links, mobile overflow and readable names,
database snapshot invariance while browsing, and Sunday-to-Monday local-midnight
rollover. No private workout evidence is used.

`npm run build` passed. The calendar is a lazy route chunk and the PWA build
completed; existing large-chunk and dynamic/static import warnings remain.
`git diff --check` passed. Playwright iPhone WebKit is not physical iPhone
acceptance. Cloudflare Preview acceptance and the requested physical iPhone review
remain pending. Cloudflare Pages deployed the branch preview successfully at
<https://feature-ifb021-full-training.workout-pwa-968.pages.dev>; this confirms
deployment only and does not record owner or physical-device acceptance.

## Remaining acceptance

Automated checks cannot establish physical iPhone usability. Preview/owner review
must confirm readable long names, expandable day details, navigation and History
links on-device. IF-B045 separately tracks the owner-reported Slice 3B compactness
feedback; its formatting changes are intentionally out of this slice. Retrospective
association from existing History, reviewed substitutions/rescheduling, and full
execution lifecycle workflows remain under IF-B044, IF-B035, IF-B001, and IF-B021.

# IF-B043 Slice 2A — Training Evidence Reconciliation

**State:** Partial implementation; focused automated and independent QA passed. This slice is read-only and does not establish the cause of the owner-reported December 30 discrepancy.

## Contract and populations

`reconcileTrainingEvidenceForSession` inventories every persisted set row whose `sessionId` matches the explicitly selected session, including deleted, warmup, legacy, invalid, and incomplete rows. Rows sort by persisted `createdAt`, then stable set ID. Summary counts refer only to that selected-session population. `trainingExposureQualifyingSets` counts existing non-control event-source results for that session; controls remain separately visible on their rows. `structuredEvidenceRows` counts rows returned by the existing daily structured-evidence projector, including any warmup row admitted by that projector. These are distinct populations and are never reconciled by changing eligibility.

Each row preserves exercise/track/set identity and the recorded measurement fields. Explicit left/right canonical exercise names remain separate IDs and rows; generic unilateral identity is reported only where the canonical name explicitly says so. Occurrence identity is taken from the session's explicit planned occurrence, exact session-item link, and revision records. Missing or ambiguous links remain visible. A session item is not treated as a mesocycle occurrence by itself.

## Existing decision boundaries reused

- Performed intent and invalid-context diagnostics: `resolveCanonicalPerformedTrainingContext` and `resolvePerformedTrainingContract`.
- Training Exposure admission: `buildTrainingExposureEventSource`; controls are separate from qualifying totals.
- Structured daily rows and their retained WTD/PFW/R14/R28/R90 windows: `buildStructuredTrainingEvidence` itself.
- Strength Signal candidate eligibility: `resolveStrengthSignalIntentEligibility`, preserving `isSetEligibleForStrengthSignal`.
- Comparable-strength candidate eligibility: `comparableTrainingCandidate` with the same completed-working-set predicate used by `buildExerciseProgressionContext`. This is not evidence of inclusion in a selected best-set observation or final aggregate.
- PR candidate eligibility: `resolvePRCandidate`. Award compatibility and comparisons against stored historical PR records are not performed by this report.
- Daily Coach Export: a structured row is reported as row-level availability to the existing formatter; qualifying Training Exposure in retained report windows is reported as aggregate-only. The report does not enumerate the contents of other daily export sections or expand Coach Export/Handoff.

The output distinguishes `eligible`, `aggregate_only`, `excluded`, `unresolved`, and `not_evaluated`. It does not state that eligibility equals contribution. Exclusion reasons identify gates where available; ambiguous context is never converted to legacy intent.

## Timestamp provenance

V1 import can synthesize sequential set `createdAt`/`completedAt` values when source timestamps are absent; V2 import sequences `createdAt` and supplies a session-end `completedAt`; active Gym completion writes `completedAt` at the app action. The persisted `SetEntry` has no source/provenance field, so a stored set `completedAt` is classified as `unknown`, not as physical execution time. Where a consumer falls back to `session.endedAt`, the report labels that effective consumer time `inherited_from_session`; it does not claim the inherited time is set execution. Unavailable values remain unavailable. Broader timestamp-contract work remains Slice 2B.

## Diagnostic access and privacy

In a development build, open `/dev`, select a session, and choose **Reconcile session evidence**. The report is local, read-only, and separate from daily Coach Export/Handoff. **Copy reconciliation JSON** copies only on explicit user action. The report is not automatically transmitted or written to `appLogs`.

## Synthetic acceptance fixture

The regression fixture contains 24 qualifying working sets: 19 valid structured working rows and five legacy working sets with no structured intent, plus two warmups counted separately. It includes three Lat Pulldown working sets, two DB Biceps Curl working sets, distinct left/right identities, and a Straight Arm Cable Pulldown warmup with invalid/missing structured occurrence context. Reconciliation is 26 persisted rows, 24 working, two warmups, 24 Training Exposure qualifying events, 20 total structured projector rows (the 19 working rows plus the unresolved structured warmup), and 24 comparable-strength candidates. This models a possible 24/19 population difference; it does not assert that five production sets were lost. A second synthetic case verifies ambiguous exercise-occurrence linkage, an old session outside retained daily export windows, and a separately counted other set classification.

The focused Playwright spec passed **6/6** across Chromium and actual iPhone WebKit (three scenarios in each browser). Independent QA reran the same expanded spec and also passed **6/6**. Checks covered 24/19/5 reconciliation, separate warmups, distinct laterality, invalid warmup exclusion, ambiguity, window scope, deterministic output, unchanged in-memory fixture objects, and timestamp provenance. No production backup or production data was used.

## Verification limitations and deferred work

The persisted contract cannot distinguish explicit source timestamps from synthetic timestamps after import. No actual December 30 production evidence was inspected. The view is session-scoped; it does not claim a complete all-history audit. Aggregation/ranking selection, PR historical cohort comparisons, individual formatter line-by-line attribution, and broader timestamp provenance are not evaluated here. The focused QA did not run a browser database snapshot, a before/after analytical numerical comparison, or Coach Export/Handoff compatibility suites; the pure in-memory reconciliation has no database handle and its test verifies input immutability, but that is not a database-write test. Existing eligibility and analytical calculations are invoked without modification. Build passed; the repository-wide TypeScript command emitted no diagnostics for changed files, while it remains subject to the known wider baseline. The owner-reported discrepancy remains unverified against production evidence. Slice 2B remains responsible for broader timestamp contract/provenance work.

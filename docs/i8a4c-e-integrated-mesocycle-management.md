# I.8.A.4c–e — Integrated Mesocycle Management

Governance: High Risk. This report records the implementation checkpoint on PR #365;
it does not authorize merge or production deployment. No production records or
configuration were changed. The private 2027 plan was not imported or copied into
the repository.

## Architecture and requirements review

The implementation keeps the 4b prescription resolver, stable exercise-occurrence
identities, and frozen SessionItem snapshots. It adds four Dexie stores in schema v20:
Mesocycles, revisions, workout definitions, and scheduled occurrences. Sessions and
SessionItems carry optional explicit links to the planned occurrence, revision, and
exercise occurrence. Existing templates, tracks, defaults, and historical records are
not rewritten. A template reference is optional context, not the authority for an
imported revision.

The importer accepts the versioned `ironforge.mesocycle` JSON contract, validates a
calendar with consecutive seven-day numbered weeks, and resolves exercise IDs,
unique aliases, and merged redirects against the current catalog. Ambiguous names
require an explicit canonical candidate selection. Track identity and measurement
mode are checked; imports never create exercises or tracks. A read-only preview
shows the schedule, bindings, and resolved prescription provenance. Confirmation is
bound to the normalized reviewed content; commit rechecks catalog, source revision,
duplicate, and schedule state inside one transaction.

The 4d lifecycle is draft → active → completed or retired. A future active plan is
displayed as upcoming. The application rejects overlapping active plan date ranges.
Higher revisions retain started/completed occurrences and retire only future,
unstarted schedule rows. Removing an unexecuted draft is limited to that plan's own
records. Execution creates the session, one frozen prescription snapshot per chosen
exercise occurrence, linked pending sets, and the started occurrence in one
transaction. Resume reads those snapshots. Adjustments stay session-local; finalizing
the session links its completion to the exact planned occurrence and revision.
Legacy V1 imports remain supported and are left unassigned when a trustworthy planned
occurrence cannot be established.

The 4e comparison is factual and read-only. It keeps original prescription,
session-adjusted target, and completed measurements separate. It distinguishes
future, complete, partial, skipped, substituted, omitted, optional-not-selected,
unplanned, and incomparable evidence. It does not score adherence. Coach Export and
Gym Coach Handoff consume one limited evidence projection through the existing
Metrics → State/Report → formatter path: current/upcoming plan, today's occurrence,
up to seven days of upcoming work, and at most four linked completed comparisons.
Planned rows remain explicitly separate from completed training.

The prototype was used only as a requirements and compatibility reference. Its
combined patch was not applied. The integrated implementation adds occurrence-level
snapshots, transaction rollback, source revisions and fingerprints, explicit identity
resolution, backup validation, lifecycle controls, and shared export integration.
The personal plan values were not used in code, tests, reports, or deployed assets.

## Interchange example

This synthetic plan uses the versioned contract. Each week is seven days; the source
may choose any weekday for its first day. Repeated track references are separate
exercise occurrences. The fourth scheduled occurrence overrides only the second
occurrence's targets.

```json
{
  "format": "ironforge.mesocycle",
  "version": 1,
  "mesocycle": {
    "sourceId": "synthetic-strength-a",
    "name": "Synthetic Strength A",
    "objective": "Contract fixture",
    "startDate": "2032-01-05",
    "endDate": "2032-02-29",
    "programmingNotes": ["Synthetic only"],
    "revision": { "sourceRevisionId": "synthetic-strength-a-r1", "number": 1 }
  },
  "weeks": [
    { "number": 1, "startDate": "2032-01-05", "endDate": "2032-01-11" },
    { "number": 2, "startDate": "2032-01-12", "endDate": "2032-01-18" },
    { "number": 3, "startDate": "2032-01-19", "endDate": "2032-01-25" },
    { "number": 4, "startDate": "2032-01-26", "endDate": "2032-02-01" },
    { "number": 5, "startDate": "2032-02-02", "endDate": "2032-02-08" },
    { "number": 6, "startDate": "2032-02-09", "endDate": "2032-02-15" },
    { "number": 7, "startDate": "2032-02-16", "endDate": "2032-02-22" },
    { "number": 8, "startDate": "2032-02-23", "endDate": "2032-02-29", "type": "recovery" }
  ],
  "workoutDefinitions": [{
    "id": "upper-a",
    "name": "Upper A",
    "selectionMode": "all",
    "exerciseOccurrences": [
      { "id": "press-main", "exerciseId": "catalog-exercise-id", "trackId": "catalog-track-id", "orderIndex": 0,
        "selection": "required", "prescription": { "warmupSets": 2, "workingSets": 3, "repMin": 6, "repMax": 8, "rirMin": 1, "rirMax": 2 } },
      { "id": "press-optional", "exerciseId": "catalog-exercise-id", "trackId": "catalog-track-id", "orderIndex": 1,
        "selection": "optional", "notes": "Synthetic variation", "prescription": { "workingSets": 0, "repMin": 0 } }
    ]
  }],
  "scheduledOccurrences": [
    { "id": "upper-w1", "workoutDefinitionId": "upper-a", "weekNumber": 1, "date": "2032-01-05", "orderIndex": 0 },
    { "id": "upper-w2", "workoutDefinitionId": "upper-a", "weekNumber": 2, "date": "2032-01-12", "orderIndex": 0 },
    { "id": "upper-w3", "workoutDefinitionId": "upper-a", "weekNumber": 3, "date": "2032-01-19", "orderIndex": 0 },
    { "id": "upper-w4", "workoutDefinitionId": "upper-a", "weekNumber": 4, "date": "2032-01-26", "orderIndex": 0,
      "prescriptionOverrides": { "press-optional": { "workingSets": 1, "repMin": 10, "repMax": 12 } } },
    { "id": "upper-w5", "workoutDefinitionId": "upper-a", "weekNumber": 5, "date": "2032-02-02", "orderIndex": 0 },
    { "id": "upper-w6", "workoutDefinitionId": "upper-a", "weekNumber": 6, "date": "2032-02-09", "orderIndex": 0 },
    { "id": "upper-w7", "workoutDefinitionId": "upper-a", "weekNumber": 7, "date": "2032-02-16", "orderIndex": 0 },
    { "id": "upper-w8", "workoutDefinitionId": "upper-a", "weekNumber": 8, "date": "2032-02-23", "orderIndex": 0 }
  ]
}
```

## Storage, rollback, and boundaries

Schema v20 is required for indexed plan, revision, occurrence, and session links. The
upgrade declares the v19 stores unchanged and adds only the four planning stores and
optional session indexes; it has no row transformation or prescription backfill.
Backups are version 3 and read all tables in one readonly transaction. Restore checks
the plan/revision/definition/occurrence/session links before clearing data. Version 2
backups without planning stores remain restorable. An older application build that
only understands schema v19 cannot open a v20 database; a rollback must use a v20-
compatible build. Restoring a pre-mesocycle backup is a whole-database restore and
therefore removes plans absent from that backup.

Future prescription edits are represented as a higher source revision imported
through the same preview/confirmation path; the manager does not yet provide
field-by-field inline editing. Rescheduling is currently limited to another date
within the occurrence's numbered week. V1/V2 returned workouts are not automatically
associated with a planned occurrence in the current workflow and remain unassigned;
no trustworthy association is inferred from names or dates.
The Preview acceptance did not record a completed workout through Gym, so completed
comparison has pure synthetic coverage but lacks a physical UI scenario. The existing
V1/cardio import regression had one timezone-sensitive failure (expected 3:00 PM,
browser displayed 7:00 AM local); the other 19 cases passed. That test is outside the
changed files and the failure is not attributed to this slice, but a baseline rerun
was not performed to prove it pre-existing.

## Verification ledger

- Production build: passed. The repository has no `typecheck` script; direct
  `npx tsc --noEmit -p tsconfig.json` reported 193 diagnostics versus the accepted
  205-diagnostic baseline. The new mesocycle modules had no diagnostics.
- Mesocycle contract and comparison tests: 7/7 passed, including week/calendar
  validation, repeated tracks, aliases, explicit ambiguity choice, canonical redirects,
  optional/future states, adjustment separation, substitutions, and unplanned work.
- Mesocycle persistence browser test: 1/1 passed. It covered occurrence snapshots,
  pending-set links, explicit zero, track-default edits after start, injected atomic
  rollback, backup v3 round-trip, and v2 backup restoration.
- Planned-template/shared export regression: 5/5 passed, including read-only
  generation, historical-section preservation, and Progress/Handoff parity.
- Cloudflare Preview UI acceptance: 4/4 passed on the stable branch Preview in
  Chromium and iPhone WebKit. Scenarios used isolated synthetic data created through
  the app UI and verified empty/read-only preview, an eight-week imported plan, two
  consecutive cycles, activation, scheduled start, frozen targets after reload,
  Handoff clipboard equality, exact planned-section parity with Progress clipboard,
  protocol-only copy, and no completed sets or PR evidence from planning/start.
- Existing shared activity import UI: 19/20 passed. The only failure was the
  timezone-sensitive timestamp expectation described above; V1, legacy, cardio,
  V2, duplicate review, invalidation, old routes, and layout cases otherwise passed.
- Preview deployment check succeeded for the PR head; stable URL:
  https://feature-i8a4b-structured-pre.workout-pwa-968.pages.dev

No physical iPhone acceptance has been performed for this integrated capability.
The remaining device-specific checks are installed-PWA storage across a real update/
relaunch and native clipboard behavior. Merge and production deployment still require
explicit authorization.

# I.8.A.4b — Structured Training Prescriptions and Frozen Session Targets

Governance: High Risk. Implementation is prepared for review on
`feature/i8a4b-structured-prescriptions`. No production data or configuration was
changed. No private workout plan or personal evidence is included.

## Existing architecture and prototype review

The application stores tracks, template items, sessions, session items, and sets in
Dexie. Template items already hold optional set and repetition overrides; tracks
hold defaults for set counts, repetition ranges, RIR and rest. Starting a template
previously created a session and pending sets, but no session-item occurrence rows.
Gym resolved template items using track IDs, so repeated occurrences could share the
same live prescription. Existing `SessionItem` records can carry arbitrary fields;
backup exports all rows and restores the existing table transactionally. No new
indexed lookup or object store is needed for the new prescription data.

The assessed prototype was not applied wholesale. It grouped mesocycle ingestion,
template creation, export presentation and comparison behavior. Its plan projection
did not provide immutable per-occurrence execution identity, its comparison path
could consult mutable current templates, and it lacked atomic session snapshots,
Gym occurrence routing, and backup/restore evidence. The private 2027 plan was not
opened or imported.

## Data model and resolution

`src/domain/trainingPrescription.ts` normalizes stored defaults and item overrides
into typed fields with four states: `value`, `unknown`, `unspecified`, and
`unsupported`. Values retain provenance (`template_override`, `track_default`, or
`session_adjustment`). An omitted item field inherits its compatible track default;
an explicit `null` remains unknown; numeric zero remains a value. The resolver
checks repetitions, RIR, load, duration and distance against the track measurement
mode and requires explicit units for load values. Free-text notes remain coaching
context and are never parsed as targets.

Resolution order is explicit template override, compatible track default, then
unspecified. This slice defines no additional fallback precedence. The Gym timer
still starts at its existing 120-second behavior default when no rest value is
available; that fallback is labeled separately from a prescribed rest target.
Starting-load targets are displayed as targets only and never populate a recorded
load. Unspecified set counts currently create zero pending rows as existing launch
behavior; Gym reports the target as unknown rather than presenting that behavior as
a prescription.

## Frozen execution and adjustments

`src/domain/startTemplateWorkout.ts` starts a template workout in one Dexie
transaction. It reloads and validates the template references, then writes the
session, one `SessionItem` snapshot per template item, and pending warm-up/working
sets. Each pending row links to its exact occurrence by `sessionItemId`. Repeated
items retain distinct item and occurrence IDs, even when they use the same track.
Pending rows are not completed measurements.

Example: two rows for one track can freeze 1 × 0 reps and 3 × 6 reps separately.
The start snapshot retains each item ID, canonical exercise ID, track, order/group,
variant, notes, resolved values and source. Changing a template or track afterward
does not rewrite this snapshot. Resumption reads the same stored rows; it does not
recreate them. Manual additions receive their own session occurrence snapshot.
Substitution marks the replaced occurrence as removed while retaining linked
completed sets; removal does not erase its history.

Gym edits append occurrence-local adjustment records. The effective prescription is
computed as a separate overlay; the original snapshot and the template/default
records remain unchanged. Pending set-count adjustments may add or remove only blank
pending rows. Completed rows and partially recorded rows are retained. Session
adjustments never copy back to templates or tracks.

## Persistence, compatibility and rollback

No schema version or index change is required. New fields are optional fields on
existing Track, TemplateItem, SessionItem and SetEntry rows. Existing records and
backups remain valid. The backup payload already exports every Dexie table and row;
restore now places the existing `sessionItems` table before `sets`. Snapshot and
adjustment fields therefore round-trip as ordinary row data. Older backups without
these optional fields restore as legacy rows. Legacy sessions are not backfilled
from the current template.

Session launch is transactional across its session, snapshots and pending sets. A
synthetic injected session-item write failure verifies that all dependent writes
roll back. The implementation preserves old backup behavior and does not add a new
database migration to roll back.

## Scope and acceptance status

Included: structured defaults/overrides, per-occurrence template editing, immutable
template-workout snapshots, session-local adjustment overlays, Gym integration,
occurrence-linked sets, restore ordering, and Coach Export evidence through the
existing shared projection.

Excluded: mesocycle import/activation, eight-week scheduling, revision history,
progression automation, planned-versus-completed scoring, AI prescriptions, and
historical backfill. The new session snapshot is distinct from the planned-template
evidence in Coach Export; neither becomes completed training evidence.

## Verification checkpoint

`npm run build` passes. Fourteen prescription-specific checks passed across
Chromium and iPhone WebKit emulation, including the synthetic atomic rollback,
template editor, repeated-occurrence, and backup/restore cases. The shared export
suite's fixture provides a measurement mode and expects explicit zero overrides.
Its local rerun was interrupted by Vite dependency scanning errors
(`Cannot read directory "../../..": Access is denied`) and failed server startup.

The branch Preview acceptance passed in Chromium and iPhone WebKit on
`https://feature-i8a4b-structured-pre.workout-pwa-968.pages.dev`, deployed from
`9ec6c50` with a successful Cloudflare Pages check. It creates a
repeated-track template through the actual UI with distinct working-set targets,
starts the workout through Start, changes one session target, edits the template
after launch, resumes and reloads, and verifies that the frozen prescriptions remain
2 and 4 while the session-only adjustment stays separate. Read-only IndexedDB checks
verified occurrence-linked pending rows, adjustment persistence, no completed sets,
and no PR rows. The Gym Coach Handoff retained the V2 return contract and reflected
the edited planned template. No database seeding was used in this Preview scenario.

One final Chromium rerun briefly showed a blank page immediately after reload; its
single-project retry passed. iPhone WebKit passed in that same run. No repeatable
application defect was established.

The TypeScript check reports 206 diagnostics against the repository's documented
205-diagnostic baseline. The new prescription domain modules have no reported
diagnostics; the one-diagnostic delta remains unreconciled and is disclosed for
review. Physical iPhone acceptance remains reserved for behavior browser automation
cannot establish.

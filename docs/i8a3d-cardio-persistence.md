# I.8.A.3d — Dedicated cardio persistence and evidence

Governance: High Risk. Base: accepted I.8.A.3c checkpoint `635c46a`.
Status: accepted at `adf26d4`. Follow-on detector/adapter work is recorded in the
[I.8.A.3e ledger](i8a3e-import-adapters.md). No centralized
import UI, format detection, networking, production configuration or activation.

## Service and transaction guarantees

`prepareCardioImport(unknown): Promise<CardioImportReview>` validates the canonical
candidate, reads sessions, and returns the complete candidate, proposed session,
diagnostics and duplicate findings. Preparation performs no database writes.

`commitCardioImport(review, confirmation): Promise<{ sessionId: string }>` requires
confirmed=true, the exact review ID/revision and explicit acknowledgement of every
possible-duplicate session ID. Prepared objects are checked for mutation and are
single-use, including across concurrent calls. Reopening/reloading or a failed
transaction requires new preparation. This is workflow confirmation, not a security
credential or an API authentication mechanism.

Commit repeats canonical validation, storage planning and duplicate lookup inside
one read/write `sessions` transaction. Changes to relevant matching records,
duplicate findings or local storage timezone invalidate the review. Unrelated
records do not unnecessarily invalidate it. A failed transaction rolls back the
entire insert. No other table participates and no strength PR module is imported.
Every successful activity receives an independent internal UUID.

The same service accepts text-, manual- and API-shaped canonical candidates.
Ingestion method never chooses a different validation, duplicate or save path.

## Persisted contract

Session gains optional `cardioEvidence: PersistedCardioEvidence`. It contains:

- version='1.0', completed=true and the confirmed activityDate;
- original observed start/end strings, timestamp kinds, offsets, fractional
  precision and optional source time zones;
- an optional storageAnchor with epochMilliseconds, observed=false, reason
  missing_observed_start/unresolved_local_start and the storage timezone;
- original provider identity, opaque providerWorkoutId, optional namespace and
  the reviewed canonicalProvider;
- ingestion method/source, explicit per-measurement estimate provenance and
  confirmed qualitative observations.

Existing Session fields retain title, independent activityType/conditioningIntent/
cardioFormat and cardioMetrics measurements. cardioMetrics.source and canonical
provider/opaque workout ID remain available to existing readers. Exact original
identity, estimate metadata and observation text remain in cardioEvidence.

No Dexie migration, index or identity table is added; database version remains 19.
Optional object fields survive existing JSON backup/export/restore. Historical
records are not rewritten or backfilled.

## Time and reader integrity

An absolute observed start supplies the legacy startedAt epoch projection; its
original higher-precision string remains evidence. Otherwise confirmed activityDate
at local midday supplies required storage startedAt. Local clock evidence remains
unresolved rather than receiving an invented offset. Any supplied anchor proposal
must match this policy. Independently observed absolute end times remain endedAt;
local end evidence remains in cardioEvidence, without fabricating an absolute time.

No measured duration or default one-hour end is generated, even when both observed
endpoints exist. Reported active, elapsed and legacy durations remain independent.
An observed end may precede a synthetic anchor; that does not imply negative or
zero measured duration.

Reader/export audit:

- Cardio summaries recognize new dedicated activities without sets or inferred
  classifications. New records use explicit durations, not timestamps or note
  parsing to fill missing measurements. Historical fallbacks remain unchanged.
- Daily/calendar-window aggregation retains every activity and uses confirmed
  dates for new records, including same-day imports before their midday anchor.
- Progression/aerobic/programming context carry evidence; unknown same-day order
  does not produce a chronological progression delta. Precise cardio-strength
  pairing excludes anchors and uses only absolute observed endpoint evidence.
- History treats these records as completed. History, detail, Walks and Progress
  show confirmed dates/source start evidence and reported measurements rather
  than synthetic clock starts or fabricated durations.
- Cardio Export and session snapshots include original evidence. New missing
  intent is shown separately; the historical Fitness+untagged grouping is retained
  for historical records. Date-only records are not silently classified as fitness.
- ZIP session CSV adds evidence/measurement/classification columns only when new
  canonical records exist. Original columns retain order; stored startedAt is
  qualified by the evidence object. Historical-only CSV retains its old layout.
  The legacy CSV session importer refuses nonblank cardioEvidence rather than
  silently discarding it; use JSON backup restoration for these records.
- The legacy Fix Imported Sessions utility skips canonical completed cardio, so
  it cannot manufacture an end time or link a dedicated activity to a template.

## Duplicate policy

Confirmed identity requires matching canonical provider, exact opaque workout ID
and equal explicit namespaces. MapMyWalk and MapMyFitness each have a small explicit
alias list and remain different providers. Unknown provider identities retain
exact spelling; IDs/namespaces are never trimmed, case-folded or parsed numerically.

- One confirmed identity match refuses insertion. Conflicting overlapping numeric
  measurements are reported without overwriting; comparable distance/elevation
  units are converted only for this comparison.
- Multiple confirmed matches block as ambiguity. A deleted confirmed match blocks
  for separate review; no automatic restoration or overwrite exists.
- Missing namespace on either side yields namespace review, not a deterministic
  match. Different explicit namespaces never form a deterministic identity match.
- Heuristics use compatible date/type and multiple available measurement signals,
  or observed start proximity plus measurements. Titles/routes/dates/distances
  alone never impose uniqueness. Synthetic anchors and unproven historical starts
  are not observed-time duplicate evidence. Heuristic/deleted possible matches
  require explicit acknowledgement before saving a separate activity.
- Lookup and insertion serialize on the same IndexedDB table transaction. Two
  prepared attempts with one confirmed external identity can create only one row.

## Acceptance ledger and verification

Synthetic fixtures and isolated browser databases only; no personal fixture or
production workout database was read, restored or modified.

| Evidence | Result |
| --- | --- |
| Initial new-service run | 48 passed; 2 UUID-row-order assertion failures, corrected in the test |
| Broader 15-file risk-based run | 321 passed / 7 failed, 328 total |
| Final affected service/readers run | 158 passed, including 56 new persistence checks across Chromium/iPhone WebKit |
| Final CSV provenance-loss guard and existing distance CSV checks | 4 passed |
| Timing-sensitive snapshot/empty clipboard recheck | 4 passed with one worker |
| Accepted-baseline comparison | Two existing Coach expectation cases failed in both engines; timing cases passed |
| Final build | Passed |
| Scoped strict service TypeScript check | Passed |
| Whole-repository TypeScript check | 205 errors versus 230 in archived accepted baseline; no new diagnostic identities after normalizing paths/line positions |

The broader run covers existing V1 journal/conditioning imports, V2 binding,
atomicity, snapshots and backup restoration; cardio metrics, summaries, progression,
interference, aerobic contexts, goal behavior, History, snapshots, exports and Walks.

New checks cover metadata-only save, all fields/precision, absent classifications,
observed versus anchored timestamps, independent end evidence, no fabricated
duration, exact identities/namespaces, cross-source duplicates, concurrency, stale
confirmation, deleted/ambiguous matches, post-insert rollback, zero catalog/set/PR
side effects, real backup download/restore, database reopen/version compatibility,
historical behavior, CSV safety and automatic-repair protection.

Same-day coverage includes identical names/routes, absent observed starts, identical
midday anchors, multiple fitness/recovery walks, separate observed-time activities,
individual identities and daily/weekly aggregation. Heuristic review permits
legitimate separate activities rather than enforcing uniqueness by those fields.

## Limitations and remaining acceptance

- The full regression run is not green. Existing failures expect the older
  'Difference from target' Coach wording and absence of 'Next Workout Focus'; both
  reproduce against accepted checkpoint 635c46a. Three initial asynchronous
  snapshot/empty-clipboard failures passed on the targeted recheck. Their test
  expectations were not weakened or application behavior changed to satisfy them.
- Whole-repository type checking retains existing errors; the service graph passes
  strict checking. The small async query typing/loaded-session guard in detail
  resolves its previous Promise-valued inference without changing loaded records.
- Namespace uncertainty requires human review. Exact cross-source duplicate refusal
  requires a shared explicit namespace; none is guessed from provider/source.
- Local clock/zone ambiguity remains source evidence. Anchors permit storage and
  calendar aggregation, not precise temporal comparisons. Unknown provider aliases
  need a future reviewed registry extension.
- Scans are linear in local session count; no index is justified for this personal
  database yet. Confirmation reviews are in-memory and cannot survive reload.
- No import UI exists for this service. Physical integrated-workflow acceptance is
  pending the later adapter/UI slice; existing readers were exercised automatically
  with synthetic records in both engines. No production activation is authorized.
- Rollback must retain these evidence-aware readers: an older binary can open the
  additive schema but must not be treated as semantically safe for new anchored
  records. Keep JSON backups; never restore acceptance databases into production.

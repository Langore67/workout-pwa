# I.8.A.3c — Canonical cardio candidate and read-only validation

Governance: High Risk. Status: accepted at checkpoint 635c46a; no application integration,
persistence implementation, production activation or historical reinterpretation.

Follow-on persistence and reader safeguards: [I.8.A.3d acceptance ledger](i8a3d-cardio-persistence.md).

## Scope and architecture

`CanonicalCardioActivity` is independent of text syntax, provider payloads,
browser controls and database records. Its synchronous validator accepts unknown
runtime input, returns path/code/severity/message diagnostics, and returns an
independent candidate copy only when no errors exist. It never reads or writes
storage. Validation success is not permission or readiness to persist.

The candidate reuses CardioMetrics measurement types, classification enums,
validateCardioMetrics and cardioDistanceMeters. It adds strict runtime shape/unit
checks around that existing validator without modifying it. Measurements retain
their supplied units and numeric precision; derived metres are returned separately.
Duration conversion helpers that round seconds are deliberately not used on
already-normalized fractional-second evidence.

Provider identity, opaque workout ID and optional namespace are separate from
measurements. They are retained exactly: no trimming, provider alias matching,
identity inference or duplicate lookup. Future identity canonicalization must keep
the original provider label and apply one reviewed alias policy across sources.

Activity Type, Cardio Intent and Cardio Format are independent optional dimensions.
Missing evidence stays absent. Confirmed observations retain text and source.
Unsupported properties and adapter-reported errors block success. Future adapters
must report unsupported measurements/conflicting metadata as errors; identical
metadata repetitions may be warnings. Alias/whitespace/code-fence tolerance is
adapter work, not implemented here. No production text or API adapter is added.

## Evidence rules

- Absolute instants require ISO date-times with explicit offsets. Source fractions
  are retained up to nine digits and ordering compares nanoseconds.
- Optional named source zones are retained as context; offset/zone agreement is
  explicitly unresolved. The supplied offset determines the absolute instant.
- Local date-times retain their optional zone without resolving offsets or DST
  ambiguity. Warnings prevent consumers mistaking this for resolved time evidence.
- Proposed anchors explicitly say observed=false and missing_observed_start;
  they cannot accompany observed start evidence. Validation checks shape/range,
  not the future storage policy, target timezone or correspondence to activityDate.
  No anchor, end timestamp or duration is generated.
- Active duration exceeding elapsed duration is a blocking source conflict in this
  new candidate service. The existing parser/validator/reader behavior is unchanged.
- An estimate references an existing measurement (or a specific HR zone) and must
  include estimated status, source and calculation basis. Estimated steps require
  provenance; recorded steps cannot simultaneously be estimated. Energy is already
  defined as provider/device-estimated in CardioMetrics and requires this evidence.
- Provenance is an explicit source assertion, not independent verification of its
  factual accuracy. No inference fills omitted estimate metadata.

## Proposed persistence interface — next slice, not implemented

```ts
prepareCardioImport(candidate: CanonicalCardioActivity,
  decisions: CardioImportDecisions): Promise<CardioImportReview>

commitCardioImport(review: CardioImportReview,
  confirmation: CardioImportConfirmation): Promise<CardioImportResult>
```

Preparation must revalidate, resolve/explicitly address timestamp warnings,
canonicalize provider aliases without changing opaque IDs, select a documented
storage anchor where needed and identify deterministic/heuristic duplicates.
Confirmation must bind to the reviewed candidate and decisions. Commit must
revalidate, recheck mutable duplicate state inside its transaction and persist
only after confirmation. No lookup, transaction, insertion or confirmation token
implementation belongs to this slice. Future APIs submit this same candidate
directly; they do not generate IF text.

Precise proposed persisted-data additions:

```ts
// Proposed optional Session.cardioEvidence; not added to Session in this slice.
type CardioEvidenceV1 = {
  version: '1.0';
  activityDate: string;
  observedTimestamps?: CanonicalCardioActivity['timestamps'];
  storageAnchor?: CanonicalCardioActivity['proposedStorageAnchor'];
  identity?: CanonicalCardioActivity['identity'];
  provenance: CanonicalCardioActivity['provenance'];
  estimates?: CanonicalCardioActivity['estimates'];
  observations?: CanonicalCardioActivity['observations'];
};
```

1. Optional versioned Session.cardioEvidence object containing confirmed
   activityDate, original observed start/end evidence, timestamp context and an
   explicit marker identifying any Session.startedAt storage anchor.
2. In that object, ingestion provenance, exact source provider identity, optional
   identity namespace, estimate records and confirmed observations. Existing
   cardioMetrics provider/workout ID/source fields and measurement fields remain
   available; the next slice must define one mapping and reject contradictory
   duplicated representations. Do not persist adapters' blocking diagnostics,
   arbitrary API responses, credentials or tokens.
3. A reviewed provider-identity key representation/policy for shared text/API
   duplicate matching. Existing providerWorkoutId stays opaque and unchanged.
   Adding an index, uniqueness constraint or identity table requires a separately
   approved Dexie schema migration; none is present or required by this model.

Adding optional object properties may need no IndexedDB version change, but is
still a persisted-data contract extension requiring backup/restore and rollback
compatibility verification. Local/offset evidence and submillisecond precision
must survive even if legacy epoch-millisecond storage cannot represent them.

Before storing anchors, affected readers/exports must distinguish them from
observed timestamps and avoid deriving measured durations from synthetic anchors.
Historical records lacking cardioEvidence retain their existing interpretation.
The next slice also introduces a dedicated cardio transaction and duplicate policy;
it must not claim the current journal/Paste Workout paths already provide those
guarantees. No analytical changes are silently authorized by this checkpoint.

## Acceptance ledger and verification

Acceptance criteria: all existing measurements and valid units retained; invalid
units/shapes/conflicts diagnosed; independent classifications and absent values
preserved; timestamp/anchor separation; exact opaque identity; estimate provenance;
equivalent text-derived/API-shaped candidates; zero writes; existing V1/V2/cardio
behavior unchanged.

- Initial focused/affected run: 174 passed across Chromium and iPhone WebKit.
  Includes 38 new model checks and 136 existing checks in structured-cardio-metrics,
  import-session-conditioning, cardio-walk-summary and technique-workout-v2.
- Final model-only rerun after source-zone retention refinement: 38 passed.
- Production build and scoped strict TypeScript check: passed.
- Dependency-graph check excludes database, existing workout importers and readers.
  Browser checks snapshot every table and install write-rejecting hooks: zero writes.
- Synthetic data only. No private fixtures, databases or production data used.
- Candidate privacy/portability and whitespace review: passed. Staged-file contents
  and whitespace must also be checked immediately before creating the checkpoint.
- Physical acceptance: not applicable to this slice; no user-facing workflow changed.
  No preview or production deployment requested. Integration acceptance remains future.
- Atomicity/rollback testing for new writes: not applicable; no new writes exist.
  Existing V2 atomicity and backup/restore regressions are included in the passed run.
- Full application regression suite and whole-repository typecheck were not run.
  Scope-specific strict checking, build and affected-area evidence are reported above.

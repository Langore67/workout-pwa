# I.8.A.3e — Deterministic detection and import adapters

Governance: High Risk. Parent: accepted I.8.A.3d checkpoint `adf26d4`.
Scope: service layer only. No centralized UI, navigation, formatting-help changes,
schema changes, provider networking, capability activation or production writes.

## Architecture and detection matrix

`activityFormatDetection.ts` detects structure without database access or trial
parsing. It preserves `originalText`, supplies parser/contract views and actionable
diagnostics, and selects one route before invoking its parser.

| Declaration and structure | Route | Capability | Persistence |
| --- | --- | --- | --- |
| Explicit Format Version 2, including malformed input | V2 | Existing structured-training gate | Existing atomic V2 importer |
| Explicit Version 1 with exercise/set structure | V1, including mixed sessions | Independent | Existing Paste Workout workflow |
| Explicit Version 1, cardio metadata, no exercise structure | Dedicated cardio V1 | Independent | Canonical cardio service |
| Unversioned historical workout with Date and exercise structure | Legacy; completed sets must validate | Independent | Existing Paste Workout workflow |
| Unversioned metadata-only cardio or unidentified text | Ambiguous; request supported declaration | None | No writes |
| Conflicting/unknown versions, unsupported fields, multiple blocks | Block with diagnostics | None | No writes |

Recognized V2 never falls back, including when disabled. Failed workout parsing
cannot select dedicated cardio. Metadata-only cardio needs explicit V1 and cardio
evidence; missing classifications are not inferred from the title or source.

One enclosing plain-text fence, CRLF, blank lines, nonsemantic metadata/directive
spacing, existing aliases and supported units are accepted. Identical singleton
metadata is deduplicated with a warning; conflicts block. Opaque workout IDs retain
case, punctuation and whitespace after one optional label-separator character.

V2 Session Notes are terminal. V1 retains resumable notes: explicit sections or
exercise headings followed by set syntax may resume work. Version/directive prose
in notes does not select another parser. Metadata-like V1 note lines that would
resume session parsing are rejected as ambiguous; move actual metadata before
notes or bullet the prose. Unsupported structural fields are not discarded.
Existing prose-only legacy cardio labels stay prose, with a warning, rather than
being promoted to canonical measurements. The adapter also surfaces malformed
structured measurements and unknown explicit classifications in unversioned
inputs, even where the old direct parser intentionally tolerates them.

## Adapter interfaces and guarantees

`activityImportAdapters.ts` exports:

- `parseActivityImport(text, options)`: dispatch to the detected parser only.
- `prepareActivityImport(text, options)`: read-only discriminated `ActivityPreview`
  (`v2`, `v1`, `legacy`, `cardio-v1`), diagnostics, `canCommit` and confirmation
  requirements. Unbound V2 exposes parsed exercises but requires every existing
  canonical exercise/compatible track to be bound and prepared again.
- `commitActivityImport(prepared, confirmation)`: requires an unchanged, registered,
  single-use preparation and matching ID. Confirmation includes duplicate session
  acknowledgements and any explicit V1 possible-exercise-duplicate decision.
  Failure requires fresh preparation; writes are never automatically retried.

Options retain V2 bindings, V1 exercise/alias choices, and explicit cardio evidence
supplements. The existing V1 parser, preview and persistence were extracted into
`legacyWorkoutImport.ts`. The old page reuses them and re-exports its parser for
existing callers. The separate journal importer remains unchanged.

Dedicated cardio reuses the existing contract inspector, structured metrics parser
and classification helpers, then submits a source-independent candidate through
the accepted validation/preparation/commit services. It creates no exercises,
tracks, sets or strength PRs. HH:mm times become local observed timestamp evidence
without invented offsets. Storage assigns a separately marked midday anchor;
duration is never inferred from endpoints or anchors. Same-day activities remain
independent and use I.8.A.3d duplicate protections.

Provider spelling and opaque workout ID are recovered before the historical
metrics parser's normalization. V1 cannot encode identity namespace or estimate
calculation basis: `cardioEvidence` accepts explicit supplements rather than
guessing. Energy and estimated steps without required provenance block. Potentially
approximate zone notes require explicit per-zone estimate evidence; exact
source-backed zones remain supported. Qualitative notes become confirmed
observations. Future API adapters bypass text and use the same cardio services.

## Compatibility and limitations

- Cardio duplicate lookup/insertion remains one sessions transaction, retaining
  rollback, stale review, deleted identity and cross-source protections. A shared
  explicit namespace is required for deterministic cross-source identity; missing
  namespaces require review.
- V2 retains binding validation, atomicity, duplicate refusal, intent snapshots
  and PR evaluation; its capability is checked again at commit.
- V1 retains separate catalog/session/set/PR writes, possible partial failure,
  check/write race and historical time/duration fallbacks. Adapter preparation is
  bound to a coherent read-only database snapshot checked before writes; this does
  not make V1 atomic. Existing direct routes retain their behavior. Historical
  prose-only cardio forms remain prose.
- Reviews are ephemeral and must be regenerated after reload. Ambiguity requires
  correction rather than parser guessing.
- No persisted contract, database version, analytical reader, formatting contract
  or runtime configuration changed. No rollback migration is required. I.8.A.3d's
  compatible-reader requirement still applies to anchored cardio records.
- Physical acceptance is deferred until the centralized UI exists; this slice
  introduces no user-facing route.

## Verification and acceptance ledger

Synthetic fixtures and isolated browser databases only; no private fixtures.
The eight-file affected-area run completed with **335 passed / 3 failed** (338
checks, Chromium and iPhone WebKit emulation). All 74 then-current new adapter
checks passed. Two failures were the existing alias-catalog assertion: the E2E
seed adds a Test Exercise while the test expects exactly one catalog entry. Both
failures reproduced in the archived `635c46a` baseline; that test and seed are
unchanged between `635c46a` and `adf26d4`. The third was an iPhone timeout waiting
for Import Now in the spaced-distance/duration UI check; the targeted recheck
passed in both engines. Existing test assertions and behavior were not changed.

Final adapter refinements add explicit legacy metadata diagnostics and whitespace
coverage. The final focused run passed **80/80** checks: 78 detector/adapter checks
and two existing UI rechecks. Final production build passed. Earlier launch attempts hit
occupied ports/startup timeout; fresh loopback ports were used without changing
firewall, certificates or runtime configuration.

| Requirement | Evidence/status |
| --- | --- |
| Supported formats, conflicts, ambiguity, notes, tolerance | Passed focused detector/adapter suite |
| Gate on/off, no fallback, V2 binding and PR delegation | Passed E2E-enabled and separately bundled disabled-production checks |
| Read-only preparation, confirmation, stale and duplicate reviews | Passed all-table hooks/snapshots and adapter checks |
| Complete cardio evidence, metadata-only and same-day activities | Passed adapter and cardio-service regressions |
| Historical V1 compatibility and existing UI | 335/338 broad checks; baseline failures and passing timeout recheck described above; all 38 extracted function bodies match parent |
| Production build | Passed |
| Whole-project TypeScript | Same 205 existing errors as parent; no new diagnostic identities after mapping relocated V1 diagnostics |
| Privacy and whitespace | Passed eight-file candidate review; nine private-original and two maintenance hashes unchanged; explicit-path checkpoint |
| Implementation acceptance | Awaiting review; no merge or activation authorized |

Earlier limitations remain in the [I.8.A.3d ledger](i8a3d-cardio-persistence.md).
This slice does not repair or claim to clear accepted baseline failures. Logs and
temporary verification scripts remain in ignored local locations.

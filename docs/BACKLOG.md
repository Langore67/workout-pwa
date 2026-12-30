# IronForge Canonical Backlog (Proposed)

**Review state:** Draft for Jeff's review. This is not an approved delivery plan.
**Evidence baseline:** `origin/main` at `5988358` (2026-12-30); open PRs #368 and
#369 are noted separately. The owner-reported Production M1 draft import is recorded
under IF-B001; no Production or physical-device state was independently verified in
this documentation update.

## Reading this backlog

- IDs `IF-B001` through `IF-B041` are immutable. Do not recycle an ID when scope or
  status changes. Split work under a new linked ID; retain the original as the parent.
- Priorities are proposed independently of status: P0 critical defect/data-integrity
  risk; P1 high-value near-term work; P2 planned enhancement; P3 future opportunity.
  **No currently confirmed P0 defect was found in this review.**
- Status describes evidence, not priority. `Audit required` means implementation or
  acceptance cannot be established from tracked evidence; it is not a claim of
  absence. `Deferred` retains the stated priority.
- All 41 entries were supplied by the product owner for this inventory. `Owner
  request` means retain and assess the item, not authorization to implement it.
  Entries explicitly marked `Owner proposal` are exploration/proposal work and need
  a scope decision before feature implementation.
- A merged PR proves integration into `main`, not Production deployment, real-data
  acceptance, or physical iPhone acceptance. Those require their own evidence.
- Preserve these architectural rules across all items: Start remains the Coach
  Dashboard; Coach Export is regenerated on demand; IronForge owns evidence,
  calculations, classifications, and constraints while AI interprets; technique work
  must not distort comparable strength; shared canonical engines remain authoritative;
  historical data is never silently rewritten; imports and repairs require explicit
  review.

## Canonical items

### IF-B001 — M1/M2 operational readiness

- **Intent:** Owner request. **Priority:** P1. **Status:** Partial; the approved M1
  draft was successfully imported in Production per the owner's report. Activation
  and full operational acceptance remain pending. Completed V2 workout association
  to an explicitly selected mesocycle occurrence is implemented and locally tested.
  Shared preview/commit prescription validation, assisted negative starting-load
  handling, and scheduled-override validation were implemented in merged PR #380.
  Independent QA passed 34/34 focused Chromium and iPhone
  WebKit cases; a final 18/18 mesocycle rerun also passed. A compacted interchange
  instruction string is included; the temporary PWA precache allowance is tracked
  under IF-B038. M2 population and full operational acceptance
  remain pending.
- **Objective:** Safely prepare and import the approved future-dated M1/M2 plans while
  retaining drafts, optional work, trials, alternating carries, and exit-review needs.
- **Dependencies:** Approved private plan and mapping manifests; production catalog
  bindings; the I.8 importer; isolated validation and duplicate-import protection.
- **Acceptance criteria:** Validate the complete approved calendars and every
  occurrence/prescription; retain optional and trial state, alternating carry
  schedules, notes, and exit-review criteria; prove future drafts do not activate or
  change today's schedule; prove a repeated import is rejected; preserve all existing
  production history and analytical evidence. A completed V2 return may be associated
  only to an explicitly selected exact occurrence/revision after completion; this
  retrospective association must remain distinct from frozen-at-start prescriptions.
  The V2 import and association must commit atomically; duplicate or active Gym
  conflicts must be rejected; ambiguous exercise/track matches must remain
  incomparable.
- **Evidence / related work:** [I.8.A.4c–e report](i8a4c-e-integrated-mesocycle-management.md);
  PRs [#365](https://github.com/Langore67/workout-pwa/pull/365),
  [#366](https://github.com/Langore67/workout-pwa/pull/366),
  [#370](https://github.com/Langore67/workout-pwa/pull/370),
  [#379](https://github.com/Langore67/workout-pwa/pull/379) (merged); [#380](https://github.com/Langore67/workout-pwa/pull/380) (merged); local Chromium and iPhone
  WebKit evidence in `tests/mesocycle-association.spec.ts` and
  `tests/mesocycle-persistence.spec.ts`. Current prescription fix evidence:
  `tests/mesocycle-import-validation.spec.ts` and the existing
  `tests/mesocycle-persistence.spec.ts` suite. Per owner report, the approved M1 was
  imported successfully as a Production draft; activation and full operational
  acceptance remain pending.

### IF-B002 — Exercise Trial Register

- **Intent:** Owner request. **Priority:** P1. **Status:** Partial; mesocycle trial
  occurrence support exists, but a complete register and lifecycle were not verified.
- **Objective:** Track trial candidates, evaluation dates and criteria, observations,
  trial status, adoption decisions, and the relevant Coach Handoff context.
- **Dependencies:** Canonical exercise identity; mesocycle occurrence/trial semantics;
  existing persistent coaching notes and Coach Export projection.
- **Acceptance criteria:** A trial retains its candidate identity, dates, criteria,
  observations, status and decision; trial notes flow into the intended handoff;
  adoption does not rewrite historical identity or completed evidence; optional and
  alternating occurrences remain distinct.
- **Evidence / related work:** `selection: "trial"` in the mesocycle contract and
  [I.8.A.4 report](i8a4c-e-integrated-mesocycle-management.md); PR #365. No complete
  Exercise Trial Register acceptance record was found.

### IF-B003 — Muscle-group exposure analytics

- **Intent:** Owner request. **Priority:** P1. **Status:** Partial; canonical movement
  and Training Exposure analytics exist, but this is not evidence of muscle-credit
  analytics.
- **Objective:** Report muscle targets and mesocycle trends using direct, indirect,
  and fractional set exposure without confusing muscle exposure with movement counts.
- **Dependencies:** Approved exercise-to-muscle target mapping; explicit fractional
  credit policy; canonical set-intent and movement taxonomy.
- **Acceptance criteria:** Define direct/indirect/fractional credit; show the source
  exercise, set, and target for every credited value; distinguish missing/unknown
  mappings from zero; provide period and mesocycle trends; verify totals against
  hand-calculated fixtures and preserve existing Training Exposure and strength
  outputs.
- **Evidence / related work:** [Training Exposure contract](technique-training-exposure.txt),
  [period comparisons](training-exposure-period-comparisons.txt), and taxonomy reports.
  These establish adjacent movement analytics, not muscle-group set credits.

### IF-B004 — Persistent qualitative coaching context

- **Intent:** Owner request. **Priority:** P1. **Status:** Partial; session notes and
  recent observations already persist/export, while the requested complete context
  lifecycle needs audit.
- **Objective:** Preserve useful movement-quality, stimulus, fatigue, and discussion
  observations across sessions and present them in the right coaching context.
- **Dependencies:** Existing session-note persistence, Training Signals, current
  Coach Export generation, and explicit scope/privacy rules.
- **Acceptance criteria:** Verify create/edit/retain behavior and session linkage;
  include only the intended recent context in the regenerated handoff; preserve raw
  observations and provenance; avoid deriving facts or silently replacing notes;
  confirm export size and mobile interpretation.
- **Evidence / related work:** PRs [#323](https://github.com/Langore67/workout-pwa/pull/323),
  [#325](https://github.com/Langore67/workout-pwa/pull/325),
  [#327](https://github.com/Langore67/workout-pwa/pull/327),
  [#332](https://github.com/Langore67/workout-pwa/pull/332); `coachIntelligence` and
  `recentNotesHandoff` modules. Existing work is adjacent, not proof of every desired
  persistence/use case.

### IF-B005 — Strength Signal confidence and consumer parity

- **Intent:** Owner request. **Priority:** P2. **Status:** Partial; V2 signal, anchor
  resolution, confidence fields, and comparable-strength context exist, but complete
  consumer parity and the intended confidence policy need reconciliation.
- **Objective:** Make strength trend and confidence understandable and consistent
  across Strength, Performance, MPS, progression, Coach Export, and related consumers.
- **Dependencies:** Canonical training eligibility/cohort rules and a documented
  boundary between aggregate signal and like-for-like exercise comparisons.
- **Acceptance criteria:** Inventory every consumer and its source; define confidence
  inputs/labels and phase effects; use the shared canonical calculation where parity
  is intended; keep aggregate and comparable-strength meanings separate; verify frozen
  historical outputs and explicit missing-evidence behavior.
- **Evidence / related work:** `computeStrengthSignalV2`, `anchorResolver`,
  `signalConfidence`, [strength signal report](technique-strength-signal.txt),
  [comparable-strength report](technique-comparable-strength.txt); PRs #342–345 and
  #357. RoadMapV2's broad “replace v1” wording is stale and must be narrowed by audit.

### IF-B006 — Phase Quality audit

- **Intent:** Owner request. **Priority:** P2. **Status:** Audit required; a Phase
  Quality model is present, but no complete owner-approved audit/acceptance ledger was
  identified.
- **Objective:** Confirm phase-quality interpretation is evidence-grounded, consistent,
  and clearly separated from strength and body-composition measurements.
- **Dependencies:** Current phase-quality model and canonical inputs; IF-B005 for any
  shared strength-confidence interpretation.
- **Acceptance criteria:** Inventory every displayed and exported phase-quality
  input, rule, confidence and limitation; compare all consumers; test sparse,
  conflicting and phase-transition evidence; document unchanged behavior and obtain
  owner review before changing analytical semantics.
- **Evidence / related work:** `src/body/phaseQualityModel.ts`,
  `src/body/signalConfidence.ts`, `src/pages/MpsPage.tsx`, and `RoadMapV2.txt` Layer 3.
  Code presence does not close the requested audit.

### IF-B007 — Personal Record audit, structured awards, Q.2 policy, and activation safeguards

- **Intent:** Owner request. **Priority:** P1. **Status:** Partial; prospective
  safeguards exist, but normal structured Gym/V2 award integration and Q.2 decisions
  remain gated.
- **Objective:** Keep PR eligibility correct and explainable while allowing only
  explicitly supported prospective awards and preserving historical PRs.
- **Dependencies:** Q.2 decisions for source provenance, assisted-load direction,
  bodyweight/repetition definitions, cohorts, orphaned records, reassignment, and
  malformed legacy data; atomic integration with normal session/import workflows.
- **Acceptance criteria:** Audit historical provenance and numerical correctness
  without mutation; document supported metrics and cohort limitations; wire supported
  awards into Gym/V2 transactions with retry/rollback/recompute tests; block unsupported
  or ambiguous records; prove backups and restores preserve all PRs; retain the
  production activation gate until separately accepted.
- **Evidence / related work:** [PR safeguards](technique-personal-record-safeguards.txt)
  §§21–23; [operational integration](technique-operational-pr-integration.txt);
  `i7-current-acceptance-ledger.txt`. This consolidates earlier provisional PR and
  activation entries; it does not authorize activation.

### IF-B008 — Exercise History analytics and comparability

- **Intent:** Owner request. **Priority:** P2. **Status:** Partial; occurrence-level
  planned-versus-completed comparison and explicit retrospective/frozen basis are
  implemented and locally tested. Full Exercise History analytics and consumer parity
  remain to be audited.
- **Objective:** Help a user compare an exercise's history only when identity,
  measurement, intent, execution cohort, and time basis are compatible.
- **Dependencies:** IF-B005 canonical eligibility; IF-B010 identity/taxonomy policy;
  approved treatment of technique, assistance, and legacy unknowns.
- **Acceptance criteria:** Show the canonical exercise and relevant track/cohort;
  state why records are or are not comparable; never infer equivalence from similar
  names; keep raw history visible; verify no change to PRs or aggregate calculations.
  Mesocycle occurrence comparisons must identify whether the prescription was frozen
  before execution or selected after completion, retain actual recorded values, and
  report ambiguous matches as unknown/incomparable.
- **Evidence / related work:** Exercise Log/progression consumers; PRs #297–298 and
  `technique-comparable-strength.txt`; local browser evidence in
  `tests/mesocycle-association.spec.ts`; [#379](https://github.com/Langore67/workout-pwa/pull/379) (open). Broader Exercise History scope and remaining
  gaps require audit.

### IF-B009 — Set termination and failure semantics

- **Intent:** Owner request. **Priority:** P2. **Status:** Proposed; current training
  contract explicitly has no termination field or inference.
- **Objective:** Distinguish muscular failure, technical failure, and intentional
  termination without conflating those observations with RIR.
- **Dependencies:** A versioned set-observation contract; compatibility with V1/V2,
  snapshots, backup/restore, coaching, Training Exposure, and PR eligibility.
- **Acceptance criteria:** Record each supported termination kind separately from
  RIR; distinguish absent from explicitly not reached/unknown; preserve raw legacy
  sets; define whether each kind affects exposure, comparison, or PR eligibility;
  reject ambiguous inputs and test import/export round trips.
- **Evidence / related work:** [Training contract](technique-training-contract.txt)
  explicitly states there is no termination field or inference;
  [personal-record safeguards](technique-personal-record-safeguards.txt) preserves
  current scope. No implementation PR identified.

### IF-B010 — Exercise identity and taxonomy governance

- **Intent:** Owner request. **Priority:** P1. **Status:** Partial; canonical IDs,
  aliases, redirects, movement taxonomy, and guarded maintenance exist, but complete
  catalog governance/coverage is not established.
- **Objective:** Maintain reliable exercise identities and classifications without
  silently merging, relabeling, or rewriting historical evidence.
- **Dependencies:** Explicit identity/merge policy; IF-B027 dry-run/repair safeguards;
  approved movement and laterality taxonomy.
- **Acceptance criteria:** Audit missing/invalid/conflicting classifications and
  unresolved aliases; require explicit source/target confirmation; dry-run and verify
  all affected tracks, sessions, sets, and PRs before commit; provide rollback-safe
  evidence; do not auto-merge names or backfill history.
- **Evidence / related work:** Movement taxonomy and maintenance PRs #305–307 and
  #346–348; `training-taxonomy-e1.txt`, `training-taxonomy-g1.txt`, and
  `carry-pallof-taxonomy-review-2026-12-04.txt`. This consolidates the former
  provisional catalog-governance item.

### IF-B011 — Non-destructive catalog cue enrichment

- **Intent:** Owner request. **Priority:** P3. **Status:** Proposed.
- **Objective:** Improve exercise cues and coaching utility without changing identity,
  programming, or historical records.
- **Dependencies:** IF-B010 identity governance; source/provenance and review rules for
  cue content.
- **Acceptance criteria:** Add only reviewed cue fields; preserve existing cues and
  aliases unless explicitly approved; show before/after values; ensure cue enrichment
  does not affect matching, prescriptions, strength calculations, or PRs; support
  rollback.
- **Evidence / related work:** Exercise catalog schema and seed metadata. No dedicated
  cue-enrichment PR or acceptance document was identified.

### IF-B012 — Gym functional audit

- **Intent:** Owner request. **Priority:** P1. **Status:** Audit required; no single
  current end-to-end Gym functional audit was found.
- **Objective:** Establish confidence in core workout recording, adjustment, recovery,
  finalization, and history behavior across supported devices.
- **Dependencies:** Current Gym screens and persistence contracts; test fixtures with
  isolated data; distinguish accepted baseline issues from new defects.
- **Acceptance criteria:** Agree on a concise functional matrix; test create/resume,
  edits, pending/completed set handling, interruption, finalization, reload, and
  history; verify workout/PR/analytical evidence; cover Chromium and iPhone WebKit and
  reserve physical acceptance for device-only behavior.
- **Evidence / related work:** Existing Gym/session tests, `testing-contract.md`, and
  `i7-current-acceptance-ledger.txt`. Prior focused regression runs do not equal this
  requested consolidated audit.

### IF-B013 — Streamlined V2 exercise/track binding

- **Intent:** Owner request. **Priority:** P1. **Status:** Partial; explicit binding
  and compatibility validation exist, but repeated manual binding remains a reported
  workflow problem.
- **Objective:** Reduce repeated binding effort while preserving exact identity and
  never silently resolving ambiguous exercises or tracks.
- **Dependencies:** IF-B010 identity/alias policy; existing V2 validation and compatible
  track resolver; privacy-safe storage for any remembered confirmed choices.
- **Acceptance criteria:** Match exact canonical IDs first; match compatible tracks
  and only approved aliases; allow remembered user-confirmed bindings with an explicit
  review/reset path; add search and alphabetical sorting; require user choice for
  ambiguous/unmatched cases; preserve V2 validation, stale-review protection, and
  historical import behavior.
- **Evidence / related work:** I.8.A.3 import workflow and PR #363; `i7e31-physical-iphone-acceptance.txt`
  records manual binding friction; `RoadMapV2.txt` lines 275–283 defers sorting/search.
  This absorbs the former provisional import-selector UX item and raises priority to
  the owner's P1.

### IF-B014 — Numeric keypad positioning

- **Intent:** Owner request. **Priority:** P2. **Status:** Proposed.
- **Objective:** Make numeric entry efficient on mobile without obscuring the active
  control or disrupting workout recording.
- **Dependencies:** IF-B012 Gym functional audit; device-specific browser and viewport
  behavior.
- **Acceptance criteria:** Define target fields and desired keypad placement; verify
  focus, scroll, validation, keyboard dismissal, orientation, and narrow viewports in
  iPhone WebKit; preserve data on interrupted entry and keep desktop behavior intact.
- **Evidence / related work:** No accepted keypad-positioning issue or implementation
  record identified. Keep separate from the broader Gym audit.

### IF-B015 — Operational progress indicators and logging

- **Intent:** Owner request. **Priority:** P1. **Status:** Partial; `appLogs` and
  logging for selected import/backup/maintenance operations exist, but broad import
  coverage and progress UX need audit.
- **Objective:** Tell users what long operations are doing and provide useful,
  privacy-safe diagnostics when they fail.
- **Dependencies:** Reuse `appLogs`; define operation IDs, lifecycle events, retention,
  and sensitive-data exclusions; coordinate with import flows, including IF-B001 and
  IF-B016.
- **Acceptance criteria:** Cover prepare/review/commit/cancel/failure for supported
  imports with consistent progress and result states; log safe operation metadata and
  diagnostics without credentials, tokens, private notes, or route data; test duplicate,
  cancellation, retry, and failure paths; preserve existing import behavior; provide
  a rolling view of the last 24 hours of operational logs using existing `appLogs`,
  without creating a parallel store or changing retention behavior.
- **Evidence / related work:** `src/appLog.ts`, `src/db.ts` AppLog store, backup and
  legacy-import logging. Existing code proves a foundation, not broad operation
  coverage.

### IF-B016 — MapMyWalk completion and iPhone acceptance

- **Intent:** Owner request. **Priority:** P1. **Status:** **Deferred by product
  direction**; code is merged, but requested backup-backed, measurement, and iPhone
  acceptance remains incomplete. Keep the Dec 8 test record intact.
- **Objective:** Finish confidence in MapMyWalk measurement preservation, duplicate
  protection, and iPhone connectivity without starting unapproved historical imports.
- **Dependencies:** The preserved Dec 8 test record; isolated copy of the specified
  backup; synthetic provider responses; authorized iPhone acceptance environment.
- **Acceptance criteria:** Complete backup-backed exact/possible duplicate checks and
  repeated-import zero-insert verification; verify all mapped measurements/units and
  missing values; complete iPhone connection/status/sync review; reconcile the Dec 8
  record without overwriting it; do not import activities or modify Production data
  during acceptance.
- **Evidence / related work:** PRs [#371–#377](https://github.com/Langore67/workout-pwa/pulls?q=is%3Apr+371..377);
  PR #373 explicitly reported the backup-backed duplicate test as unexecuted; PR #377
  adds synthetic aggregate and duplicate tests. Prior assistant IFB-001 is consolidated
  here. No Production or physical acceptance is inferred from merge status.

### IF-B017 — Independent QA framework

- **Intent:** Owner proposal. **Priority:** P1. **Status:** Proposed; define the
  independent-QA role and boundary before building tooling.
- **Objective:** Add a repeatable independent review layer for high-risk changes,
  separate from implementation-authored tests.
- **Dependencies:** Risk-based pathway definitions, test-data/privacy rules, and a
  precise list of changes requiring independent review.
- **Acceptance criteria:** Define reviewer independence and evidence format; require
  data-integrity, rollback, and compatibility checks for applicable High Risk work;
  keep synthetic/private evidence isolated; show that the framework detects a seeded
  defect without duplicating ordinary tests or blocking lightweight work unnecessarily.
- **Evidence / related work:** [Risk-based governance PR #361](https://github.com/Langore67/workout-pwa/pull/361)
  and `testing-contract.md` establish current pathway/testing practices. No separate
  independent-QA framework was identified.

### IF-B018 — Native iOS exploration

- **Intent:** Owner proposal / exploration only. **Priority:** P3. **Status:** Proposed;
  no native application implementation is authorized by this inventory.
- **Objective:** Determine whether a native iOS client would solve a demonstrated
  limitation that the installed PWA cannot address.
- **Dependencies:** A specific user problem, a comparison with current PWA behavior,
  and an explicit architecture/security/data-sync decision.
- **Acceptance criteria:** Deliver a read-only feasibility recommendation covering
  distribution, authentication, offline data, backup/restore, sync, maintenance cost,
  and feature parity; do not create an app or move private data during exploration.
- **Evidence / related work:** Existing PWA, Workbox, Safari/iPhone acceptance records.
  No native-iOS PR or approved implementation scope identified.

### IF-B019 — AI-assisted catalog governance

- **Intent:** Owner proposal / exploration only. **Priority:** P3. **Status:** Proposed.
- **Objective:** Evaluate whether AI can help reviewers find catalog aliases,
  classification gaps, or duplicate candidates without becoming an identity authority.
- **Dependencies:** IF-B010/IF-B027 deterministic catalog and repair contracts; privacy
  policy and a human-review workflow.
- **Acceptance criteria:** Suggestions include evidence and uncertainty; ambiguous
  candidates remain unresolved; no automatic identity merge, catalog write, history
  rewrite, or external upload occurs; deterministic validation and explicit user
  confirmation remain authoritative.
- **Evidence / related work:** Existing alias, taxonomy, and maintenance services.
  No AI catalog-governance feature or accepted provider contract identified.

### IF-B020 — Advanced coaching pattern recognition

- **Intent:** Owner proposal / exploration only. **Priority:** P3. **Status:** Proposed.
- **Objective:** Explore higher-level patterns while retaining evidence boundaries and
  keeping coaching interpretation separate from IronForge calculations.
- **Dependencies:** IF-B004 qualitative context, IF-B005 canonical signal policy, and
  explicit limits for evidence sufficiency and uncertainty.
- **Acceptance criteria:** Use only supplied evidence; distinguish observation from
  inference; state uncertainty and counterevidence; never alter prescriptions,
  classifications, PRs, or historical records; validate with synthetic and reviewed
  examples before user-facing rollout.
- **Evidence / related work:** Coach intelligence and export systems, PRs #321–363;
  `coach-consumer-test4.txt`. No new pattern-recognition contract identified.

### IF-B021 — Training Calendar

- **Intent:** Owner request. **Priority:** P1. **Status:** Partial; mesocycle schedules
  exist, but a generalized training calendar was not verified.
- **Objective:** Present planned and completed training dates, optional/trial choices,
  and schedule changes in one clear calendar view.
- **Dependencies:** IF-B001 and IF-B035; canonical schedule/lifecycle rules and
  occurrence links.
- **Acceptance criteria:** Separate planned, completed, skipped, optional-not-selected,
  and unplanned work; support date/week navigation; preserve future drafts and current
  schedule; never infer completion from a plan; reconcile calendar with Gym, History,
  and Coach Handoff.
- **Evidence / related work:** PR #365 and
  [mesocycle report](i8a4c-e-integrated-mesocycle-management.md). Current schedule
  manager is not proof of a general calendar feature.

### IF-B022 — Aerobic Base Assessment

- **Intent:** Owner request. **Priority:** P2. **Status:** Partial/audit required;
  aerobic-base evidence and goal progress exist, but a complete assessment contract
  was not verified.
- **Objective:** Assess aerobic-base development from comparable cardio evidence and
  clearly expose data quality and limitations.
- **Dependencies:** Canonical cardio metrics, type/format comparability, and approved
  period/window definitions.
- **Acceptance criteria:** Define qualifying activities and minimum evidence; compare
  only compatible type/format/measurement conditions; show missingness and confidence;
  test with synthetic cases and verify no embedded conditioning is double-counted.
- **Evidence / related work:** PR #310 (“Add aerobic base cardio evidence and goal
  progress”), #301 (structured cardio metrics), and cardio comparison docs. Audit
  whether this request extends the existing evidence or names the same capability.

### IF-B023 — Pace-adjusted heart-rate trends

- **Intent:** Owner request. **Priority:** P3. **Status:** Proposed.
- **Objective:** Help interpret heart-rate change in the context of pace while avoiding
  unsupported fitness or causal claims.
- **Dependencies:** Reliable HR and speed/pace units; compatible activity type/format;
  missing-value and confidence rules; IF-B022 assessment scope.
- **Acceptance criteria:** Preserve raw HR and pace; compare only compatible records;
  document the adjustment formula and uncertainty; never synthesize absent values;
  validate unit conversion and edge cases against hand-calculated fixtures.
- **Evidence / related work:** Cardio HR and comparability work in PRs #283–285 and
  MapMyWalk measurement mapping in #377. No pace-adjusted trend implementation found.

### IF-B024 — Walking route/elevation comparability

- **Intent:** Owner request. **Priority:** P3. **Status:** Proposed; provider data
  availability and lawful/secure handling need audit.
- **Objective:** Improve interpretation of walking performance when route and elevation
  materially affect the comparison.
- **Dependencies:** Verified route/elevation source fields, privacy policy, canonical
  activity contract, and comparability rules.
- **Acceptance criteria:** Use only supplied route/elevation evidence; retain units and
  provenance; do not infer a route or elevation from distance; compare only when
  evidence is sufficient; protect location data in logs, exports, tests, and fixtures.
- **Evidence / related work:** Canonical cardio contract and MapMyWalk v7.1 work #371–377.
  This review did not establish route/elevation availability in the verified API
  response.

### IF-B025 — Cardio-strength interference analysis

- **Intent:** Owner request. **Priority:** P2. **Status:** Partial; proximity context
  exists, but broader validated analysis needs audit.
- **Objective:** Explain temporal cardio/strength relationships without implying
  causation or misrepresenting comparable strength.
- **Dependencies:** Canonical cardio activity classification, session dates, IF-B005
  comparison rules, and confidence policy.
- **Acceptance criteria:** Define the temporal window and comparable evidence; keep
  correlation distinct from causation; separate embedded conditioning from dedicated
  cardio; preserve historical values and expose sparse-data limitations.
- **Evidence / related work:** PR #292 (cardio-strength proximity), PR #310 (aerobic
  base evidence), `cardioStrengthInterferenceContext.ts`, and cardio comparison docs.

### IF-B026 — Information icon audit

- **Intent:** Owner request. **Priority:** P3. **Status:** Audit required.
- **Objective:** Ensure information/help icons are useful, consistently accessible,
  and describe current behavior accurately.
- **Dependencies:** Current information registry and screen inventory; no data/schema
  dependencies expected.
- **Acceptance criteria:** Inventory icon meaning, content, keyboard/touch access,
  screen-reader labeling, viewport placement, and stale text; correct only verified
  defects; confirm no workflow or data behavior changes.
- **Evidence / related work:** `src/config/information/informationRegistry.ts` and
  information components. No consolidated icon audit was found.

### IF-B027 — Generalized data hygiene and repair framework

- **Intent:** Owner request. **Priority:** P1. **Status:** Partial; read-only dry-run,
  transactional execution, and typed repair safeguards exist, but generalized coverage
  and operational completeness need audit.
- **Objective:** Make data repairs reviewable, scoped, reversible, and evidence-backed.
- **Dependencies:** IF-B010 identity policy; per-domain invariants; backups and explicit
  user authorization for every write.
- **Acceptance criteria:** Require dry-run hash and fresh-state checks; show exact
  before/after inventory; execute atomically with rollback; verify postconditions;
  preserve unrelated rows and logs; never silently backfill, delete, or rewrite history.
- **Evidence / related work:** PR #306 (read-only maintenance dry run), #307
  (transactional execution), #308 (typed exercise repair), and `executeMaintenanceScript.ts`.
  Existing services are a foundation, not proof of a generalized UI/workflow.

### IF-B028 — Legacy movement coverage recommendations

- **Intent:** Owner request. **Priority:** P2. **Status:** Proposed.
- **Objective:** Identify legacy exercises with incomplete movement coverage and offer
  evidence-based recommendations for owner review.
- **Dependencies:** IF-B010 taxonomy, IF-B027 dry-run/repair workflow, and an approved
  recommendation-vs-write boundary.
- **Acceptance criteria:** Report exact canonical IDs and missing/invalid fields;
  distinguish unresolved identity from missing classification; provide candidate
  mappings with rationale and confidence; require explicit review before any write;
  prove reports do not change catalog/history.
- **Evidence / related work:** PR #304 (align movement coverage with Training Exposure),
  taxonomy PRs #346–348, and movement taxonomy review docs.

### IF-B029 — Chart consistency and modernization audit

- **Intent:** Owner request. **Priority:** P2. **Status:** Audit required; some charts
  were modernized, but a complete cross-chart audit was not found.
- **Objective:** Make chart behavior, terminology, accessibility, and responsive
  presentation consistent while retaining accurate underlying metrics.
- **Dependencies:** Current chart inventory, canonical data definitions, and documented
  migration/rollback criteria.
- **Acceptance criteria:** Inventory metrics, scales, time windows, empty states,
  accessibility, and responsive behavior; identify inconsistent definitions before
  styling work; migrate only where evidence supports it; verify data equivalence and
  avoid unrelated chart-library replacement.
- **Evidence / related work:** PR #320 (modernize strength charts),
  [ChartMigrationAudit.md](ChartMigrationAudit.md), and existing chart regression tests.
  The audit explicitly recommended keeping Recharts at that time.

### IF-B030 — Body-part measurement coaching integration

- **Intent:** Owner request. **Priority:** P2. **Status:** Audit required; body
  measurements and body-composition coaching exist, but the requested integration
  scope is unclear.
- **Objective:** Use relevant body-part measurements as contextual evidence for
  coaching without creating unsupported causal claims.
- **Dependencies:** Defined body-part measurement quality/rounds, phase-quality and
  confidence policies, and IF-B005 consumer boundaries.
- **Acceptance criteria:** State which measurements are used and why; preserve source,
  date, units, and confidence; distinguish observation from interpretation; show
  sparse/conflicting evidence; verify existing body-composition outputs and historical
  measurements remain unchanged.
- **Evidence / related work:** Body measurement PRs #295–296 and body-composition PRs
  #317–319; `phaseQualityModel.ts` and MPS coaching. No exact integration contract
  identified.

### IF-B031 — Coach Export housekeeping

- **Intent:** Owner request. **Priority:** P3. **Status:** Audit required; do not treat
  this broad label as authorization for another export redesign.
- **Objective:** Identify and remove confirmed maintenance defects or redundant
  presentation while keeping the canonical evidence and on-demand generation model.
- **Dependencies:** A concrete defect inventory; IF-B033/IF-B034 decisions stay separate.
- **Acceptance criteria:** Each change has a reproducible defect and explicit output
  invariant; preserve provenance, limitations, privacy, and source evidence; verify
  Start/Handoff and Progress parity; no silent truncation or automatic background
  regeneration.
- **Evidence / related work:** Coach Export/Handoff PRs #321–363 and the export format
  reference. Native handoff acceptance and all-history scope are tracked separately
  under IF-B033 and IF-B034.

### IF-B032 — Data-driven dashboard trend indicators

- **Intent:** Owner request. **Priority:** P2. **Status:** Proposed.
- **Objective:** Show meaningful trend indicators on Start/other dashboards using
  established evidence, not arbitrary or duplicate heuristics.
- **Dependencies:** IF-B005 shared signal definitions, IF-B006 Phase Quality audit,
  canonical time windows, and confidence/missingness conventions.
- **Acceptance criteria:** Every indicator traces to a named canonical metric/window;
  show confidence and unavailable states; avoid duplicate or contradictory signals;
  preserve Start as the Coach Dashboard; validate values against calculation fixtures.
- **Evidence / related work:** Current Start, Progress, MPS, Strength, and Coach Export
  metrics; `RoadMapV2.txt` Layers 1, 4, and 5. No distinct accepted dashboard-indicator
  contract identified.

### IF-B033 — Native iPhone Coach Handoff acceptance

- **Intent:** Owner request. **Priority:** P1. **Status:** Acceptance pending for the
  current optimized daily payload.
- **Objective:** Confirm actual native ChatGPT composer paste-and-submit behavior, not
  only browser-emulated clipboard behavior.
- **Dependencies:** Current Production/accepted app version; IF-B031 stable payload and
  export format; user-run device check.
- **Acceptance criteria:** Copy the complete handoff, paste and submit it in the native
  iPhone composer; verify beginning, ending, and successful submission; record pass or
  failure and payload version without retaining private coaching content. If it fails,
  create a reviewed recovery design rather than silently splitting/truncating.
- **Evidence / related work:** [daily historical scope report](coach-export-daily-historical-scope.txt)
  records this acceptance as pending; prior `i7-current-acceptance-ledger.txt` device
  success predates the optimized daily payload. This consolidates the former
  provisional native-handoff item.

### IF-B034 — Comprehensive historical Coach Export

- **Intent:** Owner request. **Priority:** P2. **Status:** Proposed/deferred; distinct
  from accepted daily `daily_5_windows_v1` export.
- **Objective:** Provide a deliberately scoped longer-history coaching handoff while
  retaining the canonical source and privacy boundaries.
- **Dependencies:** Approved historical windows/population, export-size policy,
  interpretation contract, and IF-B033 native capacity results.
- **Acceptance criteria:** State exact history coverage and exclusions; preserve
  provenance, uncertainty, identity, and analytical limitations; validate complete
  decoding and source parity; retain on-demand generation; do not silently remove
  evidence or change current daily output. Consider multipart only as a separately
  reviewed option if necessary.
- **Evidence / related work:** `i7-current-acceptance-ledger.txt` calls comprehensive
  historical export a separate future initiative; `coach-export-mobile-optimization.txt`
  §27 labels multipart a proposal, not implemented. This absorbs the prior provisional
  all-history export item.

### IF-B035 — Mesocycle editing and cross-week rescheduling

- **Intent:** Owner request. **Priority:** P2. **Status:** Documented limitation;
  follow-up scope needs owner review.
- **Objective:** Make safe plan revisions and schedule changes easier than hand-editing
  and reimporting a complete higher revision.
- **Dependencies:** Existing versioned import/revision, occurrence lifecycle, frozen
  session snapshots, backup/restore, and schedule overlap protections.
- **Acceptance criteria:** If approved, edit as a higher immutable revision; preserve
  started/completed occurrences and their frozen targets; allow only explicitly
  validated cross-week moves; prevent overlap and duplicate starts; verify rollback,
  backup restore, Coach Export, optional work, alternating carries, trials, and exit
  review. Do not rewrite history.
- **Evidence / related work:** [mesocycle implementation report](i8a4c-e-integrated-mesocycle-management.md)
  records no field-by-field editor and same-week-only rescheduling; PRs #365, #366,
  and #370. This consolidates the prior provisional mesocycle follow-up.

### IF-B036 — Date-first backup filename convention

- **Intent:** Owner request. **Priority:** P2. **Status:** Implemented in open PR #368;
  not merged/released at this evidence snapshot.
- **Objective:** Apply the date-first local-time name consistently to full database
  backup exports.
- **Dependencies:** Existing backup export entry points; compatibility with old names.
- **Acceptance criteria:** Verify all full-database backup export paths use
  `YYYY-MM-DD_HHmmss_workoutapp.json` in local time; confirm contents/schema/restore
  behavior unchanged and older filenames remain importable.
- **Evidence / related PR:** [PR #368](https://github.com/Langore67/workout-pwa/pull/368)
  is open and its Cloudflare Pages check is green. A successful check is not a merge
  or Production acceptance.

### IF-B037 — Manage Templates mobile layout

- **Intent:** Owner request. **Priority:** P2. **Status:** Implemented in open PR #369;
  not merged/released at this evidence snapshot.
- **Objective:** Give template names useful width on iPhone while preserving folder,
  rename, and action-menu access and the desktop layout.
- **Dependencies:** Existing template functionality and responsive CSS; iPhone WebKit
  validation.
- **Acceptance criteria:** Short and long names do not break mid-word or overflow;
  mobile folder selection occupies its own row; rename/action controls remain
  reachable; desktop layout and all template names/actions are unchanged; test in
  iPhone WebKit and review physical behavior if required by the release pathway.
- **Evidence / related PR:** [PR #369](https://github.com/Langore67/workout-pwa/pull/369)
  is open and its Cloudflare Pages check is green. A successful check is not physical
  acceptance or Production release.

### IF-B038 — PWA bundle optimization and code splitting

- **Intent:** Owner request. **Priority:** High (proposed). **Status:** Backlog.
- **Objective:** Reduce the main JavaScript bundle size and improve application
  loading, update efficiency, and scalability.
- **Dependencies:** Existing offline-first PWA and service-worker behavior; bundle
  composition analysis.
- **Acceptance criteria:** Analyze bundle composition and largest dependencies;
  implement targeted route and dependency code splitting; preserve full offline
  functionality; validate Chromium, iPhone WebKit, and installed PWA; establish a
  bundle-size budget and automated CI checks; document before/after bundle sizes and
  performance; reassess the temporary 3 MiB Workbox limit.
- **Interim mitigation:** The temporary 3 MiB Workbox precache limit is an interim
  mitigation, not completion of IF-B038.
- **Evidence / related work:** [PR #381](https://github.com/Langore67/workout-pwa/pull/381)
  raises the Workbox precache ceiling to 3 MiB so the current main bundle remains
  precached. PR #380's mesocycle-formatting work
  exposed the existing threshold. Bundle analysis and code splitting remain backlog
  work; no optimization completion is claimed.

### IF-B039 — Mesocycle review and navigation UX

- **Intent:** Owner request from Production M1 acceptance testing. **Priority:** P1
  (proposed). **Status:** Backlog.
- **Objective:** Make mesocycle planning, review, and import confirmation easier to
  navigate and read while preserving existing plans and workout evidence.
- **Dependencies:** IF-B001; existing template, mesocycle, schedule, and import
  workflows.
- **Acceptance criteria:**
  - **Navigation:** Move primary Mesocycles navigation under Templates, not More;
    organize Templates, Mesocycles, and Weekly Schedule as related training-planning
    functions; preserve existing direct URLs.
  - **Review and readability:** Display human-readable canonical exercise and track
    names; move UUIDs into expandable diagnostics; collapse weeks and workouts by
    default; present prescriptions compactly; distinguish required, optional,
    alternating, and trial exercises; highlight recovery weeks and prescription
    overrides.
  - **Import experience:** Provide a compact validation summary; consolidate
    duplicate validation messages; make import confirmation controls easy to locate.
  - **Acceptance:** Validate desktop Chromium and physical iPhone usability; preserve
    existing plans, revisions, bindings, and history; make no schema or persistence
    changes.
- **Evidence / related work:** Owner-reported Production M1 draft import and review
  feedback; dependency IF-B001. No UI changes are included in this documentation-only
  update.

### IF-B040 — Legacy V1 Session Notes heading tolerance

- **Intent:** Owner request. **Priority:** P1 (proposed). **Status:** Implemented;
  local automated acceptance passed; Preview and physical acceptance pending.
- **Objective:** Accept valid legacy V1 workouts whose standalone Session Notes
  heading omits the colon, without changing parsed results or existing import safety.
- **Dependencies:** Existing V1 format detection, legacy parser, import review, and
  duplicate safeguards.
- **Acceptance criteria:** Accept an exact standalone Session Notes heading with or
  without a trailing colon and supported capitalization/spacing; preserve inline
  colon-delimited and multiline notes; keep format detection and parsing aligned;
  retain exercise names and ordinary prose rather than misclassifying them as section
  headings; leave V2 and cardio semantics, validation, bindings, duplicate protection,
  and persistence unchanged; verify equivalent parsed and persisted workout results.
- **Evidence / related work:** `tests/activity-import-adapters.spec.ts` passed 88/88
  cases across Chromium and iPhone WebKit; `tests/import-activity-ui.spec.ts` passed
  49/52 in the full run, and the three timeout cases passed on isolated retry with a
  60-second timeout. `npm run build` passed. Related PR: #383.

### IF-B041 — Hume Body Pod Bluetooth Integration

- **Intent:** Owner request. **Priority:** P2 (proposed). **Status:** Backlog.
- **Objective:** Assess whether Hume Body Pod measurements can be read safely and
  imported into IronForge without disturbing existing body-composition records or the
  manual workflow.
- **Dependencies:** Protocol/SDK feasibility and documented device/platform access.
- **Acceptance criteria:** Assess protocol and SDK feasibility and platform
  compatibility; define supported measurement mapping and source provenance; design
  duplicate prevention; require read-only device access; validate with physical-device
  acceptance; preserve all historical body-composition records and the existing manual
  import workflow. No implementation is authorized by this backlog item.
- **Evidence / related work:** Owner request; protocol and SDK feasibility remain to
  be established. This item is documentation only in the current PR.

## Consolidation map from the earlier provisional assessment

| Earlier provisional entry | Canonical owner ID | Disposition |
|---|---|---|
| MapMyWalk backup-backed duplicate acceptance | IF-B016 | Consolidated into deferred MapMyWalk completion/acceptance. |
| Import selector search and sorting | IF-B013 | Consolidated and raised to owner-priority P1; includes safe matching and remembered confirmed bindings. |
| Signal confidence/consumer parity | IF-B005 | Retained as one audit/reconciliation item. |
| PR policy, history, and activation | IF-B007 | Consolidated under Q.2, with activation safeguards explicit. |
| Native daily-export acceptance | IF-B033 | Kept separate from historical export scope. |
| Comprehensive historical export / multipart option | IF-B034 | Multipart remains a possible design option, not an independent backlog item. |
| Mesocycle inline edits and cross-week moves | IF-B035 | Consolidated as one revision/scheduling enhancement. |
| Catalog identity/taxonomy governance | IF-B010 / IF-B027 | Catalog-specific governance and generalized repair framework remain separate but dependent. |
| Date-first backup filename | IF-B036 | Linked to open PR #368. |
| Manage Templates mobile layout | IF-B037 | Linked to open PR #369. |

## Recommended backlog maintenance workflow

1. Keep this file as the single current inventory; preserve `RoadMapV2.txt` as
   historical documentation. Link to detailed acceptance ledgers rather than copying
   them into this file.
2. Require each PR to cite one or more IF-B### IDs and state what acceptance criteria
   it covers. For exploratory proposals, record the owner's scope decision before
   implementation begins.
3. Update status only when evidence changes: `Proposed` → `In progress` →
   `Implemented, acceptance pending` → `Released` (only after verified deployment and
   required acceptance). Use `Deferred` with the priority retained. Record `Audit
   required` where facts are uncertain.
4. At merge, mark code integrated, not automatically released. At release, link the
   deployment and smoke/physical acceptance evidence; leave explicit gaps open.
5. Preserve IDs and history. Split materially different policies/implementation slices
   into child IDs; close duplicates by linking their disposition to the canonical ID.
   Never delete an item merely because its PR merged.
6. Review open IDs at release planning and quarterly/mesocycle boundaries. Record
   priority changes and reasons separately from status changes.

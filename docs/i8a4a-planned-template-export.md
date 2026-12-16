# I.8.A.4a — Planned Workout Templates in Coach Export

Governance: High Risk, bounded read-only export-contract change. Automated
acceptance was completed before this requested checkpoint commit and PR.

## Scope and architecture

Export every nonarchived template, including empty and unscheduled templates and
templates whose folder is archived. Preserve exact IDs, folder context, explicit
schedule references, order, groups, variant references and coaching notes. Missing
references remain missing. Duplicate names never select substitute bindings.

The metrics loader reads template items, folders and variants alongside its existing
sources. A pure projection adds optional plannedWorkoutTemplates evidence to Metrics,
State and Report. The existing report formatter renders it once; Progress and Start
inherit the section through their existing shared export calls. Advanced preview
and handoff clipboard use that same text. History's recent-notes copy/download and
session exports remain separate historical artifacts; no plans are appended there.

No schema, persistence, backup format, imports, schedules, templates, analytics,
training intent, PR rules, coaching protocol or workout return contract changes.
There is no planning input to completed exposure or performance calculations.
Rollback is removal of the code change; no database rollback or migration is needed.

The write-guard test exposed pre-existing missing-default initialization in the
export's configuration readers. The export now opts out of that initialization:
getCurrentPhase uses its existing nonpersisting option; getStrengthSignalConfig and
computeStrengthSignalV2 accept a narrow nonpersisting configuration-read option.
All other callers retain their defaults. No strength calculation, identity selection,
eligibility rule or numeric fallback is changed. Configuration is resolved in memory
without creating app_meta rows, including on an empty database.

## Execution evidence and interpretation

StartPage.startFromTemplate seeds pending warmup/working sets using numeric item
overrides or track defaults. Negative counts seed no sets; positive fractional
counts cause the existing loop to round up. GymPage uses nullish item-over-track
fallback for displayed set and repetition targets. Export reports that fallback,
retaining explicit zero and distinguishing unavailable numeric values as null.

Repetitions are targets, not observations; metric and tracking modes determine
applicability. Existing sessions can prefer SessionItems over live template items.
Nothing here freezes targets or claims old sessions used today's template.

Gym coaching consumes track RIR minimum. Stored RIR maximum remains stored evidence.
Track rest defaults do not initialize the Gym timer: its initial state is 120 seconds
and the user can adjust it. Weight jump is an increment, never a starting load.
Grouping, track/template scheme JSON and unknown override fields are preserved as
stored metadata, not applied execution rules. Notes and cues stay unstructured.

Repeated track references remain separate exported items. Their execution field is
null and an issue explains the limitation: Gym's plan lookup uses track ID and the
last item wins. No occurrence-binding change is introduced.

Canonical exercise resolution reuses existing exact-ID merge traversal, with cycles
and missing targets reported. Tracks retain their stored IDs; no track redirect
model exists. Variants retain source and resolved IDs, with missing targets,
cycles, ownership mismatches and archive status identified. Name ambiguity is
reported separately from the authoritative persisted ID binding.

## Independent prototype assessment

Reviewed the supplied patch, README and personal plan structure outside Git. None
was applied or copied into fixtures or deployed assets. The base matches f31a80b.

Confirmed gaps in the experimental prototype:

- planReport filters to imported plan-bearing templates and omits ordinary templates;
  archived folders suppress otherwise nonarchived templates.
- It appends reports at individual Progress/Start call sites rather than carrying
  evidence through Metrics/State/Report; other consumers can diverge.
- Reporting omits canonical identity/variants/groups/schedule context and much of
  the available defaults; rep reporting depends on an item minimum override.
- Its latest-session comparison uses current prescriptions without execution-time
  snapshots and joins sets by track, which cannot disambiguate repeated occurrences.
- Eight-week validation represents five repeated workout definitions per cycle,
  not distinct weekly prescriptions. Effort/rest/load/non-rep goals remain notes.
- Track-name matching is separate from canonical exercise resolution. Explicit
  manual selections can bind unrelated exercises; track type/mode/variant changes
  are not all checked by the stale-catalog comparison.
- Duplicate detection uses folder names and cycle starts rather than stable source
  revision identity/content receipts. Identical starts within one input are blocked
  by ordering validation, but replay policy is not a durable import contract.
- Install has transactional failure rollback, but no explicit later undo service.
- Manual checkpoints snapshot a subset of item fields on mutable template records;
  changes to names, grouping, track defaults and other programming context can escape
  revision detection. There are no immutable execution-linked programming revisions.
- The smoke test does not establish backup/restore, canonical catalog, real template
  editor/Gym compatibility, integration regressions or physical acceptance.

Keep subsequent prescription execution, import contracts/preview, transactional
import/revisions/undo and planned-versus-completed analysis in separate High Risk
subslices under I.8.A.4. This slice does not authorize any of them.

## Representative synthetic excerpt

The real section includes a single interpretation legend and complete JSON lines.
This abbreviated example illustrates the available evidence, not a new import format:

```text
Planned Workout Templates
Schedule status: active.
Template {"id":"scheduled","name":"Legacy","folder":{"id":"first","name":"First","status":"archived"},"schedule":"referenced"}
Item {"id":"second","trackId":"track","sourceExerciseId":"old","canonicalExerciseId":"canonical","exerciseName":"Example","variant":{"sourceId":"variant","resolvedId":"variant","name":"Neutral grip"},"defaults":{"warmupSets":2,"workingSets":3,"repMin":5,"repMax":8,"rirMin":0,"rirMax":null,"restSeconds":180,"weightJump":0},"overrides":{"warmupSets":null,"workingSets":0,"repMin":0,"repMax":null},"execution":{"warmupSets":2,"workingSets":0,"repMin":0,"repMax":8}}
Template {"id":"unscheduled","name":"Independent","schedule":"unscheduled"}
```

## Acceptance ledger

Physical acceptance is not yet performed.
Acceptance requires all active templates and exact references to be represented,
unknowns and unsupported values to be explicit, identical section content across
shared export consumers, historical sections unchanged, and no database writes.

- PASS: final production build. Existing large-chunk warning remains.
- BASELINE: TypeScript exits nonzero with 205 diagnostics before and after. After
  ignoring shifted line/column locations, no new diagnostic identities were added.
- PASS: 216 existing Coach Export format, programming-context, AI handoff and
  History recent-notes regression cases across Chromium and iPhone WebKit.
- Initial integrated runs failed two new write-guard cases on pre-existing
  app_meta initialization. Those failures were investigated, not counted as passes.
  The nonpersisting export configuration option resolves the cause. A subsequent
  focused run passed all 10 new checks, including exact database before/after
  snapshots and creating/updating/deleting hooks on every table.
- PASS: final strengthened checks (configuration explicitly cleared) and anchor
  regressions: 60/60 across Chromium and iPhone WebKit, comprising 10 new export
  checks and 50 existing anchor checks. Together with the 216 reused regressions,
  276 distinct checks passed. No full-repository suite or private audit was run.
- PASS: shared Metrics/State/Report formatting parity, Progress clipboard versus
  Start planned-section parity, and exact Advanced-preview/clipboard parity.
- PASS: removing only the planned section leaves the historical export identical.
- PASS: whitespace review; only the 13-file approved inventory is staged. No personal
  plan copies or deployed assets are included.
- PASS: isolated Cloudflare Preview UI acceptance in Chromium and iPhone WebKit;
  4/4 end-to-end tests passed. The original physical discrepancy was not reproduced.
- LIMITATION: the original physical discrepancy remains unresolved; its browser
  origin/storage context and cause were not established. The user accepted release
  with this limitation on 2026-12-16.
- LIMITATION: template-specific override editing is not exposed in the Templates UI
  and was not tested. Template editing changes remain outside this slice.
- NOT RUN: production smoke test. This remains for the authorized post-merge step.

The test harness leaves the mounted app before guarding export generation. Existing
UI initialization and comparison-cache behavior is outside this projection and is
unchanged. The new projection and guarded metrics/report/text generation write
nothing, including when configuration defaults are absent. No backup/restore API
is modified or invoked; JSON-round-tripped synthetic sources produce the same
projection. A full restore regression is not claimed for this read-only slice.

## Exact candidate inventory

```text
docs/RoadMapV2.txt
docs/i8a4a-planned-template-export.md
src/config/appConfig.ts
src/lib/coachExport/buildCoachExportMetrics.ts
src/lib/coachExport/plannedWorkoutTemplates.ts
src/lib/coachExport/types.ts
src/lib/coachReport/buildCoachReport.ts
src/lib/coachReport/coachReportTypes.ts
src/lib/coachReport/formatCoachReportText.ts
src/lib/coachState/buildCoachState.ts
src/lib/coachState/coachStateTypes.ts
src/strength/v2/computeStrengthSignalV2.ts
tests/planned-workout-templates.spec.ts
```

Repository inspection: feature/i8a4a-planned-template-export was created from main.
At implementation start, HEAD and fetched origin/main both equaled
f31a80b16877eef013611c6960ca8582252c5553. No files were staged at acceptance.
I.8.A.4 follows the roadmap's I.8.A.3 initiative. The pre-existing untracked oauth.zip
was not opened, modified or staged. Local command output and
synthetic browser artifacts are under Git-ignored coverage/test-results paths.

## I.8.A.4a.1 Preview acceptance

Automated acceptance ran against `https://b72dd5e4.workout-pwa-968.pages.dev`, the
deployed `f37f488` implementation, using isolated browser contexts and UI-created
synthetic templates (no IndexedDB seeding). The four tests passed across Chromium
and iPhone WebKit:

1. Empty context produced `Templates: none.`
2. UI-created M1 with two exercises appeared on Start without a reload, in order,
   with distinct canonical exercise and track IDs and supported stored defaults.
3. A later template appeared in the next handoff; archive excluded it.
4. Templates survived reload. Progress Coach Export and Start Advanced / Preview
   contained identical planned sections; clipboard text matched the preview.
5. Copy Coaching Instructions remained protocol-only. The handoff retained the full
   V2 return contract. No copy-time IndexedDB write was observed; sessions, sets and
   track PRs remained empty in the synthetic browser database.

The acceptance-test/documentation checkpoint `0a5da2c` was subsequently deployed
successfully at `https://cfd27c39.workout-pwa-968.pages.dev`; it contained no
application-source changes. Automated acceptance did not reproduce the earlier
discrepancy; the result on the original physical PWA context remains unresolved and
was accepted as a release limitation. The browser/storage-origin hypothesis is
unverified. The Templates UI has no template-override editing control, so
override-edit freshness remains untested.

Limits: templates reflect current storage, not historical prescriptions. No inferred
name-only schedule bindings, note parsing, prescription scoring, frozen execution
context or mesocycle behavior. Full template coverage grows handoff size; no silent
truncation or arbitrary limit is introduced. Existing unrelated TypeScript and build
warnings are not repaired in this slice.

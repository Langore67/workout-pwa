# IF-B042 / IF-B006 Slice 1D — Independent Coach assessment domains

## Architecture and policy

Slice 1D projects the existing analytical engines into one deterministic
`CoachAssessmentProjection`. It does not add a composite score or alter Strength
Signal, comparable-strength, PR, Phase Quality, Lean Preservation, goal or aerobic
calculations. `buildCoachExportMetrics` builds the projection after those results
are available. The same object is passed to the Start Coach Dashboard model and
the shared report used for Coach Export and Gym Coach Handoff.

The six domains are strength development, mesocycle execution, muscle development
and preservation, body composition, training execution and recovery, and aerobic
development. Each retains its existing classification, evidence scope, observations,
freshness where available, applicable confidence semantics, and limitations.
Aggregate Strength Signal is identified as context and cannot alone assert direct
comparable progression. Preservation is not presented as demonstrated muscle growth.
Occurrence comparisons remain linked-session evidence; schedule resolution is
unchanged.

Primary objective only sets presentation priority for a recognized evidence domain.
Mesocycle objective remains separate programming context. Body-composition strategy
is read only from canonical configuration and is never inferred from either training
objective. Missing or invalid configuration limits body-specific interpretation but
does not suppress other domains. Retired, achieved and unconfigured goal lifecycle
presentation remains as established in Slices 1A–1C.

Coverage is independent of performance: `complete` means all relevant domains have
an existing assessment; `partial` means at least one is assessable and one remains
limited or unresolved; `insufficient` means no relevant domain is meaningfully
assessable. Domains marked not applicable are excluded from coverage. No weights,
new thresholds or scores are used.

Existing confidence values are labeled by scope: body measurement, Lean Preservation,
Phase Quality, and configuration completeness. Configuration completeness is a
categorical state, not confidence. No comparable-strength or recovery confidence is
invented. The old overall status and confidence remain exposed for compatibility but
are labeled as a legacy performance summary and legacy composite confidence, not a
universal athlete assessment.

The generic “Continue current approach…” fallback is removed. Existing specific
recommendations carry their originating domain and supporting evidence. When no
existing evidence-supported recommendation applies, the report states that Mic
interpretation is required. This adds no training or nutritional prescription.

## Consumer inventory

| Consumer | Source and disposition |
| --- | --- |
| Start / Coach Dashboard | `StartPage` builds shared metrics and report; `buildCoachDashboardModel` carries the same projection to `CoachSnapshotCard`, which displays coverage and domain findings. |
| Coach Export | `buildCoachReport` and `formatCoachReportText` render the shared projection and scope-labeled compatibility fields; daily evidence scope is unchanged. |
| Gym Coach Handoff | Uses the same generated Coach report and formatter, so domain findings and recommendation provenance match Coach Export. |
| Coach State / shared report | `CoachReport` carries the projection; no second domain interpretation is created. |
| Progress | Consumes existing metrics and trend/strength presentation. It is not a separate overall Coach assessment and was not changed. |
| Body Composition | Continues to present the existing Phase Quality result directly with its body-measurement scope; calculations are unchanged. |
| Performance Dashboard | Continues to present existing phase/strength evidence; it does not generate the new overall coverage projection. |
| MPS | Retains the Slice 1C canonical preservation presentation; underlying MPS calculations and measurements are unchanged. |
| Profile | Remains the configuration surface for canonical objective and lifecycle; it does not calculate assessment results. |

The latter specialized pages retain their existing evidence-specific views rather
than being forced to display every domain. They do not replace or contradict the
shared Start/Export/Handoff projection with a newly introduced overall status.

## Interpretation matrix

| Domain | Existing evidence reused | Limited or unavailable evidence |
| --- | --- | --- |
| Strength development | Existing comparable-strength classification and Strength Signal | Aggregate-only evidence is partial; it does not establish direct progression or whole-program improvement. |
| Mesocycle execution | Existing linked occurrence comparisons and their comparison basis | No active mesocycle is not applicable; active plan without linked completed comparisons is insufficient. Planned work is not completed work. |
| Muscle development and preservation | Existing Lean Preservation result, evidence, and confidence | Missing/stale lean evidence remains insufficient. Preservation does not prove acquisition. |
| Body composition | Existing canonical strategy, active goals, Phase Quality and fresh measurements | Unconfigured/invalid strategy leaves measurements descriptive and limits strategy-specific interpretation. Historical goals remain inactive. |
| Training execution and recovery | Existing movement notes and fatigue/readiness observations | No documented fatigue/recovery evidence is unknown, not Good. No documented limiter is not a positive recovery finding. |
| Aerobic development | Existing MapMyWalk Zone 3 proxy windows and configured aerobic target | No qualifying activity means no qualifying activity is documented; it does not prove inactivity or adaptation failure. Target completion is exposure, not physiology. |

Conflicting findings remain side by side. For example, comparable-strength decline
and favorable configured body-composition evidence are both exposed. Coverage does
not resolve or average that disagreement.

## Compatibility and limitations

Existing `CoachIntelligence.overallStatus` and `.confidence` remain available for
older callers. Their report labels now explicitly scope them as legacy fields. The
new coverage projection is the shared multi-domain summary. Existing calculations
and daily export evidence scope remain unchanged.

Training-role specificity and strength applicability remain IF-B028/IF-B005 audit
work; explicit optional body-composition guardrails remain a future owner decision;
benchmark identity/comparability remains an IF-B005 limitation; and canonical daily
schedule reconciliation remains IF-B001/IF-B021. This slice does not resolve them.

## Acceptance evidence

- Independent QA ran `tests/objective-aware-analytics.spec.ts` on the final tree:
  12/12 Chromium and 12/12 actual iPhone WebKit cases passed at the time of QA's
  independent run. QA independently
  reviewed the projection path from `buildCoachExportMetrics` through the Start
  model and shared Coach Export/Gym Coach Handoff formatter. QA noted that not every
  requested matrix combination is represented by this bounded test file; the
  unrepresented combinations remain unexecuted acceptance cases.
- The three additional coverage, aggregate-only/recovery, and consumer-parity tests
  passed in Chromium, iPhone emulation, and actual WebKit (9/9). Their initial run
  found an initialization-order defect in projection construction; the context read
  was moved before domain construction and the focused rerun passed.
- Focused Coach Report and export-format checks passed (27 passed). Two iPhone
  formatter variants hit the 30-second timeout under parallel load; the relevant
  actual WebKit body-composition formatter case was rerun alone with a 60-second
  bound and passed (1/1). The phase-quality hydration caveat, report rendering, and
  formatter delegation checks passed.
- `npm run build` passed. The build emitted existing large-chunk and stale
  Browserslist-data warnings; PWA precaching completed with 12 entries (2229.06 KiB).
- `git diff --check` passed after the final documentation updates.

After the independent QA run, two additional cases were added and passed in
Chromium, iPhone emulation, and actual WebKit (6/6): no qualifying aerobic activity
with a configured target, and favorable body-composition evidence alongside
comparable-strength decline through the shared report. The QA agent independently
reviewed both assertions and reran them in actual iPhone WebKit (2/2 passed).

No production data or configuration was used or changed. Cloudflare Preview and
physical iPhone acceptance remain outstanding, as do owner/Mic review and the
unexecuted combinations listed above. This is implementation/test evidence, not
release or production acceptance.

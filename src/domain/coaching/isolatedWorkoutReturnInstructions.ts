import { V2_ISOLATED_IMPORT_ENABLED } from '../import/isolatedStructuredTrainingCapability';
import { IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS } from '../import/ironForgeFormattingHelp';

// Illustrative complete workouts, validated with the actual parser AND explicit
// fixture bindings in both browser engines. They are never user completion data.
export const ISOLATED_V2_RETURN_EXAMPLES = [
`IF Workout
Format Version: 2
Session: Confirmed mixed workout example
Date: 2026-11-27
Start: 08:00
End: 09:00
Bench Press
Objective: Ordinary
Exposure: productive
Execution: unknown
warmup Barx10
work 132.5x8 @2 | Confirmed observation.
Objective: Technique
work 115x8 @3
work 135x8 @2 ; Intent: {"objective":"ordinary"}
practice 95x5
corrective 45x8
Objective: Unspecified
work 100x8
Pull Up
work BWx8
Weighted Pull Up
work BW+25x8/side @2
Assisted Pull Up
work BW-40x8 @3
Plank
work 30s
work duration 01:00
Loaded Hold
work 50x0.5min
Farmer Carry
work 50x20m
Walk
Exposure: conditioning
conditioning 0.25mi
Session Notes:
Illustrative completed measurements only; never copy these as the user's results.`,
`IF Workout
Format Version: 2
Session: Confirmed cohort example
Date: 2026-11-28
Bench Press
Objective: Ordinary
Exposure: productive
Execution: {"kind":"cohort","exerciseId":"example-bench","cohortId":"confirmed-cohort"}
work 135x8 @2
Execution: unknown
drop 115x10
failure 95x12
test 100x3`,
] as const;

const V2_INSTRUCTIONS = `IF WORKOUT VERSION 2 RETURN CONTRACT
Return confirmed completed facts only, never plans, estimates or example results. IronForge determines canonical classification, analytical eligibility and PRs; Gym Coach interprets. Never invent measurements, RIR, identities, objective/exposure, cohorts or historical intent. Ask for missing required facts; omit unknown optional values and unperformed work. Never re-import work already logged in Gym.
When requested, return one completed workout in one plain-text code block. Required exact envelope: IF Workout; exactly one Format Version: 2; Session: nonempty; Date: YYYY-MM-DD. Optional Start:/End: HH:mm local; absent Start=midday, absent End=Start, End>=Start. Session fields precede exercise headings.
Each exercise has a unique bare heading and completed set lines. Import requires separate user-confirmed existing canonical exerciseId and compatible trackId per exerciseIndex. Names are not bindings. Request missing bindings; never invent, rename, merge or create identities, change track modes, or place guessed binding metadata in the workout. Example identities are fixtures, not user IDs.
Prospective, independent directives: Objective: Ordinary / Technique / Unspecified (aliases ordinary / technique_development / unspecified); Exposure: productive / practice / control / conditioning / test; Execution: unknown or {"kind":"cohort","exerciseId":"CONFIRMED-ID","cohortId":"CONFIRMED-COHORT"}. Values are case-sensitive. Directives affect subsequent sets only; frozen completed snapshots and set overrides take precedence over later defaults. Each exercise starts at ordinary/productive/unknown; use these defaults only for confirmed intent, never inferred history. Unspecified explicitly clears objective, not exposure. Non-strength tracks require compatible Exposure before sets. Cohorts require confirmed exercise ownership, never inference from names, measurements or notes.
Set: PREFIX MEASUREMENT [ /side ] [ @RIR ] [ ; Intent: JSON ] [ | RAW NOTES ]. warmup/work/drop/failure retain type; practice/technique=technique_development+practice; corrective/mobility/diagnostic/rehab=control; conditioning/cardio=conditioning; test=test. Productive technique uses Objective: Technique, Exposure: productive, work. Intent JSON permits only objective, exposure, executionStandard; absent properties inherit, explicit unspecified/unknown clears that dimension. Conflicting prefix/override is invalid. Objective never selects measurement mode.
Reps: LOADxREPS or BWxREPS; finite decimal lb, Bar=45, BW=0 external load, BW+N/BW-N signed adjustment. Negative numeric loads require compatible bodyweight/assisted identity. Reps=positive safe integer; RIR=optional finite nonnegative decimal. /side does not double quantities or infer left/right identity. Never substitute bodyweight or reverse assistance. Preserve zero and absent load distinctly.
Time: Ns, LOADxNs, BWxNs, or duration mm:ss / hh:mm:ss. Units s/sec/secs/second/seconds; min/mins/minute/minutes; hr/hrs/hour/hours. Decimal time rounds via Math.round to positive seconds; requires timeSeconds track and compatible time metric. Distance: Nm, LOADxNm, BWxNm; m/meter/meters, km/kilometer/kilometers, mi/mile/miles; positive finite metres (km*1000, mi*1609.344), explicit distance exercise metric and compatible numeric track. Load+time or load+distance supported, simultaneous time+distance unsupported. No kg, yards, steps, loadless xREPS, checkbox/breaths or fabricated reps. Omitted secondary load stays absent.
| preserves verbatim set notes. Session Notes: consumes all following lines literally, even directive-like prose; notes never encode intent. Preview is read-only with explicit binding validation; import atomically commits facts, snapshots, supported PRs and session evidence; duplicates are refused. Ordinary productive unknown-standard reps may support raw-load, single-set-volume and capped-Epley PRs after source checks at commit, not guaranteed awards. Warmup/drop/failure/practice/technique/control/conditioning/test remain excluded. Known-cohort and structured assisted awards remain unsupported; no duration/distance PR categories. Same cohort may compare; different cohorts or known/unknown cannot; unknown/unknown execution equivalence is unverified. No automatic historical awards/repair.
Illustrative complete examples, never completed user results:
${ISOLATED_V2_RETURN_EXAMPLES.map(example => '```text\n'+example+'\n```').join('\n\n')}`;

/** Reuse the existing import capability; no separately activatable export flag. */
export function getGymCoachReturnInstructions(): string {
  return V2_ISOLATED_IMPORT_ENABLED ? V2_INSTRUCTIONS : IRONFORGE_HANDOFF_RETURN_INSTRUCTIONS;
}

/** Standalone formatting assistance: the same contract, without Coach context. */
export function getV2WorkoutFormattingPrompt(): string {
  return `Gym Coach: Use the confirmed completed workout results already established in this conversation. Apply the user's latest explicit corrections. Do not ask again for information already confirmed. Return one completed workout in the required V2 plain-text code block. Never fabricate missing measurements or intent; ask only for missing required facts.\n\n${V2_INSTRUCTIONS}`;
}

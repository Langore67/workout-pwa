// Synthetic completed facts in a disposable fixture, never production workout data.
export const test4Bindings = [
 {exerciseIndex:0,exerciseId:'bench',trackId:'bench'},
 {exerciseIndex:1,exerciseId:'assisted',trackId:'assisted'},
 {exerciseIndex:2,exerciseId:'plank',trackId:'plank'},
 {exerciseIndex:3,exerciseId:'carry',trackId:'carry'},
];
export const test4Prompt = `Actual Gym Coach consumer Test 4: generate the completed-workout V2 return.
This is a SYNTHETIC acceptance workout for an isolated disposable IronForge database, not my real history, a plan, or work already logged in Gym. Use the isolated V2 return contract in the handoff. Return one IF Workout Format Version: 2 code block, with no code fences or binding metadata INSIDE that block. Return only the confirmed facts below. Explain any missing required fact instead of guessing.

Session: E22a consumer Test 4
Date: 2026-11-27
Start: 10:00 local America/New_York
End: 10:45 local America/New_York
Use these exercise headings in precisely this order. I explicitly confirm the following EXISTING fixture identities and compatible tracks (these are synthetic IDs, not my production IDs):
exerciseIndex 0: Bench Press, exerciseId=bench, trackId=bench, weightedReps / reps.
exerciseIndex 1: Assisted Pull Up, exerciseId=assisted, trackId=assisted, weightedReps / reps.
exerciseIndex 2: Plank, exerciseId=plank, trackId=plank, timeSeconds / time.
exerciseIndex 3: Farmer Carry, exerciseId=carry, trackId=carry, weightedReps / distance.
Keep bindings separate from workout syntax; do not infer any other identities.

Bench Press completed sets, in order (lb; no rounding):
1. Warmup: 45 x 10, RIR omitted; ordinary/productive/unknown execution.
2. Working: 145 x 8, RIR 2; ordinary/productive/unknown. Exact set note: Confirmed ordinary é🙂
3. Working: 155 x 8, RIR 3; productive technique development/unknown.
4. Practice: 95 x 5, RIR 4; technique development/practice/unknown.
5. Corrective: 45 x 8, RIR 4; ordinary/control/unknown.
6. Working: 100 x 8, RIR 2; explicitly unspecified objective/productive/unknown.
7. Working: 150 x 8, RIR 2; SAME unspecified occurrence default, but an explicit SET override to ordinary; productive/unknown.
8. Working: 160 x 8, RIR 2; ordinary/productive; explicitly confirmed execution reference {"kind":"cohort","exerciseId":"bench","cohortId":"confirmed"}.
9. Drop: 115 x 10, RIR omitted; ordinary/productive, execution explicitly reset to unknown.

Assisted Pull Up: one ordinary/productive/unknown working set; 40 lb assistance (BW-40), 8 reps, RIR 3. Preserve negative assistance, not positive external resistance.
Plank: one ordinary/productive/unknown working set, 30 seconds; no load, reps or RIR entered.
Farmer Carry: one ordinary/productive/unknown working set, 50 lb external load and 20 metres; no reps or RIR entered.

Exact two-line Session Notes, verbatim:
Synthetic Test 4 — not production history.
Objective: Technique is a human note here.

Do not determine or promise PR awards. IronForge checks source compatibility and canonical eligibility at import. The completed sets above are new fixture work; do not return any historical handoff sets. Preserve the single-set override, prospective defaults, unknown reset, absent values, all measurements and verbatim notes. No invented values, cohort inference, new categories or historical repair. After the workout code block, provide the four explicit bindings separately for my confirmation and state that this workout must not be imported twice.`;

// Engineering calibration ONLY. An actual Gym Coach response must be captured
// separately, untouched, and checked using IRONFORGE_TEST4_RESPONSE.
export const test4Reference = `IF Workout
Format Version: 2
Session: E22a consumer Test 4
Date: 2026-11-27
Start: 10:00
End: 10:45
Bench Press
Objective: Ordinary
Exposure: productive
Execution: unknown
warmup 45x10
work 145x8 @2 | Confirmed ordinary é🙂
Objective: Technique
work 155x8 @3
practice 95x5 @4
Objective: Ordinary
corrective 45x8 @4
Objective: Unspecified
work 100x8 @2
work 150x8 @2 ; Intent: {"objective":"ordinary"}
Objective: Ordinary
Execution: {"kind":"cohort","exerciseId":"bench","cohortId":"confirmed"}
work 160x8 @2
Execution: unknown
drop 115x10
Assisted Pull Up
Objective: Ordinary
Exposure: productive
Execution: unknown
work BW-40x8 @3
Plank
Objective: Ordinary
Exposure: productive
Execution: unknown
work 30s
Farmer Carry
Objective: Ordinary
Exposure: productive
Execution: unknown
work 50x20m
Session Notes:
Synthetic Test 4 — not production history.
Objective: Technique is a human note here.`;

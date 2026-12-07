import type { CardioTextEvidence } from './cardioTextAdapter';

/** Illustrative fixtures, never the user's completed results. The associated
 * evidence is entered through the existing UI, not invented text syntax. */
export const CARDIO_FORMAT_EXAMPLES: readonly { name: string; text: string; evidence?: CardioTextEvidence }[] = [
  { name: 'Metadata-only activity; no measurements or timestamps', text: `IF Workout
Format Version: 1
Session: Illustrative recovery walk
Activity Type: Walk
Intent: Recovery
Date: 2026-12-06` },
  { name: 'Unknown classifications; accurate source instead of guessed intent', text: `IF Workout
Format Version: 1
Session: Illustrative confirmed cardio activity
Source: Confirmed user report
Date: 2026-12-06` },
  { name: 'Expanded activity with explicit source-backed energy estimate', evidence: {
    identityNamespace: 'Illustrative-account',
    estimates: [{ field: 'energyKcal', status: 'estimated', source: 'Illustrative device', calculationBasis: 'Source-reported device energy model; not a measured energy expenditure.' }],
  }, text: `IF Workout
Format Version: 1
Session: Illustrative recorded walk
Activity Type: Walk
Intent: Fitness
Cardio Format: Continuous
Distance: 3.42125 mi
Active Duration: 1:00:00
Elapsed Duration: 1:03:14
Duration: 1:01:00
Average HR: 118 bpm
Maximum HR: 136 bpm
Elevation Gain: 185.125 ft
Route ID: illustrative-route
Route Name: Illustrative loop
Provider: MapMyWalk
Provider Workout ID: Illustrative/AbC:001
Source: Illustrative device display
Steps: 7214
Steps Source: Recorded
Energy: 401.125 kcal
HR Zone 1: 18:00
HR Zone 2: 09:00
HR Zone Source: Illustrative device display
Date: 2026-12-06
Start: 08:00
End: 09:03
Session Notes:
- Confirmed comfortable effort.` },
];

export const CARDIO_FORMATTING_INSTRUCTIONS = `IRONFORGE DEDICATED CARDIO ACTIVITY FORMATTING CONTRACT

Use confirmed completed activity facts already established in the conversation, applying the user's latest corrections. Do not request facts already confirmed. Never invent measurements, timestamps, duration, classifications, provider identity, identifiers or estimate provenance. Ask only for missing required facts; omit unknown optional fields. Never copy illustrative example values as user results.

Return ONE dedicated completed activity in ONE plain-text code block. The user pastes only that code block into Import Activity. Do not create synthetic exercises, exercise headings, conditioning sets, reps, loads, or V2 strength records for dedicated cardio. Do not combine independent activities; each requires its own import. An activity may contain no measurements or exercise sets.

REQUIRED ENVELOPE AND DETECTION
IF Workout
Format Version: 1
Session: <confirmed nonblank activity title>
Date: <confirmed YYYY-MM-DD calendar date>
Include at least one supported cardio metadata field so a dedicated activity can be distinguished from an empty strength workout. If classifications and measurements are unknown, an accurate Source such as Confirmed user report can identify provenance; never guess an activity type. Do not output angle-bracket placeholders. Use one value per field; conflicting repeated metadata blocks import. Unknown fields are not silently ignored.

OPTIONAL CLASSIFICATIONS - INDEPENDENT DIMENSIONS
Activity Type: Walk|Hike|Run|Bike|Row|Other
Intent: Fitness|Recovery|Adventure
Cardio Format: Continuous|Intervals
Activity Type and Cardio Intent are independent. Do not infer intent from activity type, provider, route or ingestion method. Omit any unknown dimension. Activity Type is not a training objective or strength-set exposure.

OPTIONAL MEASUREMENTS - EXACT SUPPORTED LABELS AND UNITS
Distance: <positive decimal> mi|km
Active Duration: MM:SS|HH:MM:SS
Elapsed Duration: MM:SS|HH:MM:SS
Duration: MM:SS|HH:MM:SS
Average HR: <whole number 1-300> bpm
Maximum HR: <whole number 1-300> bpm
Elevation Gain: <non-negative decimal> ft|m
Steps: <positive whole number>
Steps Source: Recorded|Estimated
Energy: <non-negative decimal> kcal
HR Zone <positive whole zone number>: MM:SS|HH:MM:SS
HR Zone Source: <explicit source>
Use explicit units and preserve source precision. Do not substitute yards, metres for Distance, percentages for HR Zone durations, or unsupported measurements such as power or cadence. Supported compatibility aliases are Avg HR, Max HR and Calories; prefer the labels above. Steps Source requires Steps. Maximum HR cannot be below Average HR. Active duration cannot exceed elapsed duration. Durations and zone durations must be positive, with minute/second components from 00 to 59; MM:SS is not unlimited minutes. Energy and elevation may be zero; missing measurements must stay absent, not zero.

TIMESTAMPS AND DURATION SEMANTICS
Start: HH:mm
End: HH:mm
These optional clock times refer to the confirmed activity date. Omit unavailable start/end times; never fabricate them from distance, pace, duration or an assumed one-hour session. Full ISO timestamps, offsets, time-zone labels and different-date endpoints are not supported as V1 fields. Do not misrepresent an overnight endpoint as occurring on the same date. Preserve confirmed additional source context as qualitative notes rather than inventing supported timestamp syntax.
The adapter retains local observed clock evidence without guessing an offset. Missing or unresolved start times use a separately marked local-midday storage anchor. That anchor is NOT an observed start, not a duplicate identity, and not duration evidence. An independently supplied end remains separate evidence.
Active Duration is explicitly reported moving/active time. Elapsed Duration includes stops. Duration is the legacy/general field, not automatically active or elapsed. Keep these fields distinct; do not derive an unavailable measured duration from endpoints or storage anchors. Omit unknown durations.

PROVIDER IDENTITY AND SOURCE PROVENANCE
Source: <accurate human-readable source>
Provider: <confirmed provider identity>
Provider Workout ID: <exact opaque identifier>
Route ID: <confirmed route identifier>
Route Name: <confirmed route name>
Source does not imply Provider. Provider Workout ID requires Provider. Preserve workout IDs exactly, including case, punctuation and meaningful whitespace; never parse them as numbers or invent IDs from titles/dates/routes. One optional space after the label colon is syntax; additional spaces are part of an opaque workout ID. An identity namespace, when actually confirmed, is entered separately under Additional cardio source evidence > Provider identity namespace. Do NOT invent a Namespace text field. Unknown namespace equivalence is reviewed, not assumed. Multiple activities may share a date, route, title, type, distance or storage anchor.

HEART-RATE ZONES AND ESTIMATES
For exact source-reported zone durations, use HR Zone N and an accurate HR Zone Source. Never invent zones or convert percentages without a trustworthy source duration and an explicit calculation basis. If durations are source-backed estimates, clearly state their approximate status in Session Notes and provide the explicit per-zone source and calculation basis for the user to enter under Additional cardio source evidence. Never paste percentages as durations.
Energy is always treated as a device/provider estimate. Energy requires its explicit source and calculation basis in the Energy estimate controls. Steps Source: Estimated similarly requires the Steps estimate source and calculation basis. Recorded steps must not carry an estimated-steps declaration. Do not silently label an estimate as measured.
Namespace and estimate basis are NOT supported IF text labels. If supplemental evidence is needed, explain it separately for manual entry in the existing source-evidence controls; the user must paste ONLY the activity code block. Missing required estimate provenance blocks import; never make it up to bypass validation. This text UI exposes source evidence for energy, estimated steps and estimated HR zones. Other source estimates must not be presented as observed measurements; preserve the limitation in notes rather than fabricating measured evidence or unsupported fields.

QUALITATIVE NOTES AND MISSING VALUES
Put confirmed qualitative observations under Session Notes: after all structured fields. Do not put intended structured measurements inside notes and expect them to be imported as measurements. Omit unknown optional fields entirely, including units without values; never use zero, guessed intent or synthetic sets to fill gaps. Keep the user's latest corrected facts and exclude superseded values, planned or unperformed work. Do not claim persistence or successful import until IronForge confirms it.

COMPLETE ILLUSTRATIVE EXAMPLES - NEVER USER RESULTS
The expanded example requires the following separate source-evidence entries: Provider identity namespace = Illustrative-account; Energy estimate source = Illustrative device; Energy estimate calculation basis = Source-reported device energy model; not a measured energy expenditure. These are fixture examples, not values to reuse or infer for the user.

${CARDIO_FORMAT_EXAMPLES.map(example => `${example.name}:\n\n\u0060\u0060\u0060text\n${example.text}\n\u0060\u0060\u0060`).join('\n\n')}`;

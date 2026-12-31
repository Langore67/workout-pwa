import type { StrengthPattern } from "../../strength/Strength";
import type { PhaseQualityResult } from "../../body/phaseQualityModel";
import type { CurrentPhase } from "../../config/appConfig";
import type { BodyConfidence } from "../../body/bodyConfidenceEngine";
import type { CardioWalkSummary } from "../cardio/cardioTypes";
import type { CoachIntelligence } from "./coachIntelligence";
import type { GoalProgress } from "./goalEngine";
import type { LeanPreservationComposite } from "./leanPreservationComposite";
import type { TrainingRole } from "../../domain/trainingRole";
import type { CardioProgressionContext } from "../cardio/cardioProgressionContext";
import type { AerobicBaseContext } from "../cardio/aerobicBaseContext";
import type { AerobicBaseGoalProgress } from "../cardio/aerobicBaseGoalProgress";
import type { CardioStrengthInterferenceContext } from "./cardioStrengthInterferenceContext";
import type { IntendedWeeklyScheduleContext } from "../../domain/schedule/weeklyTrainingSchedule";
import type { TrainingExposureContext } from "../../domain/training/trainingExposureContext";
import type { RecentSessionNoteEvidence } from "../../domain/coaching/recentSessionNotes";
import type {
  ComparableStrengthAssessment,
  StrengthComparabilityEvidence,
} from "../../strength/strengthComparabilityEvidence";
import type { ResolvedAnalyticalCoachingContext } from "../../profile/coachingContext";
import type { CoachAssessmentProjection } from "./coachAssessment";

export type CoachExportMetric = {
  latest: number | null;
  baseline14d: number | null;
  delta14d: number | null;
};

export type CoachExportBodyTrendMetric = {
  rawLatest: number | null;
  rolling5: number | null;
  baseline14d: number | null;
  delta14d: number | null;
  sampleCount: number;
  latestAt: number | null;
  baselineSampleCount: number;
};

export type CoachExportBodyTrendInputs = {
  method: "rolling_5_data_points_except_waist";
  weight7d: CoachExportBodyTrendMetric;
  weight14d: CoachExportBodyTrendMetric;
  bodyFatPct: CoachExportBodyTrendMetric;
  visceralFat?: CoachExportBodyTrendMetric;
  leanMass: CoachExportBodyTrendMetric;
  fatMass: CoachExportBodyTrendMetric;
  bodyWaterPct?: CoachExportBodyTrendMetric | null;
  waist: {
    rawLatest: number | null;
    baseline14d: number | null;
    delta14d: number | null;
    sampleCount: number;
    latestAt: number | null;
  };
};

export type CoachExportRecency = "recent" | "historical" | "stale";

export type AnchorMovementFamily =
  | "horizontal_push"
  | "vertical_push"
  | "horizontal_pull"
  | "vertical_pull"
  | "hinge"
  | "squat"
  | "single_leg"
  | "glute_extension"
  | "carry"
  | "core"
  | "unknown";

export type CoachExportAnchorStatus =
  | "current_recent"
  | "historical_anchor"
  | "stale_anchor"
  | "missing_date";

export type PerformanceBenchmarkStatus = "recent" | "historical" | "stale" | "missing_date";

export type AnchorMovementStatus = "current" | "recent" | "inactive" | "unknown";

export type CoachExportAnchorRelationship =
  | "same_exercise"
  | "same_family_different_exercise"
  | "different_family"
  | "same_exercise_current"
  | "same_exercise_and_family_current"
  | "benchmark_only"
  | "family_only"
  | "unknown";

export type CoachExportAnchorCurrentMovement = {
  exerciseName: string;
  movementFamily: AnchorMovementFamily;
  performedAt?: number | null;
  ageDays?: number | null;
};

export type CoachExportAssistedBodyweightLoad = {
  bodyweightLb: number;
  assistanceLb: number;
  effectiveResistanceLb: number;
};

export type CoachExportWaistToHeight = CoachExportMetric & {
  status: "Very Lean" | "Healthy" | "Elevated" | "High Risk";
  healthyWaistTargetIn: number;
  distanceToThresholdIn: number | null;
};

export type CoachExportAnchorLift = {
  pattern: StrengthPattern;
  exerciseId?: string | null;
  exerciseName: string | null;
  trackDisplayName: string | null;
  effectiveWeightLb: number | null;
  assistedBodyweight?: CoachExportAssistedBodyweightLoad | null;
  reps: number | null;
  e1rm: number | null;
  performedAt: number | null;
  ageDays?: number | null;
  recency?: CoachExportRecency;
  isStale?: boolean;
  movementFamily?: AnchorMovementFamily;
  status?: CoachExportAnchorStatus;
  benchmarkStatus?: PerformanceBenchmarkStatus;
  movementStatus?: AnchorMovementStatus;
  latestSameExercise?: CoachExportAnchorCurrentMovement | null;
  latestFamilyMovement?: CoachExportAnchorCurrentMovement | null;
  currentMovement?: CoachExportAnchorCurrentMovement | null;
  relationship?: CoachExportAnchorRelationship;
  interpretation?: string | null;
  benchmarkSelectionNote?: string;
};

export type CoachExportHydration = {
  latestWaterPct: number | null;
  confidenceLabel: string;
  confidenceScore: number | null;
  note: string;
  distortionLikely?: boolean;
};

export type CoachExportStrengthSignal = {
  current: number | null;
  delta14d: number | null;
  vs90dBestPct: number | null;
  currentBodyweight: number | null;
  bodyweightDaysUsed: number | null;
};

export type CoachExportConfidence = {
  score: number;
  label: "Low" | "Building" | "Moderate" | "Strong";
  components: {
    waistReadiness: number;
    weightDataReady: number;
    strengthDataReady: number;
    coherenceScore: number;
  };
};

export type CoachExportTrainingSignals = {
  movementQuality: string[];
  stimulusCoverage: string[];
  fatigueReadiness: string[];
  nextWorkoutFocus: string[];
  discussWithGaz: string[];
};

export type PatternSummary = {
  movementQuality: string[];
  stimulus: string[];
  fatigue: string[];
  constraints: string[];
  progression: string[];
};

export type CoachingMemoryItem = {
  id: string;
  kind: "validated_learning" | "active_watch" | "resolved";
  label: string;
  sourceType: "session_signal" | "pattern" | "derived";
  sourceSessionId?: string;
  exerciseName?: string;
  pattern?: string;
  confidence: "low" | "moderate" | "high";
  evidenceCount?: number;
  lastSeenAt?: number;
  severity?: "low" | "moderate" | "high";
  status?: "active" | "stale" | "resolved";
  isStale?: boolean;
  decayReason?: string;
  text: string;
};

export type CoachingMemory = {
  validatedLearnings: CoachingMemoryItem[];
  activeWatchItems: CoachingMemoryItem[];
  resolvedItems: CoachingMemoryItem[];
  sourceWindow: {
    sessionCount: number;
    fromDate?: string;
    toDate?: string;
  };
};

export type CoachExportOverallStatus = "solid" | "watch" | "intervene" | "not_enough_data";

export type CoachExportMovementFocusGroup = {
  label: "Pull" | "Push" | "Hinge" | "Squat / Legs" | "Carry" | "Core";
  exercises: string[];
};

export type CoachExportCurrentMovementFocus = CoachExportMovementFocusGroup[];

export type CoachExportNextWorkoutFocus = {
  progressionGuardrails: string[];
  executionPriorities: string[];
  adjustmentTriggers: string[];
};

export type VolumeCreditKind = "prime" | "support" | "exposure";

export type CoachProgrammingContext = {
  strength: {
    strengthSignal?: number;
    strengthSignalDelta14d?: number;
    performanceTrend?: string;
    anchors: Array<{
      pattern: StrengthPattern;
      exerciseName?: string;
      benchmark?: string;
      ageDays?: number;
      freshness: "fresh" | "aging" | "stale" | "unknown";
    }>;
  };
  trainingRoles: Array<{
    role: TrainingRole;
    exercises: string[];
    totalExercises: number;
  }>;
  strengthConsistency: {
    currentWeekToDateSessions: number;
    previousCompleteWeekSessions: number;
    rolling14DaySessions: number;
    latestCompletedStrengthSessionAt?: number;
    daysSinceLastCompletedStrengthSession?: number;
  };
  goals: {
    trajectory?: string;
    targets: Array<{
      label: string;
      current: number;
      target: number;
      unit: string;
    }>;
  };
  constraints: string[];
  exerciseProgression?: import("../../domain/progression/exerciseProgressionContext").ExerciseProgressionContext[];
  strengthGoalProgress?: import("../../domain/goals/strengthGoalProgress").StrengthGoalProgressContext[];
  intendedWeeklySchedule?: IntendedWeeklyScheduleContext;
  trainingExposure?: TrainingExposureContext;
  aerobicBase?: AerobicBaseContext;
  aerobicBaseGoalProgress?: AerobicBaseGoalProgress;
  cardio?: {
    activities7d: number;
    duration7dSeconds: number;
    distance7dMeters: number;
    activities28d: number;
    activityTypes: string[];
    intents: string[];
    formats: string[];
    progression: CardioProgressionContext;
    strengthProximity: CardioStrengthInterferenceContext;
  };
};

export type CoachExportMetrics = {
  plannedWorkoutTemplates?: import('./plannedWorkoutTemplates').PlannedWorkoutTemplates;
  mesocyclePlanning?: import('./mesocyclePlanning').MesocycleCoachEvidence;
  structuredTrainingEvidence?: import('./structuredTrainingEvidence').StructuredTrainingEvidence;
  trainingExposureEvidence?: import('../../domain/training/trainingExposureEvidence').TrainingExposureEvidence;
  generatedAt: number;
  coachingContext?: ResolvedAnalyticalCoachingContext;
  bodyEvidenceFreshness?: { weight: boolean; waist: boolean; bodyFatPct: boolean; visceralFat?: boolean; leanMass: boolean };
  currentPhase: CurrentPhase;
  bodyComp: {
    weight: CoachExportMetric;
    waist: CoachExportMetric;
    bodyFatPct: CoachExportMetric;
    leanMass: CoachExportMetric;
    visceralFat?: CoachExportMetric;
    waistToHeight?: CoachExportWaistToHeight;
    bodyweightDelta7d: number | null;
    bodyweightDelta14d: number | null;
  };
  bodyTrendInputs?: CoachExportBodyTrendInputs;
  hydration: CoachExportHydration;
  cardioSummary?: CardioWalkSummary;
  cardioProgression?: CardioProgressionContext;
  aerobicBase?: AerobicBaseContext;
  aerobicBaseGoalProgress?: AerobicBaseGoalProgress;
  bodyConfidence?: BodyConfidence;
  coachIntelligence?: CoachIntelligence | null;
  /** Shared read-only projection of existing analytical results; contains no new score. */
  assessment?: CoachAssessmentProjection;
  goalProgress?: GoalProgress | null;
  leanPreservation?: LeanPreservationComposite | null;
  strengthSignal: CoachExportStrengthSignal;
  /** Read-only provenance backing aggregate/exercise comparability; not rendered verbatim. */
  strengthComparabilityEvidence?: StrengthComparabilityEvidence;
  /** Canonical direct-comparison assessment consumed by downstream strength-preservation decisions. */
  comparableStrengthAssessment?: ComparableStrengthAssessment;
  phaseQuality: PhaseQualityResult | null;
  anchorLifts: CoachExportAnchorLift[];
  recentExerciseProgression?: import("../../domain/progression/exerciseProgressionContext").ExerciseProgressionContext[];
  recentSessionNoteEvidence?: RecentSessionNoteEvidence[];
  strengthGoalProgress?: import("../../domain/goals/strengthGoalProgress").StrengthGoalProgressContext[];
  intendedWeeklySchedule?: IntendedWeeklyScheduleContext;
  trainingExposure?: TrainingExposureContext;
  currentMovementFocus?: CoachExportCurrentMovementFocus;
  programmingContext?: CoachProgrammingContext;
  exerciseVocabulary: string[];
  trainingSignals: CoachExportTrainingSignals;
  coachingMemory?: CoachingMemory;
  patternSummary: PatternSummary;
  nextWorkoutFocus: CoachExportNextWorkoutFocus;
  exportConfidence: CoachExportConfidence;
  readinessNotes: string[];
  dataNotes: string[];
};

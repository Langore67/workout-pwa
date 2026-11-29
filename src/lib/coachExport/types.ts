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

export type VolumeBucket =
  | "chest_pressing"
  | "upper_chest"
  | "chest_isolation"
  | "lats"
  | "mid_back_rows"
  | "rear_delts"
  | "upper_traps"
  | "lower_traps_scapular_control"
  | "spinal_erectors"
  | "serratus_scapular_control"
  | "anterior_delts"
  | "lateral_delts"
  | "rotator_cuff_external_rotation"
  | "biceps_pull_support"
  | "biceps_curl_supinated"
  | "biceps_hammer_brachialis"
  | "triceps_press_support"
  | "triceps_isolation"
  | "triceps_overhead_long_head"
  | "quads"
  | "hamstrings"
  | "glute_max"
  | "glute_med_min"
  | "adductors"
  | "hip_flexors"
  | "calves"
  | "tibialis_anterior"
  | "anterior_core"
  | "lateral_core"
  | "anti_rotation_core"
  | "carry_grip";

export type ExerciseVolumeContribution = {
  prime?: VolumeBucket[];
  support?: VolumeBucket[];
  exposure?: VolumeBucket[];
};

export type CoachExportWeeklyVolumeGroup = {
  bucket: VolumeBucket;
  label: string;
  primeCredit: number;
  supportCredit: number;
  exposureCount: number;
  totalCredit: number;
  status: CoachExportOverallStatus;
  examples: string[];
};

export type CoachExportWeeklyVolumeRollupPart = {
  bucket: VolumeBucket;
  label: string;
  credit: number;
  exposureCount?: number;
};

export type CoachExportWeeklyVolumeRollup = {
  id: string;
  label: string;
  totalCredit: number;
  exposureCount?: number;
  status: CoachExportOverallStatus;
  parts: CoachExportWeeklyVolumeRollupPart[];
  note?: string;
};

export type CoachExportWeeklyVolumeBalance = {
  id: "push_pull" | "pressing_scapular" | "quad_posterior_chain" | "glute_max_med_min" | "arms" | "core_carry";
  label: string;
  leftLabel: string;
  rightLabel: string;
  leftValue: number;
  rightValue: number;
  ratio: number | null;
  status: CoachExportOverallStatus;
  statusLabel: string;
  direction: "balanced" | "left_ahead" | "right_ahead" | "not_enough_data";
  summary: string;
  currentText: string;
  explanation: string;
  action: string;
  ratioText?: string;
  isContextuallyAcceptable?: boolean;
  note: string;
};

export type CoachExportWeeklyVolumeLatestContribution = {
  exerciseName: string;
  bucket: VolumeBucket;
  kind: "prime" | "support" | "exposure";
  count: number;
};

export type CoachExportWeeklyVolume = {
  windowDays: number;
  asOf?: string;
  groups: CoachExportWeeklyVolumeGroup[];
  rollups: CoachExportWeeklyVolumeRollup[];
  balances: CoachExportWeeklyVolumeBalance[];
  unclassified?: Array<{
    exerciseName: string;
    setCount: number;
  }>;
  latestSession?: {
    sessionId: string;
    completedAt?: string;
    contributions: CoachExportWeeklyVolumeLatestContribution[];
  };
  status: CoachExportOverallStatus;
  summary: string;
};

export type MovementCoverageFamily = Exclude<AnchorMovementFamily, "unknown"> | "hip_stability";

export type MovementCoverageStatus =
  | "missing"
  | "developing"
  | "covered"
  | "strong"
  | "not_enough_data";

export type MovementCoverageRelationship =
  | "same_exercise"
  | "same_family_different_exercise"
  | "anchor_only"
  | "current_only"
  | "none"
  | "unknown";

export type MovementCoverageEntry = {
  family: MovementCoverageFamily;
  label: string;
  status: MovementCoverageStatus;
  lastPerformedDate?: string;
  ageDays?: number;
  currentMovement?: {
    exerciseName: string;
    performedAt?: string;
    ageDays?: number;
  };
  performanceAnchor?: {
    legacyCategory?: StrengthPattern;
    exerciseName: string;
    date?: string;
    ageDays?: number;
    status?: string;
    e1rm?: number;
  };
  relationship: MovementCoverageRelationship;
  effectiveSets7d: number;
  directEffectiveSets7d?: number;
  supportEffectiveSets7d?: number;
  controlExposures7d: number;
  sessionCount7d: number;
  contributingExercises: Array<{
    exerciseName: string;
    effectiveSets: number;
    controlExposures: number;
    lastPerformedDate?: string;
  }>;
  summary: string;
  interpretation: string;
  context?: string;
  isContextuallyAcceptable?: boolean;
};

export type MovementCoverageSummary = {
  asOf?: string;
  volumeWindowDays: number;
  recencyWindowDays: number;
  status: "solid" | "watch" | "intervene" | "not_enough_data";
  entries: MovementCoverageEntry[];
  missingFamilies: string[];
  developingFamilies: string[];
  coveredFamilies: string[];
  summary: string;
  source?: "training_exposure_rolling_14_days" | "legacy_raw";
  compatibilityOnly?: boolean;
  periodKind?: "rolling_14_days";
  isCompleteCalendarPeriod?: boolean;
};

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
  coverage: {
    windowDays: number;
    movementPatterns: Array<{
      family: MovementCoverageFamily;
      label: string;
      status: MovementCoverageStatus;
      effectiveSets: number;
      controlExposures: number;
      sessions: number;
      roleBreakdown: Partial<Record<TrainingRole | "untagged", number>>;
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
  trainingExposureEvidence?: import('../../domain/training/trainingExposureEvidence').TrainingExposureEvidence;
  generatedAt: number;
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
  movementCoverage?: MovementCoverageSummary;
  programmingContext?: CoachProgrammingContext;
  exerciseVocabulary: string[];
  trainingSignals: CoachExportTrainingSignals;
  coachingMemory?: CoachingMemory;
  patternSummary: PatternSummary;
  nextWorkoutFocus: CoachExportNextWorkoutFocus;
  exportConfidence: CoachExportConfidence;
  weeklyVolume?: CoachExportWeeklyVolume;
  readinessNotes: string[];
  dataNotes: string[];
};

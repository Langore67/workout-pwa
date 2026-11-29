import type { BodyConfidence } from "../../body/bodyConfidenceEngine";
import type { CardioWalkSummary } from "../cardio/cardioTypes";
import type { CoachIntelligence } from "../coachExport/coachIntelligence";
import type {
  CoachExportAnchorLift,
  CoachExportOverallStatus,
  CoachExportMetrics,
  CoachProgrammingContext,
  CoachExportWaistToHeight,
  CoachExportWeeklyVolume,
  MovementCoverageSummary,
} from "../coachExport/types";
import type { GoalProgressRow } from "../coachExport/goalEngine";

export type CoachStateOverallStatus = CoachExportOverallStatus;
export type CoachStateConfidence = "low" | "moderate" | "high";
export type CoachEvidenceFreshness = "fresh" | "aging" | "stale" | "unknown";

export type CoachEvidenceItem = {
  id: string;
  label: string;
  value?: string;
  direction?: "up" | "down" | "flat" | "mixed";
  freshness?: CoachEvidenceFreshness;
  confidence?: "high" | "medium" | "low";
  note?: string;
};

export type CoachExplanation = {
  why: string[];
  whatChanged: string[];
  evidence: CoachEvidenceItem[];
  comparisonAvailable?: boolean;
};

export type CoachStateSnapshot = {
  overallStatus: CoachStateOverallStatus;
  confidence: CoachStateConfidence;
  narrative?: string;
  biggestWin?: string;
  biggestRisk?: string;
  todayFocus?: string;
};

export type CoachStateBody = {
  confidence?: BodyConfidence;
  latestWeightLb?: number;
  weightDelta14dLb?: number;
  latestWaistIn?: number;
  waistDelta14dIn?: number;
  latestBodyFatPct?: number;
  latestLeanMassLb?: number;
  whtr?: {
    current?: number;
    status?: CoachExportWaistToHeight["status"] | string;
    distanceToThresholdIn?: number;
  };
};

export type CoachStateStrengthAnchor = Pick<
  CoachExportAnchorLift,
  | "pattern"
  | "exerciseName"
  | "trackDisplayName"
  | "effectiveWeightLb"
  | "assistedBodyweight"
  | "reps"
  | "e1rm"
  | "performedAt"
  | "ageDays"
  | "recency"
  | "isStale"
  | "movementFamily"
  | "status"
  | "benchmarkStatus"
  | "movementStatus"
  | "latestSameExercise"
  | "latestFamilyMovement"
  | "currentMovement"
  | "relationship"
  | "interpretation"
  | "benchmarkSelectionNote"
>;

export type CoachStateStrength = {
  performanceTrend?: CoachIntelligence["performanceTrendStatus"];
  movementQuality?: CoachIntelligence["movementQualityStatus"];
  strengthSignalCurrent?: number;
  strengthSignalDelta14d?: number;
  strengthSignalVsBestPct?: number;
  comparableStrengthState?: import("../../strength/strengthComparabilityEvidence").ComparableStrengthState;
  anchors?: CoachStateStrengthAnchor[];
};

export type CoachStateCardio = {
  available: boolean;
  /** @deprecated Count-based compatibility status used by older dashboard consumers; suppressed from Coach Export text. */
  status: CoachStateOverallStatus;
  note?: string;
  recent?: {
    sessionId: string;
    name: string;
    startedAt: number;
    durationSeconds?: number;
    distanceMeters?: number;
    paceSecondsPerMile?: number;
  };
  walkCount7d?: number;
  totalDuration7dSeconds?: number;
  totalDistance7dMeters?: number;
  walkCount28d?: number;
  totalDuration28dSeconds?: number;
  totalDistance28dMeters?: number;
  averagePace7dSecondsPerMile?: number;
};

export type CoachStateGoalTarget = GoalProgressRow;

export type CoachStateGoals = {
  trajectoryStatus?: string;
  targets?: CoachStateGoalTarget[];
};

export type CoachStateLearnings = {
  validated: string[];
  watchItems: string[];
  resolved: string[];
};

export type CoachStateTrainingVolume = CoachExportWeeklyVolume;

export type CoachStateMovementCoverage = Pick<
  MovementCoverageSummary,
  "status" | "summary" | "entries" | "missingFamilies" | "developingFamilies" | "coveredFamilies"
>;

export type CoachStateExport = {
  available: boolean;
  sourceMetrics?: CoachExportMetrics;
};

export type CoachState = {
  generatedAt: number | string;
  snapshot: CoachStateSnapshot;
  body: CoachStateBody;
  strength: CoachStateStrength;
  cardio: CoachStateCardio;
  goals: CoachStateGoals;
  learnings: CoachStateLearnings;
  trainingVolume?: CoachStateTrainingVolume;
  movementCoverage?: CoachStateMovementCoverage;
  programmingContext?: CoachProgrammingContext;
  recentExerciseProgression?: CoachExportMetrics["recentExerciseProgression"];
  strengthGoalProgress?: CoachExportMetrics["strengthGoalProgress"];
  cardioProgression?: CoachExportMetrics["cardioProgression"];
  trainingExposure?: CoachExportMetrics["trainingExposure"];
  trainingExposureEvidence?: CoachExportMetrics['trainingExposureEvidence'];
  aerobicBase?: CoachExportMetrics["aerobicBase"];
  aerobicBaseGoalProgress?: CoachExportMetrics["aerobicBaseGoalProgress"];
  explanation: CoachExplanation;
  export: CoachStateExport;
};

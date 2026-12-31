import type { CoachExplanation } from "../coachState/coachStateTypes";
import type { TrainingExposureContext } from "../../domain/training/trainingExposureContext";
import type { AerobicBaseContext } from "../cardio/aerobicBaseContext";
import type { AerobicBaseGoalProgress } from "../cardio/aerobicBaseGoalProgress";
import type {
  AnchorMovementFamily,
  CoachExportAnchorCurrentMovement,
  CoachExportAnchorRelationship,
  CoachExportAnchorStatus,
  CoachExportOverallStatus,
  CoachProgrammingContext,
} from "../coachExport/types";
import type { ResolvedAnalyticalCoachingContext } from "../../profile/coachingContext";
import type { CoachAssessmentProjection } from "../coachExport/coachAssessment";

export type CoachReportLine = {
  label: string;
  value: string;
  text: string;
  latest?: string;
  coachAverage?: string;
  method?: "rolling_5" | "latest_manual" | "raw" | string;
  delta?: string;
};

export type CoachReportSectionBlock = {
  heading: string;
  items: string[];
};

export type CoachReportSection = {
  title: string;
  status?: string;
  confidence?: string;
  rows?: CoachReportLine[];
  bullets?: string[];
  positive?: string[];
  negative?: string[];
  note?: string;
  blocks?: CoachReportSectionBlock[];
};

export type CoachRecentObservation = {
  evidenceId: string;
  occurredAt: number;
  sessionId: string;
  sessionName: string;
  sourceKind: "session_note" | "set_note";
  rawText: string;
  exerciseName?: string;
  setId?: string;
  setContext?: string;
};

export type CoachReportAnchor = {
  label: string;
  text: string;
  recency?: string;
  ageText?: string;
  isStale?: boolean;
  movementFamily?: AnchorMovementFamily;
  status?: CoachExportAnchorStatus;
  statusLabel?: string;
  benchmarkStatusLabel?: string;
  movementStatusLabel?: string;
  latestSameExerciseText?: string;
  latestFamilyMovementText?: string;
  performanceBenchmarkText?: string;
  currentMovement?: CoachExportAnchorCurrentMovement | null;
  relationship?: CoachExportAnchorRelationship;
  interpretation?: string | null;
  familyLabel?: string;
  currentMovementText?: string;
  relationshipText?: string;
  read?: string;
};

export type CoachReportSnapshot = {
  status: string;
  confidence: string;
  why: string;
  today: string;
  biggestWin?: string;
  biggestRisk?: string;
  explanation?: CoachExplanation;
};

export type CoachReportBody = {
  heading: string;
  note?: string;
  values: CoachReportLine[];
  confidenceRows: CoachReportLine[];
};

export type CoachReportPerformance = {
  trend?: string;
  strengthSignal?: string;
  movementQuality?: string;
  anchor?: CoachReportAnchor;
  read?: string;
};

export type CoachReportGoals = {
  trajectory?: string;
  read?: string;
  targets: CoachReportLine[];
  lifecycleStates?: NonNullable<import("../coachExport/goalEngine").GoalProgress["goalStates"]>;
};

export type CoachReportLearnings = {
  whatsWorking: string[];
  watchNow: string[];
};

export type CoachReportCardio = {
  /** @deprecated Compatibility status retained for internal/dashboard consumers; omitted from Coach export text. */
  status?: string;
  rows: CoachReportLine[];
  note?: string;
  isEmpty?: boolean;
};

export type CoachProgrammingPriority = {
  title: string;
  priority: "critical" | "high" | "medium" | "low";
  category: "performance" | "recovery" | "goals";
  reason: string;
  evidence: string[];
  coachAction: string;
};

export type CoachProgrammingSummary = {
  overallStatus: string;
  summary: string;
  priorities: CoachProgrammingPriority[];
};

export type CoachAction = {
  title: string;
  category: CoachProgrammingPriority["category"];
  priority: CoachProgrammingPriority["priority"];
  objective: string;
  reason: string;
  expectedBenefit: string;
  constraints: string[];
  confidence: "High" | "Medium" | "Low";
};

export type CoachActionSummary = {
  status: string;
  summary: string;
  actions: CoachAction[];
};

export type CoachReport = {
  generatedAt?: string;
  coachingContext?: ResolvedAnalyticalCoachingContext;
  assessment?: CoachAssessmentProjection;
  snapshot: CoachReportSnapshot;
  body?: CoachReportBody;
  waistToHeight?: CoachReportSection;
  summary?: CoachReportSection;
  hydration?: CoachReportSection;
  trainingSignals?: CoachReportSection;
  recentSessionObservations?: CoachRecentObservation[];
  readinessNotes?: CoachReportSection;
  dataGaps?: CoachReportSection;
  performance?: CoachReportPerformance;
  goals?: CoachReportGoals;
  learnings?: CoachReportLearnings;
  cardio?: CoachReportCardio;
  programmingContext?: CoachProgrammingContext;
  plannedWorkoutTemplates?: import('../coachExport/plannedWorkoutTemplates').PlannedWorkoutTemplates;
  mesocyclePlanning?: import('../coachExport/mesocyclePlanning').MesocycleCoachEvidence;
  trainingExposure?: TrainingExposureContext;
  trainingExposureEvidence?: import('../../domain/training/trainingExposureEvidence').TrainingExposureEvidence;
  structuredTrainingEvidence?: import('../coachExport/structuredTrainingEvidence').StructuredTrainingEvidence;
  aerobicBase?: AerobicBaseContext;
  aerobicBaseGoalProgress?: AerobicBaseGoalProgress;
  programming?: CoachProgrammingSummary;
  coachingActions?: CoachActionSummary;
  exportOnly?: {
    leanPreservation?: CoachReportSection;
    visceralFat?: CoachReportSection;
    phaseQuality?: CoachReportSection;
    comparableStrength?: CoachReportSection;
    strengthSignalDetails?: CoachReportSection;
    currentMovementFocus?: CoachReportSection;
    nextWorkoutFocus?: CoachReportSection;
    recentPatterns?: CoachReportSection;
  };
};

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
  MovementCoverageRelationship,
  MovementCoverageStatus,
  CoachProgrammingContext,
} from "../coachExport/types";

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

export type CoachReportWeeklyVolume = {
  title: "Rolling 7-Day Volume";
  status?: string;
  note?: string;
  rows: CoachReportLine[];
  balanceRows: CoachReportWeeklyVolumeBalance[];
  detailRows?: CoachReportLine[];
  unclassified?: string[];
};

export type CoachReportWeeklyVolumeBalance = {
  id: "push_pull" | "pressing_scapular" | "quad_posterior_chain" | "glute_max_med_min" | "arms" | "core_carry";
  label: string;
  leftLabel: string;
  rightLabel: string;
  leftValue: number;
  rightValue: number;
  ratio: number | null;
  status: string;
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

export type CoachReportMovementCoverageRow = {
  label: string;
  status: MovementCoverageStatus;
  statusLabel: string;
  current?: string;
  anchor?: string;
  volume?: string;
  read: string;
  relationship?: MovementCoverageRelationship;
};

export type CoachReportMovementCoverage = {
  title: "Movement Coverage";
  status?: string;
  summary?: string;
  rows: CoachReportMovementCoverageRow[];
};

export type CoachReportMovementIntelligenceEntry = {
  family: string;
  label: string;
  benchmark?: {
    exerciseName: string;
    performanceText: string;
    ageText?: string;
    status: string;
  };
  anchorExerciseStatus?: string;
  latestSameExercise?: string;
  movementFamilyStatus: string;
  latestFamilyMovement?: string;
  coverageStatus: string;
  recentWork?: string;
  context?: string;
  read: string;
};

export type CoachReportMovementIntelligence = {
  title: "Movement Intelligence";
  status?: string;
  summary?: string;
  entries: CoachReportMovementIntelligenceEntry[];
};

export type CoachProgrammingPriority = {
  title: string;
  priority: "critical" | "high" | "medium" | "low";
  category: "movement" | "volume" | "performance" | "recovery" | "goals";
  reason: string;
  evidence: string[];
  coachAction: string;
  recentAction?: Readonly<{
    status: "not_completed" | "completed_latest_session";
    completedAt?: string;
    evidence: readonly string[];
  }>;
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
  weeklyVolume?: CoachReportWeeklyVolume;
  goals?: CoachReportGoals;
  learnings?: CoachReportLearnings;
  cardio?: CoachReportCardio;
  programmingContext?: CoachProgrammingContext;
  trainingExposure?: TrainingExposureContext;
  trainingExposureEvidence?: import('../../domain/training/trainingExposureEvidence').TrainingExposureEvidence;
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
    movementIntelligence?: CoachReportMovementIntelligence;
    movementCoverage?: CoachReportMovementCoverage;
    currentMovementFocus?: CoachReportSection;
    nextWorkoutFocus?: CoachReportSection;
    recentPatterns?: CoachReportSection;
  };
};

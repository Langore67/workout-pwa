// src/pages/BodyCompositionPage.tsx
/* ============================================================================
   BodyCompositionPage.tsx
   ----------------------------------------------------------------------------
   BUILD_ID: 2026-03-22-BODYCOMP-11
   FILE: src/pages/BodyCompositionPage.tsx

   Purpose
   - Provide a dedicated analytics page for body-composition trends
   - Separate body entry/logging from body-composition interpretation
   - Establish the phase-aware framework for Cut / Maintain / Bulk
   - Serve as the gold-standard reference layout for other Progress pages

   Current page structure
   - Lightweight inline progress header:
     * ← Progress / Body Composition
     * short descriptive context
     * quick link to Open Body Metrics
   - Phase selector
   - Goal Targets comparison block:
     * Metric / Target / To Goal
   - Current Status comparison block:
     * Metric / Value / Change
   - Coaching Signals
   - Phase Quality
   - Trends / charts

   Final v1 scope
   - Clean non-redundant progress header
   - Phase-first layout
   - Goal-aware targets section
   - Current status section with change signals
   - Coaching signals and phase-quality interpretation
   - Weight / Waist / Body Fat % / Fat Mass / Lean Mass trend charts
   - Refactored chart config map to reduce repeated chart boilerplate

   Notes
   - Weight and waist remain separate charts because they use different units
     and scales
   - Fat mass and lean mass are derived from weight and body-fat %
   - Corrected body fat and corrected lean mass are fluid-aware interpretations
   - This page is intended to act as the visual and structural reference for
     future Progress pages unless explicitly revised

   Layout guardrail
   - Keep the top as a lightweight page header, not a stack of title cards
   - Do not reintroduce:
     * big standalone page title
     * compact nav card
     * duplicate breadcrumb/header cards
   - Navigation belongs in the inline header, not inside cards
   - Goal Targets and Current Status should remain compact comparison layouts
   - Trends should remain full-width chart cards beneath the interpretation
     sections
   ============================================================================ */
  /* --------------------------------------------------------------------------
     Layout guardrail
     - Keep the current lightweight inline progress header
     - Do not reintroduce the old stacked header pattern
     - Keep Goal Targets as a compact comparison card:
       Metric / Target / To Goal
     - Keep Current Status as a compact comparison card:
       Metric / Value / Change
     - Keep Coaching Signals and Phase Quality above Trends unless reviewed
     - Keep Trends as full-width chart cards
     - Do not replace these sections with unrelated shared header components
       unless the shared component matches this layout contract
     - Do not revert Goal Targets or Current Status to stacked metric tiles
       without review
   -------------------------------------------------------------------------- */

import React, { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useNavigate } from "react-router-dom";
import { db } from "../db";
import { Page, Section } from "../components/Page.tsx";
import VisxTrendChartCard from "../components/charts/VisxTrendChartCard";
import ChartRangeSelector from "../components/charts/ChartRangeSelector";
import PeerReferenceStrip from "../components/charts/PeerReferenceStrip";
import {
  buildAverageChartRangeSeries,
  CHART_TIME_RANGES,
  DEFAULT_CHART_TIME_RANGE,
  WEEK_MONTH_CHART_TIME_RANGES,
  type ChartTimeRange,
} from "../components/charts/chartRange";
import PhaseQualityCard from "../components/phase/PhaseQualityCard";
import type { ChartDatum, ChartSeriesConfig } from "../components/charts/chartTypes";
import { formatInches, formatLbs } from "../components/charts/chartFormatters";
import SectionHeaderRow from "../components/layout/SectionHeaderRow";
import ProgressPageHeader from "../components/layout/ProgressPageHeader";
import {
  averagePreviousValues as sharedAveragePreviousValues,
  computePhaseSignal as sharedComputePhaseSignal,
  pickTime as sharedPickTime,
  pickWeightLb as sharedPickWeightLb,
  pickWaistIn as sharedPickWaistIn,
  pickBodyFatPct as sharedPickBodyFatPct,
} from "../body/bodySignalModel";
import {
  getFatMassLb,
  getLeanMassLb,
  getTBW,
  getFluidRatio,
  getCorrectedBodyFatPct,
  getCorrectedLeanMassLb,
  getBodyCompConfidence,
  getBodyCompConfidenceLabel,
  getFluidBalanceNote,
  getLatestAvailableWaistIn,
  waistToHeightRatio,
  waistToHeightStatus,
} from "../body/bodyCalculations";
import { computeHydrationConfidenceFromBodyRows } from "../body/hydrationConfidence";
import { buildBodyFatPeerReference } from "../body/bodyFatPeerReference";
import {
  buildFatMassIndexPeerReference,
  buildLeanMassIndexPeerReference,
  buildWaistPeerReference,
} from "../body/bodyCompositionPeerReferences";
import {
  buildPhaseQualityInputsFromBodyRows,
  computeStrengthDeltaFromStrengthTrend,
} from "../body/phaseQualityModel";
import {
  computeStrengthTrend,
  type StrengthTrendRow,
} from "../strength/Strength";
import {
  getCurrentPhase,
  setCurrentPhase,
  type CurrentPhase,
} from "../config/appConfig";
import { getProfileGoals } from "../profile/profileGoals";
import { resolveAnalyticalCoachingContext } from "../profile/coachingContext";

const MODERN_BODY_COMPOSITION_SERIES_STROKE = "var(--accent)";

type Mode = CurrentPhase;
type WeekMonthChartTimeRange = Extract<ChartTimeRange, "W" | "M">;

type BodyMetricRow = {
  id: string;
  takenAt?: number;
  measuredAt?: number;
  date?: number;
  createdAt?: number;

  weightLb?: number;
  weight?: number;

  waistIn?: number;
  waist?: number;

  bodyFatPct?: number;
  bodyFatMassLb?: number;
  leanMassLb?: number;
  skeletalMuscleMassLb?: number;
  visceralFatEstimate?: number;
  visceralFatIndex?: number;
  bodyWaterPct?: number;

  icwLb?: number;
  ecwLb?: number;
  mineralMassLb?: number;
};

const MODE_KEY = "workout_pwa_bodycomp_mode_v1";
const HEIGHT_META_KEY = "profile.heightIn";
const BODY_COMP_INFO_KEYS = {
  goalTargets: "goal_targets",
  currentStatus: "current_status",
} as const;


const BODY_COMP_INFO_CONTENT = {
  [BODY_COMP_INFO_KEYS.goalTargets]: {
    title: "Goal Targets",
    body: "Explains target values and how far the current metrics are from goal.",
  },
  [BODY_COMP_INFO_KEYS.currentStatus]: {
    title: "Current Status",
    body: "Explains current body-composition values and recent change signals.",
  },
} as const;



/* ============================================================================
   Breadcrumb 1 — Helpers
   ============================================================================ */

function fmtSnapshotDate(ms?: number) {
  if (!ms || !Number.isFinite(ms)) return "—";
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatBodyFatPct(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}%`;
}

function formatCompactMetric(value: number, unit: "lb" | "in" | "%"): string {
  const rounded = Number(value.toFixed(1));
  return `${rounded}${unit === "%" ? "" : " "}${unit}`;
}

function rangeName(range: ChartTimeRange): string {
  return range === "D" ? "Daily" : range === "W" ? "Weekly" : "Monthly";
}

function formatRatioValue(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "-";
  return value.toFixed(3);
}

function computePercentChange(current?: number, baseline?: number) {
  if (
    current == null ||
    baseline == null ||
    !Number.isFinite(current) ||
    !Number.isFinite(baseline) ||
    baseline === 0
  ) {
    return undefined;
  }

  return ((current - baseline) / baseline) * 100;
}

function formatChange(pct?: number) {
  if (pct == null || !Number.isFinite(pct)) return "—";
  const arrow = pct > 0 ? "↑" : pct < 0 ? "↓" : "→";
  const signed = pct > 0 ? `+${pct.toFixed(1)}%` : `${pct.toFixed(1)}%`;
  return `${arrow} ${signed}`;
}

function formatRemaining(value?: number, unit = "") {
  if (value == null || !Number.isFinite(value)) return "—";
  if (Math.abs(value) < 0.05) return `At goal${unit ? ` ${unit}` : ""}`;
  const sign = value > 0 ? "" : "+";
  return `${sign}${value.toFixed(1)}${unit ? ` ${unit}` : ""}`;
}

function formatDeltaText(text: string) {
  if (!text || text === "—") return "—";

  const num = parseFloat(text);
  if (!Number.isFinite(num)) return text;

  const arrow = num > 0 ? "↑" : num < 0 ? "↓" : "→";
  const signed = num > 0 ? `+${text}` : text;

  return `${arrow} ${signed}`;
}



function getChangeColor(
  pct: number | undefined,
  direction: "lower-is-better" | "higher-is-better"
) {
  if (pct == null || !Number.isFinite(pct) || pct === 0) {
    return "var(--muted)";
  }

  const isGood = direction === "lower-is-better" ? pct < 0 : pct > 0;
  return isGood ? "var(--accent)" : "var(--danger)";
}





function loadLegacyMode(): Mode {
  try {
    const raw = String(localStorage.getItem(MODE_KEY) ?? "");
    if (raw === "cut" || raw === "maintain" || raw === "bulk") return raw;
  } catch {}
  return "cut";
}

function buildBodyCompositionRangeChartData(
  rows: readonly BodyMetricRow[],
  range: ChartTimeRange,
  pickValue: (row: BodyMetricRow) => number | null | undefined
): ChartDatum[] {
  return buildAverageChartRangeSeries(
    rows
      .map((row) => ({
        at: sharedPickTime(row),
        value: Number(pickValue(row)),
      }))
      .filter((row) => row.at > 0 && Number.isFinite(row.value)),
    range
  );
}

export function buildBodyCompositionWeightRangeChartData(rows: readonly BodyMetricRow[], range: ChartTimeRange): ChartDatum[] {
  return buildBodyCompositionRangeChartData(rows, range, (row) => sharedPickWeightLb(row));
}

export function buildBodyCompositionWaistRangeChartData(rows: readonly BodyMetricRow[], range: ChartTimeRange): ChartDatum[] {
  return buildBodyCompositionRangeChartData(rows, range, (row) => sharedPickWaistIn(row));
}

export function buildBodyCompositionBodyFatRangeChartData(rows: readonly BodyMetricRow[], range: ChartTimeRange): ChartDatum[] {
  return buildBodyCompositionRangeChartData(rows, range, (row) => sharedPickBodyFatPct(row));
}

export function buildBodyCompositionCorrectedBodyFatRangeChartData(rows: readonly BodyMetricRow[], range: ChartTimeRange): ChartDatum[] {
  return buildBodyCompositionRangeChartData(rows, range, (row) => getCorrectedBodyFatPct(row as any));
}

export function buildBodyCompositionFatMassRangeChartData(rows: readonly BodyMetricRow[], range: ChartTimeRange): ChartDatum[] {
  return buildBodyCompositionRangeChartData(rows, range, (row) => getFatMassLb(row as any));
}

export function buildBodyCompositionLeanMassRangeChartData(rows: readonly BodyMetricRow[], range: ChartTimeRange): ChartDatum[] {
  return buildBodyCompositionRangeChartData(rows, range, (row) => getLeanMassLb(row as any));
}

export function buildBodyCompositionCorrectedLeanMassRangeChartData(rows: readonly BodyMetricRow[], range: ChartTimeRange): ChartDatum[] {
  return buildBodyCompositionRangeChartData(rows, range, (row) => getCorrectedLeanMassLb(row as any));
}

export function buildBodyCompositionTbwRangeChartData(rows: readonly BodyMetricRow[], range: WeekMonthChartTimeRange): ChartDatum[] {
  return buildBodyCompositionRangeChartData(rows, range, (row) => getTBW(row as any));
}

export function buildBodyCompositionFluidRatioRangeChartData(rows: readonly BodyMetricRow[], range: WeekMonthChartTimeRange): ChartDatum[] {
  return buildBodyCompositionRangeChartData(rows, range, (row) => getFluidRatio(row as any));
}

function saveMode(mode: Mode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {}
}

function modeSummary(mode: Mode) {
  if (mode === "cut") {
    return {
      primary: "Fat Loss Focus",
      secondary: "Watch waist and weight together.",
      confidence: "Confidence comes from repeated body snapshots.",
    };
  }

  if (mode === "bulk") {
    return {
      primary: "Lean Gain Focus",
      secondary: "Look for controlled weight gain and stable waist.",
      confidence: "Trends matter more than single check-ins.",
    };
  }

  return {
    primary: "Maintenance Focus",
    secondary: "Look for stable weight with minimal waist drift.",
    confidence: "Small changes can still indicate recomp.",
  };
}

/* ============================================================================
   Breadcrumb 2 — Compact row helpers
   ============================================================================ */

function SnapshotRow({
  label,
  value,
  changeText,
  changeColor,
  showDivider = true,
}: {
  label: string;
  value: string;
  changeText: string;
  changeColor: string;
  showDivider?: boolean;
}) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(140px, 1fr) auto auto",
        alignItems: "center",
        gap: 12,
        padding: "10px 0",
        borderBottom: showDivider ? "1px solid var(--line)" : "none",
      }}
    >
      <div
        style={{
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: 0.6,
          color: "var(--muted)",
          textTransform: "uppercase",
        }}
      >
        {label}
      </div>

      <div
        style={{
          fontWeight: 900,
          fontSize: 17,
          lineHeight: 1.1,
          letterSpacing: -0.2,
          color: "var(--text)",
          textAlign: "right",
          whiteSpace: "nowrap",
        }}
      >
        {value}
      </div>

      <div
        style={{
          fontSize: 12,
          fontWeight: 600,
          color: changeColor,
          textAlign: "right",
          whiteSpace: "nowrap",
          minWidth: 74,
        }}
      >
        {changeText}
      </div>
    </div>
  );
}


function TargetRow({
  label,
  value,
  remainingText,
  showDivider = true,
}: {
  label: string;
  value: string;
  remainingText: string;
  showDivider?: boolean;
}) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(140px, 1fr) auto auto",
        alignItems: "center",
        gap: 12,
        padding: "10px 0",
        borderBottom: showDivider ? "1px solid var(--line)" : "none",
      }}
    >
      <div
        style={{
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: 0.6,
          color: "var(--muted)",
          textTransform: "uppercase",
        }}
      >
        {label}
      </div>

      <div
        style={{
          fontWeight: 900,
          fontSize: 17,
          lineHeight: 1.1,
          letterSpacing: -0.2,
          color: "var(--text)",
          textAlign: "right",
          whiteSpace: "nowrap",
        }}
      >
        {value}
      </div>

    <div
      style={{
	fontSize: 12,
	fontWeight: 600,
	color: "var(--muted)",
	textAlign: "right",
	whiteSpace: "nowrap",
	minWidth: 90,
      }}
    >
      {remainingText === "—" ? "—" : formatDeltaText(remainingText)}
      </div>
    </div>
  );
}

/* ============================================================================
   Breadcrumb 3 — Page
   ============================================================================ */

export default function BodyCompositionPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>(() => loadLegacyMode());
  const [phaseLoaded, setPhaseLoaded] = useState(false);
  const coachingContext = useLiveQuery(() => resolveAnalyticalCoachingContext(), []);
  const [strengthTrend, setStrengthTrend] = useState<StrengthTrendRow[]>([]);
  const [weightRange, setWeightRange] = useState<ChartTimeRange>(DEFAULT_CHART_TIME_RANGE);
  const [waistRange, setWaistRange] = useState<ChartTimeRange>(DEFAULT_CHART_TIME_RANGE);
  const [bodyFatRange, setBodyFatRange] = useState<ChartTimeRange>(DEFAULT_CHART_TIME_RANGE);
  const [correctedBodyFatRange, setCorrectedBodyFatRange] = useState<ChartTimeRange>(DEFAULT_CHART_TIME_RANGE);
  const [fatMassRange, setFatMassRange] = useState<ChartTimeRange>(DEFAULT_CHART_TIME_RANGE);
  const [leanMassRange, setLeanMassRange] = useState<ChartTimeRange>(DEFAULT_CHART_TIME_RANGE);
  const [correctedLeanMassRange, setCorrectedLeanMassRange] = useState<ChartTimeRange>(DEFAULT_CHART_TIME_RANGE);
  const [tbwRange, setTbwRange] = useState<WeekMonthChartTimeRange>(DEFAULT_CHART_TIME_RANGE as WeekMonthChartTimeRange);
  const [fluidRatioRange, setFluidRatioRange] = useState<WeekMonthChartTimeRange>(DEFAULT_CHART_TIME_RANGE as WeekMonthChartTimeRange);

  const rows = useLiveQuery(async () => {
    try {
      const arr = ((await db.bodyMetrics.toArray()) ?? []) as BodyMetricRow[];
      return arr
        .slice()
        .sort((a, b) => sharedPickTime(b) - sharedPickTime(a))
        .slice(0, 60);
    } catch {
    return [] as BodyMetricRow[];
    }
  }, []);

  React.useEffect(() => {
    let alive = true;

    (async () => {
      const sharedPhase = await getCurrentPhase({ fallbackPhase: loadLegacyMode() });
      if (!alive) return;
      setMode(sharedPhase);
      setPhaseLoaded(true);
    })();

    return () => {
      alive = false;
    };
  }, []);

  React.useEffect(() => {
    if (!phaseLoaded) return;
    saveMode(mode);
    void setCurrentPhase(mode);
  }, [mode, phaseLoaded]);

  React.useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const trend = await computeStrengthTrend(12, 28);
        if (!alive) return;
        setStrengthTrend(Array.isArray(trend) ? trend : []);
      } catch {
        if (!alive) return;
        setStrengthTrend([]);
      }
    })();

    return () => {
      alive = false;
    };
  }, []);

  /* ==========================================================================
     Breadcrumb 3A — Derived data
     ========================================================================== */

  const profileGoals = useLiveQuery(async () => getProfileGoals(), []);
  const heightIn = useLiveQuery(async () => {
    try {
      const row = await db.app_meta.get(HEIGHT_META_KEY);
      const parsed = row?.valueJson ? JSON.parse(row.valueJson) : undefined;
      const value = Number(parsed?.heightIn);
      return Number.isFinite(value) && value > 0 ? value : undefined;
    } catch {
      return undefined;
    }
  }, []);

  const chartRows = useMemo(() => {
    return (rows ?? [])
      .slice()
      .reverse()
      .filter((r) => sharedPickTime(r) > 0);
  }, [rows]);

  const latestSnapshot = useMemo(() => {
    const source = rows ?? [];
    const latest = source[0];
    const goals = profileGoals ?? {};

    const weight = latest ? sharedPickWeightLb(latest) : undefined;
    const waist = latest ? sharedPickWaistIn(latest) : undefined;
    const latestWaistMetric = getLatestAvailableWaistIn(source as any);
    const currentWaistToHeightRatio = waistToHeightRatio(latestWaistMetric?.waistIn, heightIn);
    const bodyFatPct = latest ? sharedPickBodyFatPct(latest) : undefined;
    const correctedBodyFatPct = latest ? getCorrectedBodyFatPct(latest as any) : undefined;
    const fatMass = latest ? getFatMassLb(latest as any) : undefined;
    const leanMass = latest ? getLeanMassLb(latest as any) : undefined;
    const correctedLeanMass = latest ? getCorrectedLeanMassLb(latest as any) : undefined;

    const prevWeightAvg = sharedAveragePreviousValues(source, sharedPickWeightLb, 3);
    const prevWaistAvg = sharedAveragePreviousValues(source, sharedPickWaistIn, 3);
    const prevBodyFatPctAvg = sharedAveragePreviousValues(source, sharedPickBodyFatPct, 3);
    const prevCorrectedBodyFatAvg = sharedAveragePreviousValues(
      source,
      (r) => getCorrectedBodyFatPct(r as any),
      3
    );
  
  
  
  
  const prevLeanAvg = sharedAveragePreviousValues(
      source,
      (r) => getLeanMassLb(r as any),
      3
    );
    const prevCorrectedLeanAvg = sharedAveragePreviousValues(
      source,
      (r) => getCorrectedLeanMassLb(r as any),
      3
    );

    const confidenceScore = latest ? getBodyCompConfidence(latest as any) : 0;
    const confidenceLabel = getBodyCompConfidenceLabel(confidenceScore);
    const fluidNote = latest
      ? getFluidBalanceNote(latest as any)
      : "Add ECW and ICW to assess fluid balance.";

    return {
      date: latest ? fmtSnapshotDate(sharedPickTime(latest)) : "—",

      weight,
      weightChange: computePercentChange(weight, prevWeightAvg),

      waist,
      peerWaist: latestWaistMetric?.waistIn,
      waistChange: computePercentChange(waist, prevWaistAvg),
      waistToHeightRatio: currentWaistToHeightRatio,
      waistToHeightStatus: waistToHeightStatus(currentWaistToHeightRatio),

      bodyFatPct,
      bfChange: computePercentChange(bodyFatPct, prevBodyFatPctAvg),

      fatMass,

      correctedBodyFatPct,
      correctedBfChange: computePercentChange(
        correctedBodyFatPct,
        prevCorrectedBodyFatAvg
      ),

      leanMass,
      leanChange: computePercentChange(leanMass, prevLeanAvg),

      correctedLeanMass,
      correctedLeanChange: computePercentChange(
        correctedLeanMass,
        prevCorrectedLeanAvg
      ),

      targetWeightLb: goals.targetWeightLb,
      targetBodyFatPct: goals.targetBodyFatPct,
      targetWaistIn: goals.targetWaistIn,

      remainingWeightLb:
        weight != null && goals.targetWeightLb != null
          ? weight - goals.targetWeightLb
          : undefined,

      remainingCorrectedBfPct:
        correctedBodyFatPct != null && goals.targetBodyFatPct != null
          ? correctedBodyFatPct - goals.targetBodyFatPct
          : undefined,

      confidenceScore,
      confidenceLabel,
      fluidNote,
    };
  }, [rows, profileGoals, heightIn]);
  
  /* ============================================================================
     Breadcrumb 3A-HC — Hydration confidence model
     ============================================================================ */
  const hydrationConfidence = useMemo(() => {
    return computeHydrationConfidenceFromBodyRows((rows ?? []) as any);
  }, [rows]);
  

  const summary = modeSummary(mode);

  const phaseSignal = useMemo(
    () => sharedComputePhaseSignal(chartRows.slice(-10), mode),
    [chartRows, mode]
  );

  const phaseQualityStrength = useMemo(
    () => computeStrengthDeltaFromStrengthTrend(strengthTrend, mode),
    [strengthTrend, mode]
  );

  /* ============================================================================
     Breadcrumb 3C — Phase Quality Inputs (derived deltas)
     ============================================================================ */

  const phaseQualityInputs = useMemo(() => {
    const hydrationDistortionLikely = !!(
      hydrationConfidence?.likelyHydrationDistortion ||
      hydrationConfidence?.hydrationBaselineLow
    );

    return {
      ...buildPhaseQualityInputsFromBodyRows(
        (chartRows ?? []) as any,
        10,
        hydrationDistortionLikely
      ),
      strengthLabel: phaseQualityStrength.strengthLabel,
    };
  }, [chartRows, phaseQualityStrength, hydrationConfidence]);
  const phaseQualityFreshness = useMemo(() => {
    const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
    const recentRows = (chartRows ?? []).filter((row) => {
      const at = sharedPickTime(row);
      return at >= cutoff && at <= Date.now();
    });
    return {
      weightFresh: recentRows.some((row) => sharedPickWeightLb(row) != null),
      waistFresh: recentRows.some((row) => sharedPickWaistIn(row) != null),
    };
  }, [chartRows]);

  /* ==========================================================================
     Breadcrumb 3B — Chart config map
     ========================================================================== */

  const chartConfigs = useMemo(() => {
    return [
      {
        title: "Weight Trend",
        infoKey: "weightTrend",
        subtitle: "Recent bodyweight snapshots",
        data: buildBodyCompositionWeightRangeChartData(chartRows, weightRange),
        range: weightRange,
        rangeOptions: CHART_TIME_RANGES,
        onRangeChange: setWeightRange,
        series: [
          {
            key: "value",
            label: "Weight",
            formatter: formatLbs,
            stroke: MODERN_BODY_COMPOSITION_SERIES_STROKE,
          },
        ] satisfies ChartSeriesConfig[],
        yDomainMode: "auto" as const,
        modernProps: {
          curveMode: "smooth" as const,
          areaFill: true,
          selectedDetailMode: "card" as const,
          selectedDetailRangeLabel: rangeName(weightRange),
          selectedDetailDeltaFormatter: (value: number, previousValue: number, previousLabel: string) => {
            const difference = Number((value - previousValue).toFixed(1));
            if (difference === 0) return `No change from ${previousLabel}`;
            return `${difference < 0 ? "Down" : "Up"} ${Math.abs(difference).toFixed(1)} lb from ${previousLabel}`;
          },
          referenceLines: Number.isFinite(latestSnapshot.targetWeightLb)
            ? [{ value: latestSnapshot.targetWeightLb as number, label: `Goal ${formatCompactMetric(latestSnapshot.targetWeightLb as number, "lb")}`, kind: "goal" as const }]
            : [],
          selectedDetailGoalFormatter: (value: number, reference: { value: number }) => {
            const difference = Number((value - reference.value).toFixed(1));
            if (difference === 0) return `At ${formatCompactMetric(reference.value, "lb")} goal`;
            return `${Math.abs(difference).toFixed(1)} lb ${difference > 0 ? "above" : "below"} ${formatCompactMetric(reference.value, "lb")} goal`;
          },
        },
        valueFormatter: (value: number | null | undefined) => formatLbs(value),
        emptyMessage: "Add a few weight entries to see the trend.",
      },
      {
        title: "Waist Trend",
        infoKey: "waistTrend",
        subtitle: "Recent waist snapshots",
        data: buildBodyCompositionWaistRangeChartData(chartRows, waistRange),
        range: waistRange,
        rangeOptions: CHART_TIME_RANGES,
        onRangeChange: setWaistRange,
        series: [
          {
            key: "value",
            label: "Waist",
            formatter: formatInches,
            stroke: MODERN_BODY_COMPOSITION_SERIES_STROKE,
          },
        ] satisfies ChartSeriesConfig[],
        yDomainMode: "tight" as const,
        modernProps: {
          curveMode: "smooth" as const,
          areaFill: true,
          selectedDetailMode: "card" as const,
          selectedDetailRangeLabel: rangeName(waistRange),
          selectedDetailDeltaFormatter: (value: number, previousValue: number, previousLabel: string) => {
            const difference = Number((value - previousValue).toFixed(1));
            if (difference === 0) return `No change from ${previousLabel}`;
            return `${difference < 0 ? "Down" : "Up"} ${Math.abs(difference).toFixed(1)} in from ${previousLabel}`;
          },
          referenceLines: Number.isFinite(latestSnapshot.targetWaistIn)
            ? [{ value: latestSnapshot.targetWaistIn as number, label: `Goal ${formatCompactMetric(latestSnapshot.targetWaistIn as number, "in")}`, kind: "goal" as const }]
            : [],
          selectedDetailGoalFormatter: (value: number, reference: { value: number }) => {
            const difference = Number((value - reference.value).toFixed(1));
            if (difference === 0) return `At ${formatCompactMetric(reference.value, "in")} goal`;
            return `${Math.abs(difference).toFixed(1)} in ${difference > 0 ? "above" : "below"} ${formatCompactMetric(reference.value, "in")} goal`;
          },
          supplementalContent: (() => {
            const model = buildWaistPeerReference(Number(latestSnapshot.peerWaist));
            return model ? <PeerReferenceStrip model={model} testIdBase="Waist Trend" /> : undefined;
          })(),
        },
        valueFormatter: (value: number | null | undefined) => formatInches(value),
        emptyMessage: "Add a few waist entries to see the trend.",
      },
      {
        title: "Body Fat % Trend",
        infoKey: "bodyFatTrend",
        subtitle: "Recent body fat percentage snapshots",
        data: buildBodyCompositionBodyFatRangeChartData(chartRows, bodyFatRange),
        range: bodyFatRange,
        rangeOptions: CHART_TIME_RANGES,
        onRangeChange: setBodyFatRange,
        series: [
          {
            key: "value",
            label: "Body Fat %",
            formatter: formatBodyFatPct,
            stroke: MODERN_BODY_COMPOSITION_SERIES_STROKE,
          },
        ] satisfies ChartSeriesConfig[],
        yDomainMode: "tight" as const,
        modernProps: {
          curveMode: "smooth" as const,
          areaFill: true,
          selectedDetailMode: "card" as const,
          selectedDetailRangeLabel: rangeName(bodyFatRange),
          selectedDetailDeltaFormatter: (value: number, previousValue: number, previousLabel: string) => {
            const difference = Number((value - previousValue).toFixed(1));
            if (difference === 0) return `No change from ${previousLabel}`;
            return `${difference < 0 ? "Down" : "Up"} ${Math.abs(difference).toFixed(1)} points from ${previousLabel}`;
          },
          referenceLines: Number.isFinite(latestSnapshot.targetBodyFatPct)
            ? [{ value: latestSnapshot.targetBodyFatPct as number, label: `Goal ${formatCompactMetric(latestSnapshot.targetBodyFatPct as number, "%")}`, kind: "goal" as const }]
            : [],
          selectedDetailGoalFormatter: (value: number, reference: { value: number }) => {
            const difference = Number((value - reference.value).toFixed(1));
            if (difference === 0) return `At ${formatCompactMetric(reference.value, "%")} goal`;
            return `${Math.abs(difference).toFixed(1)} points ${difference > 0 ? "above" : "below"} ${formatCompactMetric(reference.value, "%")} goal`;
          },
          supplementalContent: (() => {
            const model = buildBodyFatPeerReference(Number(latestSnapshot.bodyFatPct));
            return model ? <PeerReferenceStrip model={model} testIdBase="Body Fat % Trend" /> : undefined;
          })(),
        },
        valueFormatter: (value: number | null | undefined) => formatBodyFatPct(value),
        emptyMessage: "Add body fat % entries to see the trend.",
      },
      {
        title: "Corrected Body Fat % Trend",
        infoKey: "correctedBodyFatTrend",
        subtitle: "Fluid-aware body fat interpretation",
        data: buildBodyCompositionCorrectedBodyFatRangeChartData(chartRows, correctedBodyFatRange),
        range: correctedBodyFatRange,
        rangeOptions: CHART_TIME_RANGES,
        onRangeChange: setCorrectedBodyFatRange,
        series: [
          {
            key: "value",
            label: "Corrected BF %",
            formatter: formatBodyFatPct,
            stroke: MODERN_BODY_COMPOSITION_SERIES_STROKE,
          },
        ] satisfies ChartSeriesConfig[],
        yDomainMode: "tight" as const,
        modernProps: {
          curveMode: "smooth" as const,
          areaFill: true,
          selectedDetailMode: "card" as const,
          selectedDetailRangeLabel:
            correctedBodyFatRange === "D" ? "Daily" : correctedBodyFatRange === "W" ? "Weekly" : "Monthly",
          selectedDetailDeltaFormatter: (value: number, previousValue: number, previousLabel: string) => {
            const difference = Number((value - previousValue).toFixed(1));
            if (difference === 0) return `No change from ${previousLabel}`;
            return `${difference < 0 ? "Down" : "Up"} ${Math.abs(difference).toFixed(1)} points from ${previousLabel}`;
          },
          referenceLines: Number.isFinite(latestSnapshot.targetBodyFatPct)
            ? [{
                value: latestSnapshot.targetBodyFatPct as number,
                label: `Goal ${formatBodyFatPct(latestSnapshot.targetBodyFatPct)}`,
                kind: "goal" as const,
              }]
            : [],
          selectedDetailGoalFormatter: (value: number, reference: { value: number }) => {
            const difference = Number((value - reference.value).toFixed(1));
            if (difference === 0) return `At ${formatBodyFatPct(reference.value)} goal`;
            return `${Math.abs(difference).toFixed(1)} points ${difference > 0 ? "above" : "below"} ${formatBodyFatPct(reference.value)} goal`;
          },
          supplementalContent: (() => {
            const model = buildBodyFatPeerReference(Number(latestSnapshot.correctedBodyFatPct));
            return model ? (
              <PeerReferenceStrip
                model={model}
                testIdBase="Corrected Body Fat % Trend"
              />
            ) : undefined;
          })(),
        },
        valueFormatter: (value: number | null | undefined) => formatBodyFatPct(value),
        emptyMessage: "Add body fat %, weight, and ideally ECW / ICW to see corrected body fat.",
      },
      {
        title: "Fat Mass Trend",
        infoKey: "fatMassTrend",
        subtitle: "Estimated fat mass from weight and body fat %",
        data: buildBodyCompositionFatMassRangeChartData(chartRows, fatMassRange),
        range: fatMassRange,
        rangeOptions: CHART_TIME_RANGES,
        onRangeChange: setFatMassRange,
        series: [
          {
            key: "value",
            label: "Fat Mass",
            formatter: formatLbs,
            stroke: MODERN_BODY_COMPOSITION_SERIES_STROKE,
          },
        ] satisfies ChartSeriesConfig[],
        yDomainMode: "auto" as const,
        modernProps: {
          curveMode: "smooth" as const,
          areaFill: true,
          selectedDetailMode: "card" as const,
          selectedDetailRangeLabel: rangeName(fatMassRange),
          selectedDetailDeltaFormatter: (value: number, previousValue: number, previousLabel: string) => {
            const difference = Number((value - previousValue).toFixed(1));
            if (difference === 0) return `No change from ${previousLabel}`;
            return `${difference < 0 ? "Down" : "Up"} ${Math.abs(difference).toFixed(1)} lb from ${previousLabel}`;
          },
          supplementalContent: (() => {
            const model = buildFatMassIndexPeerReference(Number(latestSnapshot.fatMass), Number(heightIn));
            return model ? <PeerReferenceStrip model={model} testIdBase="Fat Mass Trend" /> : undefined;
          })(),
        },
        valueFormatter: (value: number | null | undefined) => formatLbs(value),
        emptyMessage: "Add weight and body fat % entries to see fat mass.",
      },
      {
        title: "Lean Mass Trend",
        infoKey: "leanMassTrend",
        subtitle: "Estimated lean mass from weight and body fat %",
        data: buildBodyCompositionLeanMassRangeChartData(chartRows, leanMassRange),
        range: leanMassRange,
        rangeOptions: CHART_TIME_RANGES,
        onRangeChange: setLeanMassRange,
        series: [
          {
            key: "value",
            label: "Lean Mass",
            formatter: formatLbs,
            stroke: MODERN_BODY_COMPOSITION_SERIES_STROKE,
          },
        ] satisfies ChartSeriesConfig[],
        yDomainMode: "auto" as const,
        modernProps: {
          curveMode: "smooth" as const,
          areaFill: true,
          selectedDetailMode: "card" as const,
          selectedDetailRangeLabel: rangeName(leanMassRange),
          selectedDetailDeltaFormatter: (value: number, previousValue: number, previousLabel: string) => {
            const difference = Number((value - previousValue).toFixed(1));
            if (difference === 0) return `No change from ${previousLabel}`;
            return `${difference < 0 ? "Down" : "Up"} ${Math.abs(difference).toFixed(1)} lb from ${previousLabel}`;
          },
          supplementalContent: (() => {
            const model = buildLeanMassIndexPeerReference(Number(latestSnapshot.leanMass), Number(heightIn));
            return model ? <PeerReferenceStrip model={model} testIdBase="Lean Mass Trend" /> : undefined;
          })(),
        },
        valueFormatter: (value: number | null | undefined) => formatLbs(value),
        emptyMessage: "Add weight and body fat % entries to see lean mass.",
      },
      {
        title: "Corrected Lean Mass Trend",
        infoKey: "correctedLeanMassTrend",
        subtitle: "Fluid-aware lean mass interpretation",
        data: buildBodyCompositionCorrectedLeanMassRangeChartData(chartRows, correctedLeanMassRange),
        range: correctedLeanMassRange,
        rangeOptions: CHART_TIME_RANGES,
        onRangeChange: setCorrectedLeanMassRange,
        series: [
          {
            key: "value",
            label: "Corrected Lean Mass",
            shortLabel: "Corr Lean",
            formatter: formatLbs,
            stroke: MODERN_BODY_COMPOSITION_SERIES_STROKE,
          },
        ] satisfies ChartSeriesConfig[],
        yDomainMode: "auto" as const,
        modernProps: {
          curveMode: "smooth" as const,
          areaFill: true,
          selectedDetailMode: "card" as const,
          selectedDetailRangeLabel: rangeName(correctedLeanMassRange),
          selectedDetailDeltaFormatter: (value: number, previousValue: number, previousLabel: string) => {
            const difference = Number((value - previousValue).toFixed(1));
            if (difference === 0) return `No change from ${previousLabel}`;
            return `${difference < 0 ? "Down" : "Up"} ${Math.abs(difference).toFixed(1)} lb from ${previousLabel}`;
          },
          supplementalContent: (() => {
            const model = buildLeanMassIndexPeerReference(Number(latestSnapshot.correctedLeanMass), Number(heightIn), true);
            return model ? <PeerReferenceStrip model={model} testIdBase="Corrected Lean Mass Trend" /> : undefined;
          })(),
        },
        valueFormatter: (value: number | null | undefined) => formatLbs(value),
        emptyMessage: "Add weight, body fat %, and ideally ECW / ICW to see corrected lean mass.",
      },
      {
        title: "TBW Trend",
        infoKey: "tbwTrend",
        subtitle: "Total body water from ECW + ICW",
        data: buildBodyCompositionTbwRangeChartData(chartRows, tbwRange),
        range: tbwRange,
        rangeOptions: WEEK_MONTH_CHART_TIME_RANGES,
        onRangeChange: setTbwRange,
        series: [
          {
            key: "value",
            label: "TBW",
            formatter: formatLbs,
            stroke: MODERN_BODY_COMPOSITION_SERIES_STROKE,
          },
        ] satisfies ChartSeriesConfig[],
        yDomainMode: "auto" as const,
        modernProps: {
          curveMode: "smooth" as const,
          areaFill: true,
          selectedDetailMode: "card" as const,
          selectedDetailRangeLabel: rangeName(tbwRange),
          selectedDetailDeltaFormatter: (value: number, previousValue: number, previousLabel: string) => {
            const difference = Number((value - previousValue).toFixed(1));
            if (difference === 0) return `No change from ${previousLabel}`;
            return `${difference < 0 ? "Down" : "Up"} ${Math.abs(difference).toFixed(1)} lb from ${previousLabel}`;
          },
        },
        valueFormatter: (value: number | null | undefined) => formatLbs(value),
        emptyMessage: "Add ECW and ICW entries to see TBW.",
      },
      {
        title: "Fluid Ratio Trend",
        infoKey: "fluidRatioTrend",
        subtitle: "ECW / TBW fluid balance",
        data: buildBodyCompositionFluidRatioRangeChartData(chartRows, fluidRatioRange),
        range: fluidRatioRange,
        rangeOptions: WEEK_MONTH_CHART_TIME_RANGES,
        onRangeChange: setFluidRatioRange,
        series: [
          {
            key: "value",
            label: "Fluid Ratio",
            formatter: (value: number | null | undefined) =>
              value == null || !Number.isFinite(value) ? "—" : value.toFixed(3),
            stroke: MODERN_BODY_COMPOSITION_SERIES_STROKE,
          },
        ] satisfies ChartSeriesConfig[],
        yDomainMode: "tight" as const,
        modernProps: {
          curveMode: "smooth" as const,
          areaFill: true,
          selectedDetailMode: "card" as const,
          selectedDetailRangeLabel: rangeName(fluidRatioRange),
          selectedDetailDeltaFormatter: (value: number, previousValue: number, previousLabel: string) => {
            const difference = Number((value - previousValue).toFixed(3));
            if (difference === 0) return `No change from ${previousLabel}`;
            return `${difference < 0 ? "Down" : "Up"} ${Math.abs(difference).toFixed(3)} from ${previousLabel}`;
          },
        },
        valueFormatter: (value: number | null | undefined) =>
          value == null || !Number.isFinite(value) ? "—" : value.toFixed(3),
        emptyMessage: "Add ECW and ICW entries to see fluid ratio.",
      },
    ];
  }, [
    bodyFatRange,
    correctedBodyFatRange,
    correctedLeanMassRange,
    fatMassRange,
    fluidRatioRange,
    leanMassRange,
    tbwRange,
    waistRange,
    weightRange,
    chartRows,
    latestSnapshot.bodyFatPct,
    latestSnapshot.fatMass,
    latestSnapshot.leanMass,
    latestSnapshot.peerWaist,
    latestSnapshot.correctedBodyFatPct,
    latestSnapshot.correctedLeanMass,
    latestSnapshot.targetWeightLb,
    latestSnapshot.targetWaistIn,
    latestSnapshot.targetBodyFatPct,
    heightIn,
  ]);

  /* ==========================================================================
     Breadcrumb 4 — Render
     ========================================================================== */

  return (
    <Page>
     
     
              {/* =====================================================================
	          Breadcrumb 4C — Detail header card
	         ================================================================== */}
    <Section>
	<ProgressPageHeader
	  breadcrumb="← Progress / Body Composition"
		  description="Review body fat, lean mass, hydration, and phase-aware body trends."
	  actionLabel="Open Body Metrics →"
	  onBreadcrumbClick={() => navigate("/progress")}
	  onActionClick={() => navigate("/body")}
	/>
    </Section>

      {/* =====================================================================
          Breadcrumb 4D — Phase toggle
         ================================================================== */}
           <Section>
        <div style={{ marginBottom: 12, padding: "0 2px" }}>
          <div
            style={{
              fontWeight: 900,
              fontSize: 18,
              marginBottom: 10,
            }}
          >
            Phase
          </div>

          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button
              className={`btn small ${mode === "cut" ? "primary" : ""}`}
              onClick={() => setMode("cut")}
            >
              Cut
            </button>
            <button
              className={`btn small ${mode === "maintain" ? "primary" : ""}`}
              onClick={() => setMode("maintain")}
            >
              Maintain
            </button>
            <button
              className={`btn small ${mode === "bulk" ? "primary" : ""}`}
              onClick={() => setMode("bulk")}
            >
              Bulk
            </button>
          </div>
        </div>
      </Section>

      {/* =====================================================================
          Breadcrumb 4E — Goal targets
         ================================================================== */}
      <Section>
        <div className="card" style={{ padding: 12, marginBottom: 12 }}>
             <SectionHeaderRow
	         title="GOAL TARGETS"
	         infoPageKey="bodyComposition"
	         infoKey={BODY_COMP_INFO_KEYS.goalTargets}
          />

                    <div className="card" style={{ padding: "0 14px" }}>
	              <div
	                style={{
	                  display: "grid",
	                  gridTemplateColumns: "minmax(140px, 1fr) auto auto",
	                  alignItems: "center",
	                  gap: 12,
	                  padding: "10px 0 6px",
	                  borderBottom: "1px solid var(--line)",
	                }}
	              >
	                <div
	                  style={{
	                    fontSize: 11,
	                    fontWeight: 700,
	                    letterSpacing: 0.6,
	                    color: "var(--muted)",
	                    textTransform: "uppercase",
	                  }}
	                >
	                  Metric
	                </div>
	  
	                <div
	                  style={{
	                    fontSize: 11,
	                    fontWeight: 700,
	                    letterSpacing: 0.6,
	                    color: "var(--muted)",
	                    textTransform: "uppercase",
	                    textAlign: "right",
	                    whiteSpace: "nowrap",
	                  }}
	                >
	                  Target
	                </div>
	  
	                <div
	                  style={{
	                    fontSize: 11,
	                    fontWeight: 700,
	                    letterSpacing: 0.6,
	                    color: "var(--muted)",
	                    textTransform: "uppercase",
	                    textAlign: "right",
	                    whiteSpace: "nowrap",
	                    minWidth: 90,
	                  }}
	                >
	                  To Goal
	                </div>
	              </div>
	  
	              <TargetRow
	                label="Weight"
	                value={formatLbs(latestSnapshot.targetWeightLb)}
	                remainingText={formatRemaining(latestSnapshot.remainingWeightLb, "lb")}
	              />
	  
	              <TargetRow
	                label="Body Fat %"
	                value={formatBodyFatPct(latestSnapshot.targetBodyFatPct)}
	                remainingText={formatRemaining(latestSnapshot.remainingCorrectedBfPct, "%")}
	                showDivider={false}
	              />
          </div>
        </div>
      </Section>

      {/* =====================================================================
          Breadcrumb 4F — Latest snapshot
         ================================================================== */}
      <Section>
        <div className="card" style={{ padding: 12, marginBottom: 12 }}>
	      <SectionHeaderRow
		title="CURRENT STATUS"
		infoPageKey="bodyComposition"
		infoKey={BODY_COMP_INFO_KEYS.currentStatus}
          />

          <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
            Current body-composition status • {latestSnapshot.date}
          </div>

          <div className="card" style={{ padding: "0 14px" }}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "minmax(140px, 1fr) auto auto",
                gap: 12,
                alignItems: "center",
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: 0.6,
                color: "var(--muted)",
                textTransform: "uppercase",
                padding: "10px 0 6px",
                borderBottom: "1px solid var(--line)",
              }}
            >
              <div>Metric</div>

              <div
                style={{
                  textAlign: "right",
                  whiteSpace: "nowrap",
                }}
              >
                Value
              </div>

              <div
                style={{
                  textAlign: "right",
                  whiteSpace: "nowrap",
                  minWidth: 74,
                }}
              >
                Change
              </div>
            </div>

            <SnapshotRow
              label="Weight"
              value={formatLbs(latestSnapshot.weight)}
              changeText={formatChange(latestSnapshot.weightChange)}
              changeColor={getChangeColor(latestSnapshot.weightChange, "lower-is-better")}
            />

            <SnapshotRow
              label="Waist"
              value={formatInches(latestSnapshot.waist)}
              changeText={formatChange(latestSnapshot.waistChange)}
              changeColor={getChangeColor(latestSnapshot.waistChange, "lower-is-better")}
            />

            <SnapshotRow
              label="Waist-to-Height Ratio"
              value={formatRatioValue(latestSnapshot.waistToHeightRatio)}
              changeText={latestSnapshot.waistToHeightStatus ?? "-"}
              changeColor={
                latestSnapshot.waistToHeightStatus === "Very Lean" ||
                latestSnapshot.waistToHeightStatus === "Healthy"
                  ? "var(--accent)"
                  : latestSnapshot.waistToHeightStatus === "Elevated"
                    ? "var(--warning)"
                    : latestSnapshot.waistToHeightStatus === "High Risk"
                      ? "var(--danger)"
                      : "var(--muted)"
              }
            />

            <SnapshotRow
              label="Corrected Body Fat %"
              value={formatBodyFatPct(latestSnapshot.correctedBodyFatPct)}
              changeText={formatChange(latestSnapshot.correctedBfChange)}
              changeColor={getChangeColor(latestSnapshot.correctedBfChange, "lower-is-better")}
            />

            <SnapshotRow
              label="Corrected Lean Mass"
              value={formatLbs(latestSnapshot.correctedLeanMass)}
              changeText={formatChange(latestSnapshot.correctedLeanChange)}
              changeColor={getChangeColor(latestSnapshot.correctedLeanChange, "higher-is-better")}
              showDivider={false}
            />
          </div>
        </div>
      </Section>

{/* =====================================================================
    Breadcrumb 4F-HC — Hydration Confidence
   ================================================================== */}
{hydrationConfidence && (
  <Section>
    <div className="card" style={{ padding: 12, marginBottom: 12 }}>
      <div style={{ marginBottom: 6 }}>
        <SectionHeaderRow
          title="Hydration Confidence"
          infoPageKey="bodyComposition"
          infoKey="hydrationConfidence"
        />
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 6,
        }}
      >
        <div
	  style={{
	    fontSize: 12,
	    fontWeight: 800,
	    padding: "4px 8px",
	    borderRadius: 999,
	    border: "1px solid var(--border)",
	    color: hydrationConfidence.hydrationLow ? "var(--danger)" : undefined,
	  }}
	>
	  {hydrationConfidence.label} · {hydrationConfidence.score}
</div>
      </div>

      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
        {hydrationConfidence.interpretation}
      </div>
      
      <div
        style={{
          fontSize: 12,
          fontWeight: 700,
          marginBottom: 6,
          opacity: 0.95,
        }}
      >
        Hydration Level:{" "}
        <span
          style={{
            textTransform: "capitalize",
            color:
              hydrationConfidence.adequacyLabel === "good"
                ? "var(--accent)"
                : hydrationConfidence.adequacyLabel === "watch"
                  ? "var(--warning)"
                  : hydrationConfidence.adequacyLabel === "low"
                    ? "var(--danger)"
                    : "var(--muted)",
          }}
        >
          {hydrationConfidence.adequacyLabel}
        </span>
</div>

      <div style={{ fontSize: 12, opacity: 0.85, lineHeight: 1.45 }}>
        {hydrationConfidence.detail}
      </div>

     <div
       style={{
         display: "flex",
         gap: 12,
         flexWrap: "wrap",
         marginTop: 10,
         fontSize: 12,
         opacity: 0.85,
       }}
     >
       <div>
         Water vs Avg:{" "}
         <strong>
           {hydrationConfidence.waterDelta != null
             ? `${hydrationConfidence.waterDelta > 0 ? "+" : ""}${hydrationConfidence.waterDelta.toFixed(1)}%`
             : "—"}
         </strong>
       </div>
     
       <div>
         Drift vs High:{" "}
         <strong
           style={{
             color:
               hydrationConfidence.hydrationDriftLabel === "high"
                 ? "var(--danger)"
                 : hydrationConfidence.hydrationDriftLabel === "watch"
                   ? "var(--warning)"
                   : undefined,
           }}
         >
           {hydrationConfidence.hydrationDriftPct != null
             ? `${hydrationConfidence.hydrationDriftPct > 0 ? "+" : ""}${hydrationConfidence.hydrationDriftPct.toFixed(1)}%`
             : "—"}
         </strong>
       </div>
     
       <div>
         Fluid Ratio:{" "}
         <strong>
           {hydrationConfidence.fluidRatio != null
             ? hydrationConfidence.fluidRatio.toFixed(3)
             : "—"}
         </strong>
       </div>
</div>
    </div>
  </Section>
)}

{(hydrationConfidence?.likelyHydrationDistortion ||
  hydrationConfidence?.hydrationBaselineLow) && (
  <Section>
    <div className="card" style={{ padding: 12, marginBottom: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 900, marginBottom: 4 }}>
        ⚠️ Body composition may be distorted
      </div>

      <div style={{ fontSize: 12, opacity: 0.85, lineHeight: 1.45 }}>
        Lean mass is down while body fat is up, but hydration markers suggest
        this may be a fluid shift rather than a true change in tissue.
      </div>
    </div>
  </Section>
)}
      {/* =====================================================================
          Breadcrumb 4G — Coaching signals
         ================================================================== */}
      <Section>
        <div style={{ fontWeight: 900, fontSize: 18, marginBottom: 6 }}>Coaching Signals</div>
        <div className="muted" style={{ marginBottom: 12 }}>
          Interpret the current phase before reading the deeper trend charts.
        </div>

        <div className="grid two" style={{ marginBottom: 12 }}>
          <div className="card">
            <div className="muted" style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
              PRIMARY
            </div>
            <div style={{ fontWeight: 900, fontSize: 18 }}>{summary.primary}</div>
          </div>

          <div className="card">
            <div className="muted" style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
              COACHING NOTE
            </div>
            <div className="muted" style={{ lineHeight: 1.4 }}>{summary.secondary}</div>
          </div>

          <div className="card">
            <div className="muted" style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
              CONFIDENCE
            </div>
            <div style={{ fontWeight: 900, fontSize: 18 }}>
              {latestSnapshot.confidenceLabel}
            </div>
            <div className="muted" style={{ lineHeight: 1.4, marginTop: 6 }}>
              Score {latestSnapshot.confidenceScore}/8 • {summary.confidence}
            </div>
          </div>

          <div className="card">
            <div className="muted" style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
              FLUID BALANCE
            </div>
            <div style={{ fontWeight: 900, fontSize: 18 }}>
              {latestSnapshot.fluidNote.includes("stable")
                ? "Stable"
                : latestSnapshot.fluidNote.includes("slightly elevated")
                  ? "Watch"
                  : latestSnapshot.fluidNote.includes("Higher ECW")
                    ? "Elevated"
                    : "Low data"}
            </div>
            <div className="muted" style={{ lineHeight: 1.4, marginTop: 6 }}>
              {latestSnapshot.fluidNote}
            </div>
          </div>

          <div className="card">
            <div className="muted" style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
              {phaseSignal.label.toUpperCase()}
            </div>
            <div style={{ fontWeight: 900, fontSize: 18 }}>{phaseSignal.status}</div>
            <div className="muted" style={{ lineHeight: 1.4, marginTop: 6 }}>
              {phaseSignal.note}
            </div>
          </div>
        </div>
      </Section>

      {/* =====================================================================
          Breadcrumb 4H — Phase Quality
         ================================================================== */}
      <Section>
        <div style={{ marginBottom: 6 }}>
          <SectionHeaderRow
            title="Phase Quality"
            infoPageKey="bodyComposition"
            infoKey="phaseQuality"
          />
        </div>
        <div className="muted" style={{ marginBottom: 6 }}>
          How well your current phase - cut, maintain, or bulk - appears to be going.
        </div>

        {phaseQualityInputs.strengthLabel ? (
          <div className="muted" style={{ marginBottom: 12, fontSize: 12 }}>
            Strength: {phaseQualityInputs.strengthLabel}
          </div>
        ) : null}

        <PhaseQualityCard
          mode={mode}
          coachingContext={coachingContext}
          evidenceFreshness={phaseQualityFreshness}
          weightDelta={phaseQualityInputs.weightDelta}
          waistDelta={phaseQualityInputs.waistDelta}
          correctedLeanDelta={phaseQualityInputs.correctedLeanDelta}
          correctedBodyFatDelta={phaseQualityInputs.correctedBodyFatDelta}
          sampleCount={phaseQualityInputs.sampleCount}
        />
      </Section>

      {/* =====================================================================
          Breadcrumb 4I — Trend charts
         ================================================================== */}
      <Section>
        <div style={{ fontWeight: 900, fontSize: 18, marginBottom: 6 }}>Trends</div>
                <div className="muted" style={{ marginBottom: 12 }}>
	          How your key body-composition metrics are changing over time.
        </div>

        <div style={{ display: "grid", gap: 12 }}>
          {chartConfigs.map((chart) => (
            <VisxTrendChartCard
              key={chart.title}
              title={chart.title}
              subtitle={chart.subtitle}
              data={chart.data}
              series={chart.series}
              testIdBase={chart.title}
              infoPageKey="bodyComposition"
              infoKey={chart.infoKey}
              windowSize={5}
              paneNavigationMode="movingPane"
              dragScrollEnabled={true}
              yAxisSide="right"
              yDomainMode={chart.yDomainMode}
              {...("modernProps" in chart ? chart.modernProps : {})}
              headerControls={
                chart.range && chart.rangeOptions && chart.onRangeChange ? (
                  <ChartRangeSelector
                    value={chart.range}
                    options={chart.rangeOptions}
                    onChange={chart.onRangeChange}
                  />
                ) : undefined
              }
              valueFormatter={chart.valueFormatter}
              tooltipLabelFormatter={(label, datum) => {
                if (typeof datum?.date === "string" && datum.date.trim()) return datum.date;
                return label;
              }}
              emptyMessage={chart.emptyMessage}
            />
          ))}
        </div>
      </Section>
    </Page>
  );
}

/* ============================================================================
   End of file: src/pages/BodyCompositionPage.tsx
   ============================================================================ */

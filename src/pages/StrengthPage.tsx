import StrengthEvidenceHelp from '../components/StrengthEvidenceHelp';
// src/pages/StrengthPage.tsx
/* ========================================================================== */
/*  StrengthPage.tsx                                                          */
/*  BUILD_ID: 2026-04-19-STRENGTHPAGE-09                                      */
/*  FILE: src/pages/StrengthPage.tsx                                          */
/* -------------------------------------------------------------------------- */
/*  Purpose                                                                   */
/*  - Provide lift-performance analytics inside the Progress system           */
/*  - Show absolute + relative strength indices                               */
/*  - Show pattern scores and weekly trend snapshots                          */
/*                                                                            */
/*  Changes (STRENGTHPAGE-07)                                                 */
/*  ✅ Align Relative Strength chart with shared chart contract               */
/*  ✅ Add shortLabel support for compact shared chart readouts               */
/*  ✅ Preserve dashboard, pattern scores, and weekly trend table             */
/*                                                                            */
/*  Prior version (STRENGTHPAGE-06)                                           */
/*  ✅ Repair page structure after shared chart extraction                    */
/*  ✅ Add Relative Strength Trend shared chart                               */
/*  ✅ Preserve dashboard, pattern scores, and weekly trend table             */
/*  ✅ Preserve mode toggle persistence and trend calculations                */
/* ========================================================================== */
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { db, type Exercise } from "../db";
import ProgressPageHeader from "../components/layout/ProgressPageHeader";
import { Page, Section } from "../components/Page.tsx";
import {
  computeStrengthSnapshot,
  computeStrengthTrend,
  StrengthSnapshot,
  type StrengthTrendRow,
} from "../strength/Strength";
import {
  computeStrengthSignalV2,
  type StrengthSignalV2Pattern,
  type StrengthSignalV2Result,
} from "../strength/v2/computeStrengthSignalV2";
import VisxTrendChartCard from "../components/charts/VisxTrendChartCard";
import ChartRangeSelector from "../components/charts/ChartRangeSelector";
import {
  buildAverageChartRangeSeries,
  CHART_TIME_RANGES,
  DEFAULT_CHART_TIME_RANGE,
  WEEK_MONTH_CHART_TIME_RANGES,
  type ChartTimeRange,
} from "../components/charts/chartRange";
import { formatTwoDecimals } from "../components/charts/chartFormatters";
import { formatTimelineLabel, monthKeyFromMs } from "../components/charts/timelineLabels";
import InfoStubButton from "../components/information/InfoStubButton";
import { buildStrengthPageViewModel } from "./strength/strengthPageViewModel";
import {
  getCurrentPhase,
  getStrengthSignalConfig,
  setCurrentPhase,
  setStrengthSignalConfig,
  type CurrentPhase,
  type StrengthSignalConfig,
} from "../config/appConfig";

type Mode = CurrentPhase;
type StrengthResolution = Extract<ChartTimeRange, "W" | "M">;

const MODE_KEY = "workout_pwa_strength_mode_v1";
const STRENGTH_SIGNAL_TIMELINE_WEEKS = 104;

function average(values: number[]) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function hasMeaningfulStrengthSignal(row: StrengthTrendRow) {
  const normalized = Number(row?.normalizedIndex);
  const absolute = Number(row?.absoluteIndex);
  return Number.isFinite(normalized) && normalized > 0 && Number.isFinite(absolute) && absolute > 0;
}

function buildStrengthSignalTimelineChartData(
  trendSorted: StrengthTrendRow[],
  resolution: StrengthResolution
) {
  const chronological = trendSorted
    .slice()
    .reverse()
    .filter(
      (row) =>
        typeof row.weekEndMs === "number" &&
        Number.isFinite(row.weekEndMs) &&
        hasMeaningfulStrengthSignal(row)
    );

  if (resolution === "W") {
    return chronological.map((row) => ({
      label: formatTimelineLabel({ resolution: "W", unitStartMs: row.weekEndMs }),
      value: row.normalizedIndex,
      date: new Date(row.weekEndMs).toISOString().slice(0, 10),
      unitStartMs: row.weekEndMs,
    }));
  }

  const buckets = new Map<string, { values: number[]; at: number }>();

  chronological.forEach((row) => {
    const key = monthKeyFromMs(row.weekEndMs);
    const bucket = buckets.get(key) ?? { values: [], at: row.weekEndMs };
    bucket.values.push(row.normalizedIndex);
    bucket.at = Math.min(bucket.at, row.weekEndMs);
    buckets.set(key, bucket);
  });

  return Array.from(buckets.entries())
    .sort((a, b) => a[1].at - b[1].at)
    .map(([key, bucket]) => ({
      label: formatTimelineLabel({
        resolution: "M",
        unitStartMs: bucket.at,
        monthKey: key,
      }),
      value: average(bucket.values),
      date: key,
      unitStartMs: bucket.at,
    }));
}

export function buildRelativeStrengthTimelineChartData(
  trendSorted: StrengthTrendRow[],
  range: ChartTimeRange
) {
  return buildAverageChartRangeSeries(
    (trendSorted ?? [])
      .slice()
      .reverse()
      .map((row) => ({
        at: Number(row.weekEndMs),
        value: Number(row.relativeIndex),
      }))
      .filter((row) => Number.isFinite(row.at) && row.at > 0 && Number.isFinite(row.value)),
    range
  );
}

/* ========================================================================== */
/*  Breadcrumb 1 — Formatting helpers                                         */
/* ========================================================================== */

function fmt1(v: any): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  const s = n.toFixed(1);
  return s.endsWith(".0") ? String(Math.round(n)) : s;
}

function fmt2(v: any): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  return n.toFixed(2);
}

function fmt0(v: any): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  return String(Math.round(n));
}

/* ========================================================================== */
/*  Breadcrumb 2 — Tiny Sparkline (SVG)                                       */
/* ========================================================================== */

function Sparkline({
  values,
  height = 36,
}: {
  values: Array<number | null | undefined>;
  height?: number;
}) {
  const clean = (values ?? []).map((v) =>
    Number.isFinite(Number(v)) ? Number(v) : null,
  );
  const pts = clean.filter((v) => v != null) as number[];

  if (pts.length < 2) {
    return (
      <div className="muted" style={{ fontSize: 12 }}>
        —
      </div>
    );
  }

  const w = 220;
  const pad = 4;

  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = max - min || 1;

  const xs = clean.map((_, i) => {
    const x = pad + (i * (w - pad * 2)) / Math.max(1, clean.length - 1);
    return x;
  });

  const ys = clean.map((v) => {
    if (v == null) return null;
    const t = (v - min) / span;
    const y = pad + (1 - t) * (height - pad * 2);
    return y;
  });

  let d = "";
  for (let i = 0; i < clean.length; i++) {
    const y = ys[i];
    if (y == null) continue;
    const x = xs[i];
    d += d
      ? ` L ${x.toFixed(1)} ${y.toFixed(1)}`
      : `M ${x.toFixed(1)} ${y.toFixed(1)}`;
  }

  return (
    <svg width="100%" viewBox={`0 0 ${w} ${height}`} style={{ display: "block" }}>
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        opacity="0.75"
      />
    </svg>
  );
}

function CollapseChevron({ open }: { open: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      style={{
        display: "block",
        opacity: 0.8,
        transform: open ? "rotate(90deg)" : "rotate(0deg)",
        transition: "transform 160ms ease",
      }}
    >
      <path
        d="M6 4.5 10 8l-4 3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ========================================================================== */
/*  Breadcrumb 3 — Mode (persisted)                                           */
/* ========================================================================== */

function loadLegacyMode(): Mode {
  try {
    const raw = String(localStorage.getItem(MODE_KEY) ?? "");
    if (raw === "cut" || raw === "maintain" || raw === "bulk") return raw;
  } catch {}
  return "cut";
}

function saveMode(m: Mode) {
  try {
    localStorage.setItem(MODE_KEY, m);
  } catch {}
}

function modeHint(mode: Mode) {
  if (mode === "cut") {
    return "Cut: Strength Signal is the primary trend metric. Relative Strength stays useful as a secondary comparison against bodyweight change.";
  }
  if (mode === "bulk") {
    return "Bulk: Strength Signal is the primary trend metric. Absolute Strength often rises first, while Relative Strength can lag as bodyweight increases.";
  }
  return "Maintain: Look for stable-to-rising Strength Signal and consistency across squat, hinge, push, and pull patterns.";
}

function formatStrengthTrendBadgeLabel(value: string | null | undefined): string {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (!normalized) return "-> unknown";
  if (normalized.includes("up")) return "-> improving";
  if (normalized.includes("down")) return "-> declining";
  if (normalized.includes("stable")) return "-> stable";
  return `-> ${normalized}`;
}

const CUT_MAINTAIN_ANCHOR_SLOTS: StrengthSignalV2Pattern[] = [
  "push",
  "pull",
  "hinge",
  "squat",
];

const BULK_ANCHOR_SLOTS: StrengthSignalV2Pattern[] = [
  "horizontalPush",
  "verticalPush",
  "horizontalPull",
  "verticalPull",
  "hinge",
  "squat",
  "carry",
];

const ANCHOR_SLOT_LABELS: Record<StrengthSignalV2Pattern, string> = {
  push: "Push",
  pull: "Pull",
  hinge: "Hinge",
  squat: "Squat",
  horizontalPush: "Horizontal Push",
  verticalPush: "Vertical Push",
  horizontalPull: "Horizontal Pull",
  verticalPull: "Vertical Pull",
  carry: "Carry",
};

const ANCHOR_SLOT_SUBTYPES: Record<StrengthSignalV2Pattern, string[]> = {
  push: ["horizontalPush", "verticalPush"],
  pull: ["horizontalPull", "verticalPull"],
  hinge: ["hinge"],
  squat: ["squat"],
  horizontalPush: ["horizontalPush"],
  verticalPush: ["verticalPush"],
  horizontalPull: ["horizontalPull"],
  verticalPull: ["verticalPull"],
  carry: ["carry"],
};

function anchorSlotsForMode(mode: Mode): StrengthSignalV2Pattern[] {
  return mode === "bulk" ? BULK_ANCHOR_SLOTS : CUT_MAINTAIN_ANCHOR_SLOTS;
}

function anchorSourceLabel(source: "CONFIGURED" | "AUTO_SELECTED" | undefined): string {
  return source === "CONFIGURED" ? "Configured" : "Auto-selected";
}

function formatAnchorE1RM(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? fmt0(n) : "Unknown";
}

function formatAnchorDate(value: unknown): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "Unknown";
  return new Date(n).toLocaleDateString();
}

function formatConfidence(value: unknown): string {
  if (value === "HIGH") return "High";
  if (value === "MEDIUM") return "Medium";
  if (value === "LOW") return "Low";
  return "Unknown";
}

function formatAnchorSetText(value: unknown): string {
  return typeof value === "string" && value.trim() ? value.trim() : "Unknown";
}

function formatAnchorSetCount(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? fmt0(n) : "Unknown";
}

function anchorDirectionLabel(capacityValue: unknown, stateValue: unknown): string {
  const capacity = Number(capacityValue);
  const state = Number(stateValue);
  if (!Number.isFinite(capacity) || capacity <= 0 || !Number.isFinite(state) || state <= 0) {
    return "State unknown";
  }
  if (state >= capacity) return "▲ Improving / At capacity";
  return (capacity - state) / capacity <= 0.03 ? "▬ Stable" : "▼ Down";
}

function exerciseEligibleForAnchorSlot(exercise: Exercise, slot: StrengthSignalV2Pattern): boolean {
  if (exercise.archivedAt) return false;
  const eligibility = String(exercise.anchorEligibility ?? "").trim().toLowerCase();
  if (eligibility !== "primary" && eligibility !== "conditional") return false;

  const subtypes = Array.isArray(exercise.anchorSubtypes)
    ? exercise.anchorSubtypes.map((subtype) => String(subtype ?? "").trim()).filter(Boolean)
    : [];
  return subtypes.some((subtype) => ANCHOR_SLOT_SUBTYPES[slot].includes(subtype));
}

function configuredAnchorIdForSlot(
  config: StrengthSignalConfig | null,
  phase: Mode,
  slot: StrengthSignalV2Pattern
): string {
  const value = (config?.strengthSignalV2Config?.phases as any)?.[phase]?.[slot];
  return typeof value === "string" ? value : "";
}

/* ========================================================================== */
/*  Breadcrumb 4 — Page component                                             */
/* ========================================================================== */

export default function StrengthPage() {
  const navigate = useNavigate();
  const windowDays = 28;

  const [mode, setMode] = useState<Mode>(() => loadLegacyMode());
  const [strengthResolution, setStrengthResolution] = useState<StrengthResolution>("W");
  const [relativeStrengthRange, setRelativeStrengthRange] = useState<ChartTimeRange>(DEFAULT_CHART_TIME_RANGE);
  const [phaseLoaded, setPhaseLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string>("");
  const [snapshot, setSnapshot] = useState<StrengthSnapshot | null>(null);
  const [strengthSignalTimelineTrend, setStrengthSignalTimelineTrend] = useState<StrengthTrendRow[]>([]);
  const [strengthV2, setStrengthV2] = useState<StrengthSignalV2Result | null>(null);
  const [strengthV2Err, setStrengthV2Err] = useState<string>("");
  const [strengthConfig, setStrengthConfig] = useState<StrengthSignalConfig | null>(null);
  const [anchorExercises, setAnchorExercises] = useState<Exercise[]>([]);
  const [anchorsEditOpen, setAnchorsEditOpen] = useState(false);
  const [anchorConfigErr, setAnchorConfigErr] = useState<string>("");
  const [anchorConfigRevision, setAnchorConfigRevision] = useState(0);
  const [savingAnchorSlot, setSavingAnchorSlot] = useState<StrengthSignalV2Pattern | null>(null);
  const [patternScoresOpen, setPatternScoresOpen] = useState(false);
  const [trendTableOpen, setTrendTableOpen] = useState(false);

  useEffect(() => {
    let alive = true;

    (async () => {
      const [sharedPhase, config, exercises] = await Promise.all([
        getCurrentPhase({ fallbackPhase: loadLegacyMode() }),
        getStrengthSignalConfig(),
        db.exercises.toArray(),
      ]);
      if (!alive) return;
      setMode(sharedPhase);
      setStrengthConfig(config);
      setAnchorExercises(
        (exercises ?? [])
          .filter((exercise) => !exercise.archivedAt)
          .slice()
          .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")))
      );
      setPhaseLoaded(true);
    })();

    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!phaseLoaded) return;
    saveMode(mode);

    let alive = true;

    (async () => {
      try {
        setStrengthV2Err("");
        setStrengthV2(null);
        await setCurrentPhase(mode);
        const nextSignal = await computeStrengthSignalV2();
        if (!alive) return;
        setStrengthV2(nextSignal);
      } catch (e: any) {
        if (!alive) return;
        setStrengthV2(null);
        setStrengthV2Err(String(e?.message ?? e ?? "Failed to compute current anchors."));
      }
    })();

    return () => {
      alive = false;
    };
  }, [mode, phaseLoaded, anchorConfigRevision]);

  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        setLoading(true);
        setErr("");
        const nextSnapshot = await computeStrengthSnapshot(12, windowDays);

        if (!alive) return;
        setSnapshot(nextSnapshot ?? null);
      } catch (e: any) {
        if (!alive) return;
        setSnapshot(null);
        setErr(String(e?.message ?? e ?? "Failed to compute strength signal."));
      } finally {
        if (!alive) return;
        setLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [windowDays]);

  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const timelineTrend = await computeStrengthTrend(STRENGTH_SIGNAL_TIMELINE_WEEKS, windowDays);
        if (!alive) return;
        setStrengthSignalTimelineTrend(Array.isArray(timelineTrend) ? timelineTrend : []);
      } catch {
        if (!alive) return;
        setStrengthSignalTimelineTrend([]);
      }
    })();

    return () => {
      alive = false;
    };
  }, [windowDays]);

  const result = snapshot?.result ?? null;
  const heroMeta = snapshot?.heroMeta ?? null;
  const {
    bwLabel,
    trendSorted,
    bwSeries,
    absSeries,
    relativeChartData,
    relativeStrengthSeries,
    strengthSignalSeries,
    strengthSignalCompactMetaLine,
  } = useMemo(() => buildStrengthPageViewModel(snapshot), [snapshot]);
  const strengthSignalTimelineChartData = useMemo(
    () => buildStrengthSignalTimelineChartData(strengthSignalTimelineTrend, strengthResolution),
    [strengthSignalTimelineTrend, strengthResolution]
  );
  const relativeStrengthTimelineChartData = useMemo(
    () => buildRelativeStrengthTimelineChartData(trendSorted, relativeStrengthRange),
    [trendSorted, relativeStrengthRange]
  );
  const anchorSlots = useMemo(() => anchorSlotsForMode(mode), [mode]);
  const eligibleAnchorExercisesBySlot = useMemo(() => {
    const rows: Partial<Record<StrengthSignalV2Pattern, Exercise[]>> = {};
    for (const slot of anchorSlots) {
      rows[slot] = anchorExercises.filter((exercise) => exerciseEligibleForAnchorSlot(exercise, slot));
    }
    return rows;
  }, [anchorExercises, anchorSlots]);

  async function saveAnchorOverride(slot: StrengthSignalV2Pattern, exerciseId: string) {
    try {
      setAnchorConfigErr("");
      setSavingAnchorSlot(slot);

      const current = strengthConfig ?? await getStrengthSignalConfig();
      const phases = { ...(current.strengthSignalV2Config?.phases ?? {}) } as any;
      const phaseConfig = { ...(phases[mode] ?? {}) };

      if (exerciseId) {
        phaseConfig[slot] = exerciseId;
      } else {
        delete phaseConfig[slot];
      }

      phases[mode] = phaseConfig;

      const nextConfig = await setStrengthSignalConfig({
        ...current,
        strengthSignalV2Config: {
          ...(current.strengthSignalV2Config ?? {}),
          phases,
        },
      });

      setStrengthConfig(nextConfig);
      setAnchorConfigRevision((revision) => revision + 1);
    } catch (e: any) {
      setAnchorConfigErr(String(e?.message ?? e ?? "Failed to update anchor override."));
    } finally {
      setSavingAnchorSlot(null);
    }
  }

    return (
    <Page>
	  <Section>
	    <ProgressPageHeader
	      breadcrumb="← Progress / Strength"
	      description="Track long-term strength trends from completed working sets."
	      onBreadcrumbClick={() => navigate("/progress")}
	    />
      </Section>

      {/* =====================================================================
          Breadcrumb 4B — Strength analytics content
         ================================================================== */}
      <Section>
                <div className="card" style={{ padding: 14 }}>
	            <div
	              className="muted"
	              style={{
	                fontSize: 12,
	                fontWeight: 800,
	                textTransform: "uppercase",
	                letterSpacing: 0.5,
	                marginBottom: 6,
	              }}
	            >
	              Strength Analytics
	            </div>
	  
	            <div
	              style={{
	                display: "flex",
	                alignItems: "center",
	                justifyContent: "space-between",
	                gap: 8,
	              }}
	            >
	              <div style={{ fontWeight: 900, fontSize: 22 }}>Strength Signal</div>
	              <InfoStubButton pageKey="strength" infoKey="strengthSignal" />
	            </div>
	  
	            <div className="muted" style={{ marginTop: 6, lineHeight: 1.45 }}>
	              Window: last <b>{windowDays}</b> days • Completed working sets only • e1RM (Epley)
	            </div>
	  
	            <div className="muted" style={{ marginTop: 8, fontSize: 13, lineHeight: 1.45 }}>
	              A blended score based on your recent strength performance.
	            </div>
	  
          <hr style={{ marginTop: 12 }} />

          {loading ? (
            <div className="muted">Loading…</div>
          ) : err ? (
            <div className="card" style={{ padding: 12 }}>
              <div style={{ fontWeight: 900 }}>Couldn’t compute strength signal</div>
              <div
                className="muted"
                style={{ marginTop: 6, whiteSpace: "pre-wrap" }}
              >
                {err}
              </div>
              <div
                className="row"
                style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}
              >
                <button
                  className="btn small"
                  onClick={() => window.location.reload()}
                >
                  Reload
                </button>
              </div>
            </div>
	          ) : !result ? (
	            <div className="muted">No strength data yet - finish a workout with completed working sets.</div>
          ) : (
            <>
              <div className="card" style={{ padding: 16, marginBottom: 12 }}>
                <div
                  className="muted"
                  style={{
                    fontSize: 12,
                    fontWeight: 800,
                    textTransform: "uppercase",
                    letterSpacing: 0.5,
                    marginBottom: 6,
                  }}
                >
                  Strength Signal
                </div>

                <div style={{ fontWeight: 900, fontSize: 34, lineHeight: 1 }}>
                  {Number.isFinite(Number(result?.normalizedIndex))
                    ? fmt2(result?.normalizedIndex)
                    : "—"}
                </div>

                <div className="muted" style={{ marginTop: 8, lineHeight: 1.45 }}>
                  A blended score based on recent working sets, estimated strength, and bodyweight context.
                  <StrengthEvidenceHelp />
                </div>

                <div
                  className="row"
                  style={{
                    gap: 12,
                    flexWrap: "wrap",
                    marginTop: 10,
                    fontSize: 12,
                    lineHeight: 1.4,
                  }}
                >
                  <div className="muted">
                    Trend: <b>{heroMeta?.trendLabel ?? "—"}</b>
                  </div>
                  <div className="muted">
                    Confidence: <b>{heroMeta?.confidence ?? "—"}</b>
                  </div>
                  <div className="muted">
                    Window: <b>{windowDays} days</b>
                  </div>
                </div>
              </div>

              <div style={{ marginBottom: 10 }}>
                <ChartRangeSelector
                  value={strengthResolution}
                  options={WEEK_MONTH_CHART_TIME_RANGES}
                  onChange={setStrengthResolution}
                />
              </div>

              <VisxTrendChartCard
                title="Strength Signal Trend"
                subtitle="Normalized strength signal timeline"
                data={strengthSignalTimelineChartData}
                series={strengthSignalSeries}
                testIdBase="strength-signal-trend"
                infoPageKey="strength"
                infoKey="strengthSignalTrend"
                windowSize={5}
                paneNavigationMode="movingPane"
                dragScrollEnabled={true}
                yAxisSide="right"
                headerStatus={
                  <span
                    data-testid="strength-signal-trend:status-pill"
                    className="badge"
                  >
                    {formatStrengthTrendBadgeLabel(heroMeta?.trendLabel)}
                  </span>
                }
                valueFormatter={formatTwoDecimals}
                curveMode="smooth"
                areaFill={true}
                selectedDetailMode="card"
                selectedDetailRangeLabel={strengthResolution === "W" ? "Weekly" : "Monthly"}
                selectedDetailDeltaFormatter={(value, previousValue, previousLabel) => {
                  const difference = Number((value - previousValue).toFixed(2));
                  if (difference === 0) return `No change from ${previousLabel}`;
                  return `${difference < 0 ? "Down" : "Up"} ${Math.abs(difference).toFixed(2)} from ${previousLabel}`;
                }}
                compactMetaLineText={strengthSignalCompactMetaLine}
              />

              {/* ===================== Dashboard ===================== */}
	      <div
		className="muted"
		style={{
		  fontSize: 12,
		  fontWeight: 800,
		  textTransform: "uppercase",
		  letterSpacing: 0.5,
	          marginBottom: 8,
	        }}
	      >
		 Dashboard
              </div>

              <div className="row" style={{ gap: 12, flexWrap: "wrap", alignItems: "stretch" }}>
                <div className="card" style={{ padding: 12, minWidth: 220, flex: 1, minHeight: 170 }}>
		    <div
		      className="muted"
		      style={{
			fontSize: 12,
			fontWeight: 800,
			textTransform: "uppercase",
			letterSpacing: 0.5,
		      }}
		    >
		      Mode
                  </div>

                  <div
                    className="row"
                    style={{ gap: 8, marginTop: 8, flexWrap: "wrap" }}
                  >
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

		    <div style={{ fontWeight: 900, fontSize: 18, marginTop: 10 }}>
		      {mode === "cut"
			? "Cut Lens"
			: mode === "bulk"
			  ? "Bulk Lens"
			  : "Maintain Lens"}
		    </div>

		    <div className="muted" style={{ fontSize: 12, marginTop: 8, lineHeight: 1.45 }}>
		      {modeHint(mode)}
                  </div>
                </div>

                <div className="card" style={{ padding: 12, minWidth: 220, flex: 1, minHeight: 170 }}>
		    <div
		      className="muted"
		      style={{
			fontSize: 12,
			fontWeight: 800,
			textTransform: "uppercase",
			letterSpacing: 0.5,
		      }}
		    >
		      Bodyweight
                  </div>
                  <div style={{ fontWeight: 900, fontSize: 22, marginTop: 6 }}>
                    {bwLabel === "—"
                      ? "—"
                      : bwLabel.replace(/\s*\(.*\)\s*$/, "")}
                  </div>
		    <div className="muted" style={{ fontSize: 12, marginTop: 6, lineHeight: 1.4 }}>
		      Strength uses a rolling 5-day average bodyweight for normalization • <b>{bwLabel}</b>
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <Sparkline values={bwSeries} />
                  </div>
                </div>


                <div className="card" style={{ padding: 12, minWidth: 220, flex: 1, minHeight: 170 }}>
		                  <div
		                    className="muted"
		                    style={{
		                      fontSize: 12,
		                      fontWeight: 800,
		                      textTransform: "uppercase",
		                      letterSpacing: 0.5,
		                      marginBottom: 6,
		                    }}
		                  >
		                    Absolute Strength Trend
              </div>
                  <div style={{ fontWeight: 900, fontSize: 22, marginTop: 6 }}>
                    {Number.isFinite(Number(result.absoluteIndex))
                      ? fmt0(result.absoluteIndex)
                      : "—"}
                  </div>
		    <div className="muted" style={{ fontSize: 12, marginTop: 6, lineHeight: 1.4 }}>
		      Raw strength signal across squat, hinge, push, and pull patterns.
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <Sparkline values={absSeries} />
                  </div>
                </div>
              </div>

              <hr style={{ marginTop: 12 }} />

              {/* ===================== Current strength anchors ===================== */}
              <div
                className="row"
                style={{
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  marginBottom: patternScoresOpen ? 8 : 0,
                  flexWrap: "wrap",
                }}
              >
                <button
                  type="button"
                  className="row"
                  onClick={() => {
                    setPatternScoresOpen((open) => {
                      if (open) setAnchorsEditOpen(false);
                      return !open;
                    });
                  }}
                  aria-expanded={patternScoresOpen}
                  style={{
                    flex: "1 1 220px",
                    justifyContent: "space-between",
                    alignItems: "center",
                    background: "transparent",
                    border: 0,
                    padding: 0,
                    cursor: "pointer",
                  }}
                >
                  <div
                    className="muted"
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      textTransform: "uppercase",
                      letterSpacing: 0.5,
                    }}
                  >
                    Current Strength Anchors
                  </div>
                  <div className="muted" style={{ lineHeight: 1 }}>
                    <CollapseChevron open={patternScoresOpen} />
                  </div>
                </button>
                {patternScoresOpen ? (
                  <button
                    type="button"
                    className={`btn small ${anchorsEditOpen ? "primary" : ""}`}
                    onClick={() => setAnchorsEditOpen((open) => !open)}
                  >
                    {anchorsEditOpen ? "Done" : "Edit anchors"}
                  </button>
                ) : null}
              </div>

              {patternScoresOpen ? (
                <div style={{ display: "grid", gap: 8 }}>
                  {anchorConfigErr ? (
                    <div className="muted" style={{ color: "var(--danger)" }}>
                      Could not update anchor override: {anchorConfigErr}
                    </div>
                  ) : null}
                  {strengthV2Err ? (
                    <div className="muted">
                      Could not load current anchors: {strengthV2Err}
                    </div>
                  ) : strengthV2 ? (
                    anchorSlots.map((slot) => {
                      const anchor = strengthV2.anchors[slot] ?? null;
                      const isResolved = Boolean(anchor?.exerciseName);
                      const capacity = anchor?.capacity;
                      const state = anchor?.state;
                      const configuredAnchorId = configuredAnchorIdForSlot(strengthConfig, mode, slot);
                      const eligibleExercises = eligibleAnchorExercisesBySlot[slot] ?? [];
                      const configuredAnchorIsListed = eligibleExercises.some(
                        (exercise) => exercise.id === configuredAnchorId
                      );
                      const savingThisAnchor = savingAnchorSlot === slot;

                      return (
                        <div key={slot} className="card" style={{ padding: 12 }}>
                          <div
                            className="row"
                            style={{
                              justifyContent: "space-between",
                              alignItems: "flex-start",
                              gap: 10,
                              flexWrap: "wrap",
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div
                                className="muted"
                                style={{
                                  fontSize: 12,
                                  fontWeight: 800,
                                  textTransform: "uppercase",
                                  letterSpacing: 0.5,
                                  marginBottom: 4,
                                }}
                              >
                                {ANCHOR_SLOT_LABELS[slot]}
                              </div>
                              <div style={{ fontWeight: 900 }}>
                                {anchor?.exerciseName ?? "Unresolved"}
                              </div>
                            </div>
                            <div
                              className="muted"
                              style={{
                                border: "1px solid var(--border)",
                                borderRadius: 8,
                                fontSize: 12,
                                fontWeight: 800,
                                padding: "3px 8px",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {anchorSourceLabel(anchor?.selectionSource)}
                            </div>
                          </div>

                          {anchorsEditOpen ? (
                            <div
                              style={{
                                display: "grid",
                                gap: 6,
                                marginTop: 10,
                              }}
                            >
                              <div className="muted" style={{ fontSize: 12 }}>
                                {configuredAnchorId ? "Override active" : "Using automatic selection"}
                              </div>
                              <div
                                className="row"
                                style={{
                                  alignItems: "center",
                                  gap: 8,
                                  flexWrap: "wrap",
                                }}
                              >
                                <label
                                  className="muted"
                                  htmlFor={`anchor-${slot}`}
                                  style={{ fontSize: 12, fontWeight: 800 }}
                                >
                                  {configuredAnchorId ? "Change anchor" : "Set anchor"}
                                </label>
                                <select
                                  id={`anchor-${slot}`}
                                  value={configuredAnchorId}
                                  disabled={savingThisAnchor}
                                  onChange={(event) => void saveAnchorOverride(slot, event.target.value)}
                                  style={{
                                    flex: "1 1 220px",
                                    minWidth: 0,
                                    maxWidth: "100%",
                                  }}
                                >
                                  <option value="">Automatic selection</option>
                                  {configuredAnchorId && !configuredAnchorIsListed ? (
                                    <option value={configuredAnchorId}>Current override unavailable</option>
                                  ) : null}
                                  {eligibleExercises.map((exercise) => (
                                    <option key={exercise.id} value={exercise.id}>
                                      {exercise.name}
                                    </option>
                                  ))}
                                </select>
                                {configuredAnchorId ? (
                                  <button
                                    type="button"
                                    className="btn small"
                                    disabled={savingThisAnchor}
                                    onClick={() => void saveAnchorOverride(slot, "")}
                                  >
                                    Clear override
                                  </button>
                                ) : null}
                              </div>
                              {!eligibleExercises.length ? (
                                <div className="muted" style={{ fontSize: 12 }}>
                                  No eligible exercises for this slot.
                                </div>
                              ) : null}
                            </div>
                          ) : null}

                          {isResolved ? (
                            <div
                              style={{
                                display: "grid",
                                gap: 10,
                                marginTop: 10,
                              }}
                            >
                              <div
                                style={{
                                  display: "grid",
                                  gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                                  gap: 8,
                                }}
                              >
                                <div>
                                  <div className="muted" style={{ fontSize: 12 }}>
                                    Capacity
                                  </div>
                                  <div style={{ fontWeight: 900, fontSize: 18 }}>
                                    {formatAnchorE1RM(capacity?.e1RM)}
                                  </div>
                                </div>
                                <div>
                                  <div className="muted" style={{ fontSize: 12 }}>
                                    State
                                  </div>
                                  <div style={{ fontWeight: 900, fontSize: 18 }}>
                                    {formatAnchorE1RM(state?.e1RM)}
                                  </div>
                                </div>
                              </div>

                              <div
                                className="muted"
                                style={{
                                  border: "1px solid var(--border)",
                                  borderRadius: 8,
                                  display: "inline-flex",
                                  fontSize: 12,
                                  fontWeight: 850,
                                  justifySelf: "start",
                                  padding: "4px 8px",
                                }}
                              >
                                {anchorDirectionLabel(capacity?.e1RM, state?.e1RM)}
                              </div>

                              <div
                                style={{
                                  display: "grid",
                                  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                                  gap: 8,
                                }}
                              >
                                <div>
                                  <div className="muted" style={{ fontSize: 12 }}>
                                    Capacity best
                                  </div>
                                  <div style={{ fontSize: 13, fontWeight: 850 }}>
                                    {formatAnchorSetText(capacity?.bestSetText)}
                                  </div>
                                </div>
                                <div>
                                  <div className="muted" style={{ fontSize: 12 }}>
                                    State best
                                  </div>
                                  <div style={{ fontSize: 13, fontWeight: 850 }}>
                                    {formatAnchorSetText(state?.bestSetText)}
                                  </div>
                                </div>
                              </div>

                              <div
                                style={{
                                  display: "grid",
                                  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                                  gap: 8,
                                }}
                              >
                                <div>
                                  <div className="muted" style={{ fontSize: 12 }}>
                                    Last performed
                                  </div>
                                  <div style={{ fontWeight: 850 }}>
                                    {formatAnchorDate(state?.lastPerformedAt)}
                                  </div>
                                </div>
                                <div>
                                  <div className="muted" style={{ fontSize: 12 }}>
                                    Confidence
                                  </div>
                                  <div style={{ fontWeight: 850 }}>
                                    {formatConfidence(state?.confidence)}
                                  </div>
                                </div>
                              </div>

                              <div
                                style={{
                                  display: "grid",
                                  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                                  gap: 8,
                                }}
                              >
                                <div>
                                  <div className="muted" style={{ fontSize: 12 }}>
                                    Sets (90d)
                                  </div>
                                  <div style={{ fontWeight: 850 }}>
                                    {formatAnchorSetCount(capacity?.completedSetsConsidered)}
                                  </div>
                                </div>
                                <div>
                                  <div className="muted" style={{ fontSize: 12 }}>
                                    Sets (28d)
                                  </div>
                                  <div style={{ fontWeight: 850 }}>
                                    {formatAnchorSetCount(state?.completedSetsConsidered)}
                                  </div>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="muted" style={{ marginTop: 8 }}>
                              No eligible recent anchor data
                            </div>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <div className="muted">Loading current anchors...</div>
                  )}
                </div>
              ) : null}

              <hr style={{ marginTop: 12 }} />


    {/* ===================== Relative strength chart ===================== */}
              <VisxTrendChartCard
                title="Relative Strength Trend"
                subtitle="Weekly snapshots of bodyweight-normalized strength"
                data={relativeStrengthTimelineChartData}
                series={relativeStrengthSeries}
                testIdBase="relative-strength-trend"
                infoPageKey="strength"
                infoKey="relativeStrengthTrend"
                windowSize={5}
                paneNavigationMode="movingPane"
                dragScrollEnabled={true}
                yAxisSide="right"
                yDomainMode="auto"
                showTrendLine={true}
                curveMode="smooth"
                areaFill={true}
                selectedDetailMode="card"
                selectedDetailRangeLabel={
                  relativeStrengthRange === "D" ? "Daily" : relativeStrengthRange === "W" ? "Weekly" : "Monthly"
                }
                selectedDetailDeltaFormatter={(value, previousValue, previousLabel) => {
                  const difference = Number((value - previousValue).toFixed(2));
                  if (difference === 0) return `No change from ${previousLabel}`;
                  return `${difference < 0 ? "Down" : "Up"} ${Math.abs(difference).toFixed(2)} from ${previousLabel}`;
                }}
                headerControls={
                  <ChartRangeSelector
                    value={relativeStrengthRange}
                    options={CHART_TIME_RANGES}
                    onChange={setRelativeStrengthRange}
                  />
                }
                valueFormatter={(value) => {
                  if (value == null || !Number.isFinite(value)) return "—";
                  return value.toFixed(2);
                }}
                tooltipLabelFormatter={(label, datum) => {
                  if (typeof datum?.date === "string" && datum.date.trim()) {
                    return datum.date;
                  }
                  return label;
                }}
              />

              <hr style={{ marginTop: 12 }} />

              {/* ===================== Trend table ===================== */}
              <div
                className="row"
                style={{
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  marginBottom: trendTableOpen ? 6 : 0,
                }}
              >
                <button
                  type="button"
                  className="row"
                  onClick={() => setTrendTableOpen((open) => !open)}
                  aria-expanded={trendTableOpen}
                  style={{
                    flex: "1 1 auto",
                    justifyContent: "space-between",
                    alignItems: "center",
                    background: "transparent",
                    border: 0,
                    padding: 0,
                    cursor: "pointer",
                  }}
                >
                  <div
                    className="muted"
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      textTransform: "uppercase",
                      letterSpacing: 0.5,
                    }}
                  >
                    Trend (Last 12 Weeks)
                  </div>
                  <div className="muted" style={{ lineHeight: 1 }}>
                    <CollapseChevron open={trendTableOpen} />
                  </div>
                </button>

                <InfoStubButton pageKey="strength" infoKey="trendLast12Weeks" />
              </div>
              {trendTableOpen ? (
                <>
                  <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
                    Weekly snapshots using the same Strength Signal rules. Relative Strength remains a secondary linear bodyweight comparison.
                  </div>

                  <div className="card" style={{ padding: 0, overflow: "hidden" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ textAlign: "left" }}>
                          <th
                            style={{
                              padding: "10px 12px",
                              borderBottom: "1px solid var(--line)",
                            }}
                          >
                            Week
                          </th>
                          <th
                            style={{
                              padding: "10px 12px",
                              borderBottom: "1px solid var(--line)",
                            }}
                          >
                            BW (avg)
                          </th>
                          <th
                            style={{
                              padding: "10px 12px",
                              borderBottom: "1px solid var(--line)",
                            }}
                          >
                            Rel
                          </th>
                          <th
                            style={{
                              padding: "10px 12px",
                              borderBottom: "1px solid var(--line)",
                            }}
                          >
                            Abs
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {trendSorted.length ? (
                          trendSorted.map((r) => (
                            <tr key={r.weekEndMs}>
                              <td
                                style={{
                                  padding: "10px 12px",
                                  borderBottom: "1px solid var(--line)",
                                }}
                              >
                                {r.label}
                              </td>
                              <td
                                style={{
                                  padding: "10px 12px",
                                  borderBottom: "1px solid var(--line)",
                                }}
                              >
                                {Number.isFinite(r.bodyweight) ? fmt1(r.bodyweight) : "—"}
                                <span
                                  className="muted"
                                  style={{ marginLeft: 6, fontSize: 12 }}
                                >
                                  {r.bodyweightDaysUsed ? `(n=${r.bodyweightDaysUsed})` : ""}
                                </span>
                              </td>
                              <td
                                style={{
                                  padding: "10px 12px",
                                  borderBottom: "1px solid var(--line)",
                                }}
                              >
                                {Number.isFinite(r.relativeIndex)
                                  ? fmt2(r.relativeIndex)
                                  : "—"}
                              </td>
                              <td
                                style={{
                                  padding: "10px 12px",
                                  borderBottom: "1px solid var(--line)",
                                }}
                              >
                                {Number.isFinite(r.absoluteIndex)
                                  ? fmt0(r.absoluteIndex)
                                  : "—"}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td
                              className="muted"
                              style={{ padding: "10px 12px" }}
                              colSpan={4}
                            >
                              No trend data yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                </>
              ) : null}
            </>
          )}
        </div>
      </Section>
    </Page>
  );
}

/* ========================================================================== */
/*  End of file: src/pages/StrengthPage.tsx                                   */
/* ========================================================================== */



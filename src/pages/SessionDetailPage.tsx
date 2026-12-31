// /src/pages/SessionDetailPage.tsx
/* ============================================================================
   SessionDetailPage.tsx — Session Review (Strong-ish, calm) — SET-DRIVEN VIEW
   ----------------------------------------------------------------------------
   BUILD_ID: 2026-02-28-SESS-DETAIL-04
   FILE: src/pages/SessionDetailPage.tsx

   What changed (this iteration)
   ✅ FIX: Render exercises from SETS (truth) instead of templateItems/sessionItems (plan)
      - Imported sessions with sets now show correctly even if templates are incomplete.
      - If a template/sessionItems exist, we use them for ordering + "planned" display.
   ✅ FIX: trackingMode normalization
      - DB may store: "weight_reps" | "reps_only" | "time_seconds" etc.
      - UI expects: weightedReps | repsOnly | timeSeconds | breaths | checkbox
   ✅ Keep calm Warmups toggle (default OFF)
   ✅ Keep breadcrumbs + docs + footer (file path)

   Version history
   - 2026-02-23  SESS-DETAIL-01  Baseline session detail
   - 2026-02-23  SESS-DETAIL-02  Performance header, hide warmups, table nits
   - 2026-02-23  SESS-DETAIL-03  Warmups toggle + breadcrumbs + doc boundaries
   - 2026-02-28  SESS-DETAIL-04  SET-DRIVEN rendering + trackingMode normalize (import-safe)
   ============================================================================ */

import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { db, TemplateItem, SessionItem, Track, SetEntry } from "../db";
import TrainingIntentControls from '../components/TrainingIntentControls';
import { TECHNIQUE_RECORDING_ENABLED } from '../domain/sets/recordingIntentWorkflow';
import {
  isBodyweightEffectiveLoadExerciseName,
} from "../strength/Strength";
import { getBestSessionLastNDays } from "../progression";
import {
  normalizeTrackingMode,
  isStrengthTrackType,
  type CanonTrackingMode,
} from "../domain/trackingMode";
import { getNextWorkingRecommendation } from "../domain/coaching/nextWorkingRecommendation";
import {
  buildSessionSnapshotText,
  formatCompletedSetForSessionSnapshot,
} from "../domain/coaching/sessionSnapshot";
import { safeParsePrsCount } from "../lib/safeParsePrsCount";
import { canonicalCardioEvidence, reportedCardioDuration } from '../lib/cardio/cardioEvidence';
import { computeSessionTotalLifted } from "../lib/sessionTotalLifted";
import {
  formatDistanceLabel,
  formatDurationShortFromSeconds,
  summarizeSessionActivityMetrics,
} from "../lib/activityMetrics";
import { dispatchCoachDashboardRefresh } from "../lib/coachDashboardEvents";
import {
  CARDIO_ACTIVITY_TYPE_OPTIONS,
  parseCardioActivityType,
} from "../lib/cardio/cardioActivityType";
import { CARDIO_INTENT_OPTIONS, parseCardioIntent } from "../lib/cardio/cardioIntent";
import { CARDIO_FORMAT_OPTIONS, parseCardioFormat } from "../lib/cardio/cardioFormat";
import { SessionEvidenceDiagnostics } from "../components/SessionEvidenceDiagnostics";

/* =============================================================================
   Breadcrumb 0 — Types
   ============================================================================= */

type SetBuckets = {
  warmup: SetEntry[];
  working: SetEntry[];
  drop: SetEntry[];
  failure: SetEntry[];
};

type PlannedItem = {
  id: string;
  orderIndex: number;
  trackId: string;
  notes?: string;
};

/* =============================================================================
   Breadcrumb 1 — Formatting helpers
   ============================================================================= */

function fmtDayDate(ms?: number) {
  if (!ms) return "—";
  try {
    const d = new Date(ms);
    return d.toLocaleDateString(undefined, {
      weekday: "long",
      month: "short",
      day: "numeric",
    });
  } catch {
    return "—";
  }
}

function fmtDuration(startedAt?: number, endedAt?: number) {
  if (!startedAt || !endedAt) return "—";
  const ms = Math.max(0, endedAt - startedAt);
  const mins = Math.round(ms / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h <= 0) return `${m}m`;
  if (m <= 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function fmtTotal(n: number) {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 10000) return `${Math.round(n / 1000)}k`;
  return `${Math.round(n)}`;
}

function shouldShowSessionNotesToggle(notes?: string | null): boolean {
  if (!notes) return false;
  const trimmed = notes.trim();
  if (!trimmed) return false;
  const lineCount = trimmed.split(/\r?\n/).length;
  return lineCount > 4 || trimmed.length > 220;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through
  }

  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "true");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    ta.style.top = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}


/* =============================================================================
   Breadcrumb 1b — trackingMode normalization (IMPORT-SAFE)
   ============================================================================= */

type SessionDisplayMode = CanonTrackingMode | "distance";

function inferDisplayMode(
  track: Track,
  rows: SetEntry[],
  weightEntryContextName: string,
  exerciseMetricMode?: "reps" | "distance" | "time"
): SessionDisplayMode {
  const normalized = normalizeTrackingMode((track as any).trackingMode);

  const hasDistance = rows.some(
    (se) => typeof (se as any).distance === "number" && Number.isFinite((se as any).distance) && (se as any).distance > 0
  );

  const hasSeconds = rows.some(
    (se) => se.seconds !== undefined && se.seconds !== null
  );

  const hasPositiveWeight = rows.some(
    (se) =>
      se.weight !== undefined &&
      se.weight !== null &&
      Number.isFinite(se.weight) &&
      se.weight > 0
  );

  const hasLoggedBodyweightWeight = isBodyweightEffectiveLoadExerciseName(weightEntryContextName)
    ? rows.some(
        (se) =>
          se.weight !== undefined &&
          se.weight !== null &&
          Number.isFinite(se.weight) &&
          se.reps !== undefined &&
          se.reps !== null
      )
    : false;

  const hasReps = rows.some(
    (se) => se.reps !== undefined && se.reps !== null
  );

  // Let actual row data win over stale track metadata.
  if (exerciseMetricMode === "distance" || hasDistance) return "distance";
  if (hasSeconds) return "timeSeconds";
  if ((hasPositiveWeight || hasLoggedBodyweightWeight) && hasReps) return "weightedReps";
  if (hasReps) return "repsOnly";

  if (exerciseMetricMode === "time") return "timeSeconds";

  return normalized;
}







/* =============================================================================
   Breadcrumb 2 — Component: SessionDetailPage (screen)
   ============================================================================= */

const PAGE_VERSION = "4";
const BUILD_ID = "2026-02-28-SESS-DETAIL-04";
const FILE_FOOTER = "src/pages/SessionDetailPage.tsx";

function getHistoryReturnTo(state: unknown): string | undefined {
  const returnTo = (state as { returnTo?: unknown } | null)?.returnTo;
  return typeof returnTo === "string" && returnTo.startsWith("/history") ? returnTo : undefined;
}

export default function SessionDetailPage() {
  /* ---------------------------------------------------------------------------
     Breadcrumb 2a — Routing + local UI state
     --------------------------------------------------------------------------- */
  const { sessionId } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const historyReturnTo = getHistoryReturnTo(location.state);

  function backToHistory() {
    nav(historyReturnTo ?? "/history");
  }

  // Calm warmup toggle (default OFF)
  const [showWarmups, setShowWarmups] = useState<boolean>(false);
  const [notesExpanded, setNotesExpanded] = useState<boolean>(false);
  const [sessionSnapshotCopied, setSessionSnapshotCopied] = useState<boolean>(false);
  const [currentTrackRecentBest, setCurrentTrackRecentBest] =
    useState<Awaited<ReturnType<typeof getBestSessionLastNDays>> | null>(null);
  const [currentTrackRecommendation, setCurrentTrackRecommendation] = useState<ReturnType<
    typeof getNextWorkingRecommendation
  > | null>(null);

  async function updateConditioningIntent(value: string) {
    if (!sessionId) return;
    const conditioningIntent = parseCardioIntent(value);
    await db.sessions.update(sessionId, {
      conditioningIntent,
      updatedAt: Date.now(),
    } as any);
    dispatchCoachDashboardRefresh("session:update");
  }

  async function updateActivityType(value: string) {
    if (!sessionId) return;
    const activityType = parseCardioActivityType(value);
    await db.sessions.update(sessionId, {
      activityType,
      updatedAt: Date.now(),
    } as any);
    dispatchCoachDashboardRefresh("session:update");
  }

  async function updateCardioFormat(value: string) {
    if (!sessionId) return;
    const cardioFormat = parseCardioFormat(value);
    await db.sessions.update(sessionId, {
      cardioFormat,
      updatedAt: Date.now(),
    } as any);
    dispatchCoachDashboardRefresh("session:update");
  }

  /* ---------------------------------------------------------------------------
     Breadcrumb 2b — Data loading (Dexie)
     --------------------------------------------------------------------------- */
  const session = useLiveQuery(
    async () => (sessionId ? await db.sessions.get(sessionId) : undefined),
    [sessionId]
  );
  const plannedAssociation = useLiveQuery(async () => {
    if (!session?.plannedOccurrenceId) return undefined;
    const occurrence = await db.mesocycleOccurrences.get(session.plannedOccurrenceId);
    if (!occurrence) return undefined;
    const [plan, revision, definition] = await Promise.all([
      db.mesocycles.get(occurrence.mesocycleId), db.mesocycleRevisions.get(occurrence.revisionId),
      db.mesocycleWorkoutDefinitions.get(occurrence.workoutDefinitionId),
    ]);
    return { occurrence, plan, revision, definition };
  }, [session?.plannedOccurrenceId]);

  useEffect(() => {
    setNotesExpanded(false);
  }, [sessionId]);

  // sessionItems (preferred “plan” when present)
  const sessionItems = useLiveQuery(async () => {
    if (!sessionId) return [];
    const t = (db as any).sessionItems;
    if (!t || typeof t.where !== "function") return [];
    return t.where("sessionId").equals(sessionId).sortBy("orderIndex");
  }, [sessionId]);

  // templateItems (fallback plan)
  const templateItems = useLiveQuery(async () => {
    if (!session?.templateId) return [];
    const t = (db as any).templateItems;
    if (!t || typeof t.where !== "function") return [];
    return t.where("templateId").equals(session.templateId).sortBy("orderIndex");
  }, [session?.templateId]);

  // ✅ Truth source: sets in this session
  const sets = useLiveQuery(async () => {
    if (!sessionId) return [];
    return db.sets.where("sessionId").equals(sessionId).sortBy("createdAt");
  }, [sessionId]);

  /* ---------------------------------------------------------------------------
     Breadcrumb 2c — Build "planned items" (if any)
     --------------------------------------------------------------------------- */
  const plannedItems: PlannedItem[] = useMemo(() => {
    const si = sessionItems ?? [];
    if (si.length) {
      return si.map((i: SessionItem) => ({
        id: i.id,
        orderIndex: i.orderIndex,
        trackId: i.trackId,
        notes: i.notes,
      }));
    }

    const ti = templateItems ?? [];
    return ti.map((i: TemplateItem) => ({
      id: i.id,
      orderIndex: i.orderIndex,
      trackId: i.trackId,
      notes: i.notes,
    }));
  }, [sessionItems, templateItems]);

  /* ---------------------------------------------------------------------------
     Breadcrumb 2d — Build "set-driven tracks" (always)
     - If template is incomplete, we still show tracks that have sets.
     --------------------------------------------------------------------------- */
  const setDrivenTrackIds = useMemo(() => {
    const s = sets ?? [];
    if (!s.length) return [] as string[];

    // preserve a stable order: first appearance by createdAt
    const firstSeen = new Map<string, number>();
    for (const se of s) {
      if (!firstSeen.has(se.trackId)) firstSeen.set(se.trackId, se.createdAt ?? 0);
    }
    return [...firstSeen.entries()]
      .sort((a, b) => a[1] - b[1])
      .map(([trackId]) => trackId);
  }, [sets]);

  /* ---------------------------------------------------------------------------
     Breadcrumb 2e — Merge plan + truth into final render order
     Rules:
     1) Start with planned items (if any) in their orderIndex order
     2) Append any set-driven trackIds that are NOT in the plan
     3) If there is NO plan, just render set-driven
     --------------------------------------------------------------------------- */
  const renderTrackIds = useMemo(() => {
    const planned = plannedItems ?? [];
    const planIds = planned.map((p) => p.trackId);
    const planSet = new Set(planIds);

    const merged: string[] = [];

    // 1) planned first
    for (const id of planIds) merged.push(id);

    // 2) append set-driven extras
    for (const id of setDrivenTrackIds) {
      if (!planSet.has(id)) merged.push(id);
    }

    // 3) if nothing planned and nothing set-driven
    return merged;
  }, [plannedItems, setDrivenTrackIds]);

  const showSessionNotesToggle = useMemo(
    () => shouldShowSessionNotesToggle(session?.notes),
    [session?.notes]
  );

  const rawSetsByTrackId = useMemo(() => {
    const map = new Map<string, SetEntry[]>();
    for (const se of sets ?? []) {
      const arr = map.get(se.trackId) ?? [];
      arr.push(se);
      map.set(se.trackId, arr);
    }
    for (const arr of map.values()) arr.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    return map;
  }, [sets]);

  /* ---------------------------------------------------------------------------
     Breadcrumb 2f — Load tracks for render list
     --------------------------------------------------------------------------- */
  const tracks = useLiveQuery(async () => {
    if (!renderTrackIds.length) return [];
    const arr = await db.tracks.bulkGet(renderTrackIds);
    return arr.filter(Boolean) as Track[];
  }, [renderTrackIds.join("|")]);

  const trackById = useMemo(() => new Map((tracks ?? []).map((t) => [t.id, t])), [tracks]);

  const exercises = useLiveQuery(async () => {
    const ids = Array.from(new Set((tracks ?? []).map((t) => t.exerciseId).filter(Boolean)));
    if (!ids.length) return [];
    const arr = await db.exercises.bulkGet(ids);
    return arr.filter(Boolean) as any[];
  }, [tracks?.map((t) => t.exerciseId).join("|") ?? ""]);

  const exerciseById = useMemo(() => new Map((exercises ?? []).map((e: any) => [e.id, e])), [exercises]);

  const bodyMetrics = useLiveQuery(async () => {
    const table = (db as any).bodyMetrics;
    if (!table || typeof table.toArray !== "function") return [];
    return (await table.toArray()) as any[];
  }, []);

  /* ---------------------------------------------------------------------------
     Breadcrumb 2g — Bucket sets by trackId
     --------------------------------------------------------------------------- */
  const setsByTrack = useMemo(() => {
    const map = new Map<string, SetBuckets>();
    for (const se of sets ?? []) {
      const g =
        map.get(se.trackId) ?? ({ warmup: [], working: [], drop: [], failure: [] } as SetBuckets);

      if (se.setType === "warmup") g.warmup.push(se);
      else if (se.setType === "drop") g.drop.push(se);
      else if (se.setType === "failure") g.failure.push(se);
      else g.working.push(se);

      map.set(se.trackId, g);
    }
    return map;
  }, [sets]);

  /* ---------------------------------------------------------------------------
     Breadcrumb 2h — Session summary stats
     --------------------------------------------------------------------------- */
  const summary = useMemo(() => {
    const canonical = session && canonicalCardioEvidence(session);
    const reportedDuration = session && reportedCardioDuration(session);
    const dur = canonical ? (reportedDuration === undefined ? '—' : fmtDuration(1, 1 + reportedDuration * 1000)) : fmtDuration(session?.startedAt, session?.endedAt);
    const total = computeSessionTotalLifted({
      sets: sets ?? [],
      sessionAt: Number(session?.endedAt ?? session?.startedAt),
      trackById,
      exerciseById,
      bodyMetrics: bodyMetrics ?? [],
    });
    const activity = summarizeSessionActivityMetrics({
      sets: sets ?? [],
      trackById,
      exerciseById,
    });
    if (canonical && session) {
      activity.distanceLabel = formatDistanceLabel(session.cardioMetrics?.distance, session.cardioMetrics?.distanceUnit) || undefined;
      activity.durationLabel = formatDurationShortFromSeconds(reportedDuration) || undefined;
    }

    const prs = safeParsePrsCount(session?.prsJson);
    return { dur, total, prs, activity };
  }, [session?.startedAt, session?.endedAt, session?.prsJson, session?.cardioEvidence, session?.cardioMetrics, sets, trackById, exerciseById, bodyMetrics]);

  const currentTrackId = useMemo(() => {
    if (!renderTrackIds.length) return null;

    for (const trackId of renderTrackIds) {
      const workingSets = (rawSetsByTrackId.get(String(trackId)) ?? []).filter(
        (s) => (((s.setType as any) ?? "working") as string) === "working"
      );
      if (!workingSets.length) return String(trackId);
      if (workingSets.some((s) => !s.completedAt)) return String(trackId);
    }

    return String(renderTrackIds[renderTrackIds.length - 1] ?? "");
  }, [renderTrackIds, rawSetsByTrackId]);

  const currentTrack = useMemo(() => {
    if (!currentTrackId) return null;
    return trackById.get(currentTrackId) ?? null;
  }, [currentTrackId, trackById]);

  const currentTrackItem = useMemo(() => {
    if (!currentTrackId) return null;
    return (
      plannedItems.find((item) => item.trackId === currentTrackId) ??
      ({
        id: `adhoc-${currentTrackId}`,
        trackId: currentTrackId,
        orderIndex: 9999,
      } as any)
    );
  }, [currentTrackId, plannedItems]);

  useEffect(() => {
    let alive = true;

    (async () => {
      if (!currentTrack) {
        if (!alive) return;
        setCurrentTrackRecentBest(null);
        setCurrentTrackRecommendation(null);
        return;
      }

      if (!isStrengthTrackType(currentTrack.trackType)) {
        const conservativeRecommendation = getNextWorkingRecommendation({
          trackId: currentTrack.id,
          trackType: currentTrack.trackType,
          trackingMode: currentTrack.trackingMode,
          recentSets: [],
          repMin: (currentTrackItem as any)?.repMinOverride ?? currentTrack.repMin,
          repMax: (currentTrackItem as any)?.repMaxOverride ?? currentTrack.repMax,
          weightJump: (currentTrack as any).weightJumpDefault,
          rirTargetMin: currentTrack.rirTargetMin,
        });

        if (!alive) return;
        setCurrentTrackRecentBest(null);
        setCurrentTrackRecommendation(conservativeRecommendation);
        return;
      }

      const best = await getBestSessionLastNDays(currentTrack.id, 5, sessionId);
      const recommendation = getNextWorkingRecommendation({
        trackId: currentTrack.id,
        trackType: currentTrack.trackType,
        trackingMode: currentTrack.trackingMode,
        recentSets:
          best && typeof best.bestWeight === "number" && typeof best.bestReps === "number"
            ? [
                {
                  weight: best.bestWeight,
                  reps: best.bestReps,
                  completed: true,
                  timestamp: best.endedAt ?? Date.now(),
                },
              ]
            : [],
        repMin: (currentTrackItem as any)?.repMinOverride ?? currentTrack.repMin,
        repMax: (currentTrackItem as any)?.repMaxOverride ?? currentTrack.repMax,
        weightJump: (currentTrack as any).weightJumpDefault,
        rirTargetMin: currentTrack.rirTargetMin,
      });

      if (!alive) return;
      setCurrentTrackRecentBest(best ?? null);
      setCurrentTrackRecommendation(recommendation);
    })();

    return () => {
      alive = false;
    };
  }, [currentTrack, currentTrackItem]);

  async function onCopySessionSnapshot() {
    if (!session) return;
    const totalExercises = renderTrackIds.length;
    const completedExercises = renderTrackIds.filter((trackId) =>
      (rawSetsByTrackId.get(String(trackId)) ?? []).some((se) => !!se.completedAt)
    ).length;

    const trackSummaries = renderTrackIds.flatMap((trackId) => {
      const track = trackById.get(String(trackId));
      if (!track) return [];

      const completedSets = (rawSetsByTrackId.get(String(trackId)) ?? [])
        .map((se) =>
          formatCompletedSetForSessionSnapshot(
            se,
            track,
            track.trackingMode === "timeSeconds" ? "time" : "reps"
          )
        )
        .filter((line): line is string => !!line);

      return [
        {
          displayName: track.displayName,
          trackType: track.trackType,
          trackingMode: track.trackingMode,
          completedSets,
        },
      ];
    });

    const evidence = canonicalCardioEvidence(session);
    const txt = (evidence ? `Confirmed activity date: ${evidence.activityDate}\nCardio evidence: ${JSON.stringify(evidence)}\n\n` : '') + buildSessionSnapshotText({
      sessionLabel: session.templateName ?? "Ad-hoc",
      startedAt: evidence ? undefined : session.startedAt,
      sessionNotes: session.notes,
      totalExercises,
      completedExercises,
      currentTrack,
      currentRecentBest: currentTrackRecentBest,
      currentRecommendation: currentTrackRecommendation,
      trackSummaries,
    });

    const ok = await copyTextToClipboard(txt);
    if (!ok) {
      window.alert("Could not copy to clipboard in this browser.");
      return;
    }
    setSessionSnapshotCopied(true);
    window.setTimeout(() => setSessionSnapshotCopied(false), 1500);
  }

  /* ---------------------------------------------------------------------------
     Breadcrumb 2i — Guards
     --------------------------------------------------------------------------- */
  if (!sessionId) {
    return (
      <div className="card" data-testid="session-detail-missing">
        <p className="muted">Missing session id.</p>
        <button className="btn" onClick={backToHistory}>
          Back to history
        </button>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="card" data-testid="session-detail-loading">
        <p className="muted">Loading…</p>
        <button className="btn" onClick={backToHistory}>
          Back to history
        </button>
      </div>
    );
  }

  const title = session.templateName ?? "Session";
  const evidence = canonicalCardioEvidence(session);
  const dateLine = evidence ? `${evidence.activityDate} · ${evidence.observedTimestamps?.start ? `Observed start ${evidence.observedTimestamps.start.value}` : 'Start not recorded'}` : fmtDayDate(session.startedAt);

  // Helpful debug counts (for import troubleshooting)
  const plannedCount = plannedItems.length;
  const setDrivenCount = setDrivenTrackIds.length;
  const renderCount = renderTrackIds.length;

  return (
    <div className="grid" data-testid="session-detail">
      {/* --------------------------------------------------------------------
         Breadcrumb 3 — Sticky header + actions + warmup toggle
         -------------------------------------------------------------------- */}
      <div
        className="card session-detail-summary"
        data-testid="session-summary"
      >
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
          <div>
            <h2 style={{ margin: 0 }} data-testid="session-title">
              {title}
            </h2>
            <div className="muted" style={{ marginTop: 4 }} data-testid="session-date">
              {dateLine}
            </div>
            {plannedAssociation && <p data-testid="session-planned-association">Mesocycle: {plannedAssociation.plan?.name ?? "unknown plan"} · Week {plannedAssociation.occurrence.weekNumber} · {plannedAssociation.definition?.name ?? "planned workout"} · revision {plannedAssociation.revision?.revisionNumber ?? "unknown"}. {session.plannedAssociationMode === "selected_after_completion" ? "Selected after completion for retrospective comparison; no prescription was frozen before execution." : "Planned prescription was frozen when the workout started."}</p>}

            {/* Stats row */}
            <div
              style={{
                display: "flex",
                gap: 14,
                flexWrap: "wrap",
                marginTop: 10,
              }}
              data-testid="session-stats"
            >
              <span className="muted" data-testid="session-duration">
                ⏱ {summary.dur}
              </span>
              <span
                className="muted"
                data-testid={
                  summary.activity.distanceLabel || summary.activity.durationLabel
                    ? "session-activity-metric"
                    : "session-total-lifted"
                }
              >
                {summary.activity.distanceLabel
                  ? `Distance ${summary.activity.distanceLabel}`
                  : summary.activity.durationLabel
                    ? `Time ${summary.activity.durationLabel}`
                    : evidence ? 'Measurements unavailable' : `🏋️ ${fmtTotal(summary.total)} lb`}
              </span>
              <span className="muted" data-testid="session-prs">
                🏆 {summary.prs} PR{summary.prs === 1 ? "" : "s"}
              </span>
            </div>

            {/* Import/debug line (quiet but useful) */}
            <details className="muted" style={{ marginTop: 8, fontSize: 12, opacity: 0.8 }}><summary>Session diagnostics</summary>
              Render sources: planned={plannedCount} • setTracks={setDrivenCount} • showing={renderCount}
            </details>
          </div>

          {/* Actions + calm warmups toggle */}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <button className="btn" onClick={backToHistory} data-testid="back-to-history">
              Back to history
            </button>
            <button className="btn" onClick={() => nav(`/gym/${sessionId}`)} data-testid="open-gym-mode">
              Open in Gym Mode
            </button>
            <button className="btn" onClick={onCopySessionSnapshot} data-testid="copy-session-snapshot">
              {sessionSnapshotCopied ? "Copied" : "Copy Session Snapshot"}
            </button>

            <button
              className="btn small"
              type="button"
              onClick={() => setShowWarmups((v) => !v)}
              aria-pressed={showWarmups}
              data-testid="toggle-warmups"
              style={{
                opacity: 0.72,
                borderRadius: 999,
                paddingLeft: 12,
                paddingRight: 12,
              }}
              title="Toggle warm-up visibility"
            >
              Warmups: {showWarmups ? "On" : "Off"}
            </button>
          </div>
        </div>

        <hr />
        <details className="session-cardio-details"><summary>Activity and cardio details</summary>
        <label htmlFor="session-activity-type">Activity Type</label>
        <select
          id="session-activity-type"
          className="input"
          value={session.activityType ?? ""}
          onChange={(e) => {
            void updateActivityType(e.target.value);
          }}
          data-testid="session-activity-type"
          style={{ marginBottom: 12 }}
        >
          <option value="">Not set</option>
          {CARDIO_ACTIVITY_TYPE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <label htmlFor="session-conditioning-intent">Cardio Intent</label>
        <select
          id="session-conditioning-intent"
          className="input"
          value={session.conditioningIntent ?? ""}
          onChange={(e) => {
            void updateConditioningIntent(e.target.value);
          }}
          data-testid="session-conditioning-intent"
          style={{ marginBottom: 12 }}
        >
          <option value="">Not set</option>
          {CARDIO_INTENT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <label htmlFor="session-cardio-format">Cardio Format</label>
        <select
          id="session-cardio-format"
          className="input"
          value={session.cardioFormat ?? ""}
          onChange={(e) => {
            void updateCardioFormat(e.target.value);
          }}
          data-testid="session-cardio-format"
          style={{ marginBottom: 12 }}
        >
          <option value="">Not set</option>
          {CARDIO_FORMAT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        </details>
        <label>Session notes</label>
        <div
          className="input"
          style={{
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            wordBreak: "break-word",
            minWidth: 0,
            overflowX: "hidden",
            overflowY: "visible",
            height: "auto",
            maxHeight: "none",
            display: showSessionNotesToggle && !notesExpanded ? "-webkit-box" : "block",
            WebkitBoxOrient: showSessionNotesToggle && !notesExpanded ? "vertical" : undefined,
            WebkitLineClamp: showSessionNotesToggle && !notesExpanded ? 4 : undefined,
          }}
          data-testid="session-notes"
        >
          {session.notes ?? <span className="muted">No notes.</span>}
        </div>
        {showSessionNotesToggle && (
          <div style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn secondary"
              onClick={() => setNotesExpanded((v) => !v)}
              style={{ padding: "6px 10px", fontSize: 13 }}
            >
              {notesExpanded ? "Show less" : "Show more"}
            </button>
          </div>
        )}
        {Number.isFinite(session.endedAt) ? <SessionEvidenceDiagnostics key={sessionId} sessionId={sessionId} /> : null}
      </div>

      {/* --------------------------------------------------------------------
         Breadcrumb 4 — Empty states
         -------------------------------------------------------------------- */}
      {renderTrackIds.length === 0 && (
        <div className="card" data-testid="session-no-exercises">
          <p className="muted">No exercises found for this session.</p>
          <p className="muted" style={{ marginTop: 6 }}>
            This usually means there are no sets yet AND no template/session items.
          </p>
        </div>
      )}

      {/* --------------------------------------------------------------------
         Breadcrumb 5 — Exercise cards (SET-DRIVEN)
         - We render tracks in renderTrackIds order (planned first, then set-driven extras).
         - Each track shows warmups (optional) + working (always).
         -------------------------------------------------------------------- */}
      {renderTrackIds.map((trackId) => {
        const track = trackById.get(trackId);
        if (!track) return null;

        const bucket = setsByTrack.get(track.id) ?? { warmup: [], working: [], drop: [], failure: [] };
        const workingRows = [...bucket.working, ...bucket.drop, ...bucket.failure];
        const exerciseMetricMode = (exerciseById.get(track.exerciseId) as any)?.metricMode as
          | "reps"
          | "distance"
          | "time"
          | undefined;
        const activitySummary =
          track.trackType === "conditioning"
            ? summarizeSessionActivityMetrics({
                sets: [...bucket.warmup, ...workingRows],
                trackById,
                exerciseById,
              })
            : null;
        const activityTimeLabel =
          activitySummary?.durationLabel || (activitySummary?.distanceLabel ? summary.dur : "");
        const activityDistanceLabel = activitySummary?.distanceLabel || "";
        const showActivityMetrics = !!activityTimeLabel || !!activityDistanceLabel;

        // Planned notes (if this track was in the plan)
        const planned = plannedItems.find((p) => p.trackId === track.id);

        // Flag: set-driven extra (not in plan)
        const isExtra = planned ? false : plannedItems.length > 0;

        return (
          <div key={track.id} className="card" data-testid={`exercise-card:${track.id}`}>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                <h3 style={{ marginTop: 0, marginBottom: 0 }} data-testid={`exercise-name:${track.id}`}>
                  {track.displayName}
                </h3>
                {isExtra && (
                  <span
                    className="muted"
                    style={{
                      fontSize: 12,
                      border: "1px solid var(--line)",
                      padding: "2px 8px",
                      borderRadius: 999,
                      opacity: 0.9,
                    }}
                    title="This exercise has sets, but it isn't in the template/session plan for this workout."
                  >
                    imported
                  </span>
                )}
              </div>

              <span className="muted" style={{ whiteSpace: "nowrap" }} data-testid={`exercise-mode:${track.id}`}>
                {track.trackType}
              </span>
            </div>

            {TECHNIQUE_RECORDING_ENABLED && <TrainingIntentControls sessionId={sessionId!} trackId={track.id} historical />}
            {planned?.notes && (
              <div className="muted" style={{ marginTop: 6 }} data-testid={`exercise-notes:${track.id}`}>
                {planned.notes}
              </div>
            )}

            {showActivityMetrics && (
              <div
                data-testid={`exercise-activity-metrics:${track.id}`}
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(120px, max-content))",
                  gap: 12,
                  marginTop: 10,
                }}
              >
                {activityTimeLabel ? (
                  <div data-testid={`exercise-activity-time:${track.id}`}>
                    <div className="muted" style={{ fontSize: 12, marginBottom: 2 }}>
                      Time
                    </div>
                    <div>{activityTimeLabel}</div>
                  </div>
                ) : null}
                {activityDistanceLabel ? (
                  <div data-testid={`exercise-activity-distance:${track.id}`}>
                    <div className="muted" style={{ fontSize: 12, marginBottom: 2 }}>
                      Distance
                    </div>
                    <div>{activityDistanceLabel}</div>
                  </div>
                ) : null}
              </div>
            )}

            <hr />

            {/* ================================================================
               Breadcrumb 6 — WHERE I RENDER SETS
               - Warmups: rendered only when showWarmups === true
               - Working: always rendered (working + drop + failure)
               ================================================================ */}
            <details open={TECHNIQUE_RECORDING_ENABLED && [...bucket.warmup, ...workingRows].some(s => s.trainingIntent) ? undefined : true} className={TECHNIQUE_RECORDING_ENABLED && [...bucket.warmup, ...workingRows].some(s => s.trainingIntent) ? 'structured-measurement-table' : 'legacy-measurement-table'}>
            <summary>Measurement table</summary>
            <div data-testid={`exercise-sets:${track.id}`}>
              {showWarmups && (
                <div
                  className="card"
                  data-testid={`warmup-block:${track.id}`}
                  style={{
                    marginBottom: 10,
                    padding: 12,
                  }}
                >
                  <div className="muted" style={{ marginBottom: 8 }}>
                    Warm-up
                  </div>
                  {bucket.warmup.length ? (
                    <ReadOnlySetTable
                      track={track}
                      exerciseName={String(exerciseById.get(track.exerciseId)?.name ?? "")}
                      exerciseMetricMode={exerciseMetricMode}
                      rows={bucket.warmup}
                      tableTestId={`warmup-table:${track.id}`}
                    />
                  ) : (
                    <p className="muted" style={{ margin: 0 }}>
                      No warm-up sets.
                    </p>
                  )}
                </div>
              )}

                            {workingRows.length ? (
	                      <ReadOnlySetTable
	                        track={track}
	                        exerciseName={String(exerciseById.get(track.exerciseId)?.name ?? "")}
	                        exerciseMetricMode={exerciseMetricMode}
	                        rows={workingRows}
	                        tableTestId={`working-table:${track.id}`}
	                      />
	                    ) : showWarmups && bucket.warmup.length ? (
	                      <p className="muted">Warm-up only.</p>
	                    ) : (
	                      <p className="muted">No logged sets.</p>
              )}
            </div>
            </details>
          </div>
        );
      })}

      {/* Breadcrumb 7 — Footer */}
      <div className="muted" style={{ marginBottom: 20, fontSize: 12 }}>
        {FILE_FOOTER} • v{PAGE_VERSION} • {BUILD_ID}
      </div>
    </div>
  );
}

/* =============================================================================
   Breadcrumb 8 — Component: ReadOnlySetTable
   Single place where row cells are rendered.
   ============================================================================= */

function ReadOnlySetTable({
  track,
  exerciseName,
  exerciseMetricMode,
  rows,
  tableTestId,
}: {
  track: Track;
  exerciseName: string;
  exerciseMetricMode?: "reps" | "distance" | "time";
  rows: SetEntry[];
  tableTestId?: string;
}) {
  const weightEntryContextName = [exerciseName, track.displayName].filter(Boolean).join(" ").trim();
  const mode = inferDisplayMode(track, rows, weightEntryContextName, exerciseMetricMode);
  const isMixedConditioningMetricTable =
    track.trackType === "conditioning" &&
    rows.some((row) => typeof (row as any).distance === "number" && Number.isFinite((row as any).distance) && (row as any).distance > 0) &&
    rows.some((row) => typeof row.seconds === "number" && Number.isFinite(row.seconds) && row.seconds > 0);

  const headers: string[] = (() => {
    if (isMixedConditioningMetricTable) return ["Metric"];

    switch (mode) {
      case "weightedReps":
        return ["Weight", "Reps", "RIR"];
      case "repsOnly":
        return ["Reps"];
      case "distance":
        return ["Distance"];
      case "timeSeconds":
        return ["Time"];
      case "breaths":
        return ["Breaths"];
      case "checkbox":
        return ["Done"];
      default:
        return ["Weight", "Reps", "RIR"];
    }
  })();

  function cellAlign(h: string) {
    if (h === "Weight" || h === "Reps" || h === "RIR" || h === "Time" || h === "Breaths" || h === "Distance") {
      return "right";
    }
    return "left";
  }

  function renderCells(se: SetEntry) {
    const badge = se.setType === "drop" ? "DROP" : se.setType === "failure" ? "FAIL" : undefined;

    if (isMixedConditioningMetricTable) {
      const distanceLabel = formatDistanceLabel(
        (se as any).distance,
        ((se as any).distanceUnit as string | undefined) ?? "m"
      );
      const timeLabel = formatDurationShortFromSeconds(se.seconds);

      if (distanceLabel || timeLabel) {
        return (
          <td style={{ textAlign: "right" }} data-testid={`set-activity-metric:${se.id}`}>
            {distanceLabel ? (
              <span data-testid={`set-distance:${se.id}`}>Distance {distanceLabel}</span>
            ) : null}
            {distanceLabel && timeLabel ? <span className="muted"> • </span> : null}
            {timeLabel ? <span data-testid={`set-seconds:${se.id}`}>Time {timeLabel}</span> : null}
          </td>
        );
      }
    }

    switch (mode) {
      case "weightedReps": {
        const hasLoggedWeight = typeof se.weight === "number" && Number.isFinite(se.weight);
        const w = hasLoggedWeight ? (se.weight === 0 ? "BW" : se.weight) : "BW";
        const r = se.reps !== undefined && se.reps !== null ? se.reps : "?";
        const rir = (se as any).rir !== undefined && (se as any).rir !== null ? (se as any).rir : "?";

        return (
          <>
            <td style={{ textAlign: "right" }} data-testid={`set-weight:${se.id}`}>
              {w}
            </td>
            <td style={{ textAlign: "right" }} data-testid={`set-reps:${se.id}`}>
              {r}
              {badge ? (
                <span
                  className="muted"
                  style={{
                    marginLeft: 8,
                    fontSize: 12,
                    border: "1px solid var(--line)",
                    padding: "2px 6px",
                    borderRadius: 999,
                    verticalAlign: "middle",
                  }}
                  data-testid={`set-badge:${se.id}`}
                >
                  {badge}
                </span>
              ) : null}
            </td>
            <td style={{ textAlign: "right" }} data-testid={`set-rir:${se.id}`}>
              {rir}
            </td>
          </>
        );
      }

      case "repsOnly":
        return (
          <td style={{ textAlign: "right" }} data-testid={`set-reps:${se.id}`}>
            {se.reps ?? "?"}
          </td>
        );

      case "distance":
        return (
          <td style={{ textAlign: "right" }} data-testid={`set-distance:${se.id}`}>
            {formatDistanceLabel((se as any).distance, ((se as any).distanceUnit as string | undefined) ?? "m") || "?"}
          </td>
        );

      case "timeSeconds":
        return (
          <td style={{ textAlign: "right" }} data-testid={`set-seconds:${se.id}`}>
            {formatDurationShortFromSeconds(se.seconds) || "?"}
          </td>
        );

      case "breaths":
        return (
          <td style={{ textAlign: "right" }} data-testid={`set-breaths:${se.id}`}>
            {se.reps ?? "?"}
          </td>
        );

      case "checkbox":
        return <td data-testid={`set-done:${se.id}`}>{(se.reps ?? 0) === 1 ? "Yes" : "No"}</td>;

      default:
        return (
          <>
            <td style={{ textAlign: "right" }}>
              {typeof se.weight === "number" && Number.isFinite(se.weight) && se.weight > 0 ? se.weight : "BW"}
            </td>
            <td style={{ textAlign: "right" }}>{se.reps !== undefined && se.reps !== null ? se.reps : "?"}</td>
            <td style={{ textAlign: "right" }}>
              {(se as any).rir !== undefined && (se as any).rir !== null ? (se as any).rir : "?"}
            </td>
          </>
        );
    }
  }

  return (
    <table className="table" style={{ width: "100%" }} data-testid={tableTestId ?? "set-table"}>
      <thead>
        <tr>
          {headers.map((h) => (
            <th key={h} style={{ textAlign: cellAlign(h) }}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((se) => (
          <tr
            key={se.id}
            data-testid={`set-row:${se.id}`}
            style={{
              borderTop: "1px solid var(--line)",
            }}
          >
            {renderCells(se)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

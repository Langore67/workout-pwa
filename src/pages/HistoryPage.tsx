// /src/pages/HistoryPage.tsx
/* ============================================================================
   HistoryPage.tsx — Session History (Strong-ish, compact rows)
   ----------------------------------------------------------------------------
   BUILD_ID: 2026-03-01-HIST-06

   Version history
   - 2026-02-23  HIST-03  ✅ Strong-like “…” menu pattern (both sections)
                         ✅ View details opens /session/:sessionId
                         ✅ One menu open at a time + outside click/ESC close
   - 2026-02-23  HIST-04  ✅ Tight compact row layout (mobile-first)
                         ✅ Title + Date on one line
                         ✅ Metrics line with icons (duration / total / PRs)
                         ✅ Move Done + “…” hard-right
                         ✅ Batch compute totals + PRs (no N+1 queries)
   - 2026-02-23  HIST-05  ✅ Standard “…” dropdown styling (dark menu, hover, danger)
                         ✅ FIX: clicking Done / menu no longer opens session details
   - 2026-03-01  HIST-06  ✅ Imported sessions w/o endedAt are NOT "In progress" forever
                         ✅ In-progress = endedAt missing AND last activity is recent
                         ✅ Optional duration estimate from set timestamps (when endedAt missing)
   ============================================================================ */

import React, { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { db, SetEntry, type Exercise, type Track, type BodyMetricEntry, type Session } from "../db";
import { ActionMenu as SharedActionMenu, MenuIcons, MenuItem } from "../components/ActionMenu";
import { safeParsePrsCount } from "../lib/safeParsePrsCount";
import { computeSessionTotalLifted } from "../lib/sessionTotalLifted";
import { summarizeSessionActivityMetrics, formatDistanceLabel } from "../lib/activityMetrics";
import { buildCardioWalkSummary } from "../lib/cardio/buildCardioWalkSummary";
import { canonicalCardioEvidence, reportedCardioDuration } from '../lib/cardio/cardioEvidence';
import { dispatchCoachDashboardRefresh } from "../lib/coachDashboardEvents";
import type { PRHit } from "../prs";
import {
  queryRecentSessionNoteEvidence,
  RECENT_SESSION_NOTES_DEFAULT_DAYS,
  type RecentSessionNoteEvidence,
} from "../domain/coaching/recentSessionNotes";
import {
  buildRecentNotesHandoff,
  getRecentNotesHandoffDays,
  RECENT_NOTES_HANDOFF_WINDOWS,
  type RecentNotesHandoffWindow,
} from "../domain/coaching/recentNotesHandoff";
import { copyTextToClipboard } from "../lib/clipboard/copyTextToClipboard";
import { compareHistoryActivities } from '../lib/activityImportPresentation';

/* =============================================================================
   Breadcrumb 0 — Types + helpers
   ============================================================================= */

type SessionRow = {
  id: string;
  templateName?: string;
  startedAt: number;
  endedAt?: number;
  prsJson?: string;
  cardioEvidence?: Session['cardioEvidence'];
  cardioMetrics?: Session['cardioMetrics'];
};

type HistorySessionKind = "workout" | "class" | "walk";
type HistoryFilterKey = "all" | "workouts" | "classes" | "walks";

type SessionActivityContext = {
  name: string;
  trackTypes: Set<Track["trackType"]>;
  trackNames: string[];
};

const HISTORY_FILTER_OPTIONS: ReadonlyArray<{ key: HistoryFilterKey; label: string }> = [
  { key: "all", label: "All" },
  { key: "workouts", label: "Workouts" },
  { key: "classes", label: "Classes" },
  { key: "walks", label: "Walks" },
];

const HISTORY_COMPLETED_BATCH_SIZE = 15;

const HISTORY_CLASS_NAME_PATTERNS = [
  "body balance",
  "body core",
  "bodycombat",
  "body combat",
  "bodypump",
  "body pump",
  "pilates",
  "yoga",
  "zumba",
  "spin class",
  "boxing class",
] as const;

const HISTORY_WORKOUT_NAME_PATTERNS = [
  "upper",
  "lower",
  "push",
  "pull",
  "legs",
  "hinge",
  "squat",
  "glutes",
  "chest",
  "back",
  "shoulders",
  "arms",
  "full body",
  "workout",
] as const;

function normalizeHistoryLabel(value?: string) {
  return String(value || "")
    .toLowerCase()
    .replace(/[-_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function includesAnyPattern(value: string, patterns: readonly string[]) {
  return patterns.some((pattern) => value.includes(pattern));
}

function classifyHistorySession(context: SessionActivityContext, isCardioWalk: boolean): HistorySessionKind {
  if (isCardioWalk) return "walk";

  const sessionName = normalizeHistoryLabel(context.name);

  if (sessionName && includesAnyPattern(sessionName, HISTORY_CLASS_NAME_PATTERNS)) {
    return "class";
  }

  if (
    context.trackTypes.has("strength") ||
    context.trackTypes.has("hypertrophy") ||
    context.trackTypes.has("technique")
  ) {
    return "workout";
  }

  if (sessionName && includesAnyPattern(sessionName, HISTORY_WORKOUT_NAME_PATTERNS)) {
    return "workout";
  }

  return "workout";
}

function sessionMatchesHistoryFilter(kind: HistorySessionKind, filter: HistoryFilterKey) {
  if (filter === "all") return true;
  if (filter === "workouts") return kind === "workout";
  if (filter === "classes") return kind === "class";
  return kind === "walk";
}

function parseHistoryFilterKey(value: string | null): HistoryFilterKey {
  if (value === "workouts" || value === "classes" || value === "walks") return value;
  return "all";
}

function parseSessionPrHits(prsJson?: string): PRHit[] {
  if (!prsJson) return [];
  try {
    const parsed = JSON.parse(prsJson);
    return Array.isArray(parsed) ? (parsed as PRHit[]) : [];
  } catch {
    return [];
  }
}

function formatPrBestSet(hit: PRHit): string {
  const preferred =
    hit.weight ??
    hit.volume ??
    hit.e1rm;

  if (!preferred) return "";
  return `${Math.round(preferred.weight)} x ${Math.round(preferred.reps)}`;
}

function MetaSeparator() {
  return (
    <span aria-hidden="true" style={{ whiteSpace: "nowrap", padding: "0 4px" }}>
      {"\u00b7"}
    </span>
  );
}

function fmtDayShort(ms: number) {
  try {
    const d = new Date(ms);
    return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }); // "Mon, Feb 23"
  } catch {
    return "—";
  }
}

function formatHistoryMonthLabel(ms: number) {
  try {
    return new Date(ms).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  } catch {
    return "Unknown";
  }
}

function formatDurationShortFromMs(ms: number) {
  const mins = Math.max(0, Math.round(ms / 60000));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (m <= 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function formatDurationShort(startedAt: number, endedAt?: number) {
  if (!endedAt || !Number.isFinite(endedAt)) return "—";
  const ms = Math.max(0, endedAt - startedAt);
  return formatDurationShortFromMs(ms);
}

function fmtTotal(n: number) {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 10000) return `${Math.round(n / 1000)}k`;
  return `${Math.round(n)}`;
}

function hasMeaningfulHistorySetData(se: SetEntry) {
  return (
    (typeof se.weight === "number" && Number.isFinite(se.weight)) ||
    (typeof se.reps === "number" && se.reps > 0) ||
    (typeof se.seconds === "number" && se.seconds > 0) ||
    (typeof (se as any).distance === "number" && (se as any).distance > 0) ||
    (typeof se.completedAt === "number" && Number.isFinite(se.completedAt) && se.completedAt > 0)
  );
}

function formatRecentNoteSetContext(note: RecentSessionNoteEvidence) {
  const context = note.setContext;
  if (!context) return "";
  const typeLabel = context.setType ? `${context.setType === "working" ? "Work" : context.setType[0].toUpperCase() + context.setType.slice(1)} set` : "Set";
  const ordinal = context.setNumber ? ` ${context.setNumber}` : "";
  const performance =
    typeof context.weight === "number" && typeof context.reps === "number"
      ? `${context.weight === 0 ? "BW" : context.weight} x ${context.reps}`
      : typeof context.reps === "number"
        ? `${context.reps} reps`
        : typeof context.seconds === "number"
          ? `${context.seconds}s`
          : typeof context.distance === "number"
            ? `${context.distance}${context.distanceUnit ?? "m"}`
            : "";
  const rir = typeof context.rir === "number" ? `@${context.rir}` : "";
  return [note.exerciseName, `${typeLabel}${ordinal}`, [performance, rir].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(" · ");
}

/* =============================================================================
   Breadcrumb 2 — Page component
   ============================================================================= */

export default function HistoryPage() {
  const nav = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeFilter = parseHistoryFilterKey(searchParams.get("kind"));
  const [expandedPrSessionIds, setExpandedPrSessionIds] = useState<string[]>([]);
  const [visibleCompletedCount, setVisibleCompletedCount] = useState(HISTORY_COMPLETED_BATCH_SIZE);
  const [recentNotesExpanded, setRecentNotesExpanded] = useState(false);
  const [handoffWindow, setHandoffWindow] = useState<RecentNotesHandoffWindow>("21d");
  const [handoffStatus, setHandoffStatus] = useState("");
  const [handoffBusy, setHandoffBusy] = useState(false);

  const sessions = useLiveQuery(async () => {
    const all = (await db.sessions.toArray()) as any[];
    all.sort(compareHistoryActivities);
    return all as SessionRow[];
  }, []);

  // Batch-load sets once, compute totals per session.
  const setsAll = useLiveQuery(async () => {
    return (await db.sets.toArray()) as SetEntry[];
  }, []);

  const tracks = useLiveQuery(async () => {
    return (await db.tracks.toArray()) as Track[];
  }, []);

  const exercises = useLiveQuery(async () => {
    const ids = Array.from(new Set((tracks ?? []).map((t) => t.exerciseId).filter(Boolean)));
    if (!ids.length) return [] as Exercise[];
    const arr = await db.exercises.bulkGet(ids);
    return arr.filter(Boolean) as Exercise[];
  }, [tracks?.map((t) => t.exerciseId).join("|") ?? ""]);

  const bodyMetrics = useLiveQuery(async () => {
    const table = (db as any).bodyMetrics;
    if (!table || typeof table.toArray !== "function") return [] as BodyMetricEntry[];
    return (await table.toArray()) as BodyMetricEntry[];
  }, []);

  const recentNotes = useLiveQuery(
    () => queryRecentSessionNoteEvidence({ days: RECENT_SESSION_NOTES_DEFAULT_DAYS }),
    []
  );

  const handoffNotes = useLiveQuery(
    () => queryRecentSessionNoteEvidence({ days: getRecentNotesHandoffDays(handoffWindow) }),
    [handoffWindow]
  );

  const recentNoteGroups = useMemo(() => {
    const groups: Array<{ sessionId: string; sessionName: string; occurredAt: number; notes: RecentSessionNoteEvidence[] }> = [];
    const bySession = new Map<string, (typeof groups)[number]>();
    for (const note of recentNotes ?? []) {
      let group = bySession.get(note.sessionId);
      if (!group) {
        group = { sessionId: note.sessionId, sessionName: note.sessionName, occurredAt: note.occurredAt, notes: [] };
        bySession.set(note.sessionId, group);
        groups.push(group);
      }
      group.notes.push(note);
    }
    return groups;
  }, [recentNotes]);

  const handoffSessionCount = useMemo(
    () => new Set((handoffNotes ?? []).map((note) => note.sessionId)).size,
    [handoffNotes]
  );

  function createHandoff() {
    return buildRecentNotesHandoff(handoffNotes ?? [], {
      window: handoffWindow,
      generatedAt: Date.now(),
    });
  }

  async function copyRecentNotesHandoff() {
    if (!handoffNotes?.length || handoffBusy) return;
    setHandoffBusy(true);
    setHandoffStatus("");
    const handoff = createHandoff();
    const result = await copyTextToClipboard(handoff.markdown);
    if (result.ok) {
      setHandoffStatus(`Copied ${handoff.noteCount} notes from ${handoff.sessionCount} sessions.`);
    } else {
      setHandoffStatus("Could not copy the handoff. Use Download .md instead.");
    }
    setHandoffBusy(false);
  }

  function downloadRecentNotesHandoff() {
    if (!handoffNotes?.length || handoffBusy) return;
    const handoff = createHandoff();
    const url = URL.createObjectURL(new Blob([handoff.markdown], { type: "text/markdown;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = handoff.filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setHandoffStatus(`Downloaded ${handoff.noteCount} notes from ${handoff.sessionCount} sessions.`);
  }

  const trackById = useMemo(() => {
    return new Map((tracks ?? []).map((track) => [track.id, track]));
  }, [tracks]);

  const exerciseById = useMemo(() => {
    return new Map((exercises ?? []).map((exercise) => [exercise.id, exercise]));
  }, [exercises]);

  const totalsBySession = useMemo(() => {
    const sessionById = new Map((sessions ?? []).map((s) => [s.id, s]));
    const trackById = new Map((tracks ?? []).map((t) => [t.id, t]));
    const exerciseById = new Map((exercises ?? []).map((e) => [e.id, e]));
    const groupedSets = new Map<string, SetEntry[]>();

    for (const se of setsAll ?? []) {
      if (!se?.sessionId) continue;
      const bucket = groupedSets.get(se.sessionId) ?? [];
      bucket.push(se);
      groupedSets.set(se.sessionId, bucket);
    }

    const map = new Map<string, number>();

    for (const [sessionId, sessionSets] of groupedSets) {
      const session = sessionById.get(sessionId);
      if (!session) continue;
      const sessionAt = Number(session.endedAt ?? session.startedAt);
      map.set(
        sessionId,
        computeSessionTotalLifted({
          sets: sessionSets,
          sessionAt,
          trackById,
          exerciseById,
          bodyMetrics: bodyMetrics ?? [],
        })
      );
    }

    return map;
  }, [setsAll, sessions, tracks, exercises, bodyMetrics]);

  const activityMetricsBySession = useMemo(() => {
    const groupedSets = new Map<string, SetEntry[]>();
    for (const se of setsAll ?? []) {
      if (!se?.sessionId) continue;
      const bucket = groupedSets.get(se.sessionId) ?? [];
      bucket.push(se);
      groupedSets.set(se.sessionId, bucket);
    }

    const map = new Map<string, ReturnType<typeof summarizeSessionActivityMetrics>>();
    for (const [sessionId, sessionSets] of groupedSets) {
      map.set(
        sessionId,
        summarizeSessionActivityMetrics({
          sets: sessionSets,
          trackById,
          exerciseById,
        })
      );
    }
    return map;
  }, [setsAll, trackById, exerciseById]);

  const hasMeaningfulSetDataBySession = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const se of setsAll ?? []) {
      if (!se?.sessionId) continue;
      if (!hasMeaningfulHistorySetData(se)) continue;
      map.set(se.sessionId, true);
    }
    return map;
  }, [setsAll]);

  const historySessionKindById = useMemo(() => {
    const cardioWalkSessionIds = new Set(
      buildCardioWalkSummary({
        sessions: (sessions ?? []) as Session[],
        sets: setsAll ?? [],
        tracks: tracks ?? [],
        exercises: exercises ?? [],
        recentLimit: 0,
      }).normalizedWalks.map((walk) => walk.sessionId)
    );
    const contextBySession = new Map<string, SessionActivityContext>();

    for (const session of sessions ?? []) {
      contextBySession.set(session.id, {
        name: session.templateName ?? "",
        trackTypes: new Set<Track["trackType"]>(),
        trackNames: [],
      });
    }

    for (const se of setsAll ?? []) {
      if (!se?.sessionId || !se.trackId) continue;
      const context = contextBySession.get(se.sessionId);
      const track = trackById.get(se.trackId);
      if (!context || !track) continue;

      context.trackTypes.add(track.trackType);

      const trackName = normalizeHistoryLabel(track.displayName);
      if (trackName && !context.trackNames.includes(trackName)) {
        context.trackNames.push(trackName);
      }

      const exercise = exerciseById.get(track.exerciseId);
      const exerciseName = normalizeHistoryLabel(exercise?.name);
      if (exerciseName && !context.trackNames.includes(exerciseName)) {
        context.trackNames.push(exerciseName);
      }
    }

    const kindById = new Map<string, HistorySessionKind>();
    for (const session of sessions ?? []) {
      const context =
        contextBySession.get(session.id) ??
        ({
          name: session.templateName ?? "",
          trackTypes: new Set<Track["trackType"]>(),
          trackNames: [],
        } satisfies SessionActivityContext);
      kindById.set(session.id, classifyHistorySession(context, cardioWalkSessionIds.has(session.id)));
    }

    return kindById;
  }, [sessions, setsAll, trackById, exerciseById]);

  /* =============================================================================
     Breadcrumb 2b — Import-tolerant completion + duration estimate
     - If endedAt exists => completed (normal)
     - If endedAt missing:
         - Consider "in progress" ONLY if last activity is recent (default 18h)
         - Otherwise treat as completed (import-safe)
     - Duration:
         - endedAt present => real duration
         - else if has sets => estimate from first..last set timestamps (createdAt/completedAt)
   ============================================================================= */

  const lastActivityBySession = useMemo(() => {
    const map = new Map<string, { first?: number; last?: number; count: number }>();
    for (const se of setsAll ?? []) {
      const sid = (se as any)?.sessionId;
      if (!sid) continue;

      const t = Number((se as any)?.completedAt ?? (se as any)?.createdAt);
      if (!Number.isFinite(t) || t <= 0) continue;

      const cur = map.get(sid) ?? { first: undefined, last: undefined, count: 0 };
      cur.count += 1;
      cur.first = cur.first == null ? t : Math.min(cur.first, t);
      cur.last = cur.last == null ? t : Math.max(cur.last, t);
      map.set(sid, cur);
    }
    return map;
  }, [setsAll]);

  const IN_PROGRESS_RECENT_MS = 18 * 60 * 60 * 1000; // 18h: safe for gym reality + imports

  function isSessionInProgress(s: SessionRow): boolean {
    if (canonicalCardioEvidence(s)) return false;
    // If endedAt is set and valid => not in progress
    const endedAt = Number((s as any)?.endedAt);
    if (Number.isFinite(endedAt) && endedAt > 0) return false;

    // If endedAt missing:
    // If there's no activity at all, treat as in progress (true "shell" session)
    const act = lastActivityBySession.get(s.id);
    if (!act || !act.last || !Number.isFinite(act.last)) return true;

    // Activity exists: in progress only if recent; otherwise it's an imported/old session.
    const age = Date.now() - act.last;
    return age >= 0 && age <= IN_PROGRESS_RECENT_MS;
  }

  function getSessionDurationLabel(s: SessionRow, showInProgress: boolean): string {
    if (canonicalCardioEvidence(s)) {
      const duration = reportedCardioDuration(s);
      return duration === undefined ? '—' : formatDurationShortFromMs(duration * 1000);
    }
    if (showInProgress) return "—";

    // Prefer real endedAt
    const endedAt = Number((s as any)?.endedAt);
    if (Number.isFinite(endedAt) && endedAt > 0) return formatDurationShort(s.startedAt, endedAt);

    // Estimate from set activity
    const act = lastActivityBySession.get(s.id);
    if (!act?.first || !act?.last) return "—";

    const ms = Math.max(0, act.last - act.first);
    // If there's almost no spread, avoid lying
    if (ms < 2 * 60 * 1000) return "—"; // <2 min
    // Clamp to sane bounds
    const clamped = Math.min(ms, 4 * 60 * 60 * 1000); // <=4h
    return formatDurationShortFromMs(clamped);
  }

  const { inProgress, completed } = useMemo(() => {
    const all = (sessions ?? []).filter((s) => {
      const endedAt = Number((s as any)?.endedAt);
      if (Number.isFinite(endedAt) && endedAt > 0) return true;
      if ((s.templateName ?? "").trim() !== "Ad-hoc") return true;
      return !!hasMeaningfulSetDataBySession.get(s.id);
    });
    const filtered = all.filter((session) => {
      const kind = historySessionKindById.get(session.id) ?? "workout";
      return sessionMatchesHistoryFilter(kind, activeFilter);
    });
    const inProgress = filtered.filter((s) => isSessionInProgress(s));
    const completed = filtered.filter((s) => !isSessionInProgress(s));
    return { inProgress, completed };
  }, [sessions, lastActivityBySession, hasMeaningfulSetDataBySession, historySessionKindById, activeFilter]);

  useEffect(() => {
    setVisibleCompletedCount(HISTORY_COMPLETED_BATCH_SIZE);
  }, [activeFilter]);

  const visibleCompleted = useMemo(() => {
    return completed.slice(0, visibleCompletedCount);
  }, [completed, visibleCompletedCount]);

  const remainingCompletedCount = Math.max(0, completed.length - visibleCompleted.length);
  const groupedVisibleCompleted = useMemo(() => {
    const groups: Array<{ key: string; label: string; sessions: SessionRow[] }> = [];
    const byKey = new Map<string, { key: string; label: string; sessions: SessionRow[] }>();

    for (const session of visibleCompleted) {
      const key = formatHistoryMonthLabel(canonicalCardioEvidence(session) ? new Date(session.cardioEvidence!.activityDate + 'T12:00:00').getTime() : session.startedAt);
      const existing = byKey.get(key);
      if (existing) {
        existing.sessions.push(session);
        continue;
      }
      const group = { key, label: key, sessions: [session] };
      byKey.set(key, group);
      groups.push(group);
    }

    return groups;
  }, [visibleCompleted]);

  async function deleteSessionCascade(sessionId: string) {
    const ok = window.confirm("Delete this session? This cannot be undone.");
    if (!ok) return;

    const anyDb = db as any;
    const sessionItemsTable = anyDb.sessionItems;
    const prsTable = anyDb.prs;

    const tables: any[] = [db.sessions, db.sets];
    if (sessionItemsTable) tables.push(sessionItemsTable);
    if (prsTable) tables.push(prsTable);

    await db.transaction("rw", ...tables, async () => {
      await db.sets.where("sessionId").equals(sessionId).delete();
      if (sessionItemsTable) await sessionItemsTable.where("sessionId").equals(sessionId).delete();
      if (prsTable) await prsTable.where("sessionId").equals(sessionId).delete();
      await db.sessions.delete(sessionId);
    });

    dispatchCoachDashboardRefresh("session:delete");
  }

  function openSessionDetails(sessionId: string) {
    nav(`/session/${sessionId}`, {
      state: { returnTo: `${location.pathname}${location.search}` },
    });
  }

  function setActiveFilter(nextFilter: HistoryFilterKey) {
    const next = new URLSearchParams(searchParams);
    next.set("kind", nextFilter);
    setSearchParams(next);
  }

  function resumeSession(sessionId: string) {
    nav(`/gym/${sessionId}`);
  }

  function togglePrDetails(sessionId: string) {
    setExpandedPrSessionIds((current) =>
      current.includes(sessionId) ? current.filter((id) => id !== sessionId) : [...current, sessionId]
    );
  }

  // one menu open at a time

  /* =============================================================================
     Breadcrumb 3 — Compact row layout
     ============================================================================= */

  function RowMeta({ s, showInProgress }: { s: SessionRow; showInProgress: boolean }) {
    const date = canonicalCardioEvidence(s)?.activityDate ?? fmtDayShort(s.startedAt);
    const dur = getSessionDurationLabel(s, showInProgress);
    const total = totalsBySession.get(s.id) ?? 0;
    const activityMetrics = activityMetricsBySession.get(s.id);
    const canonical = canonicalCardioEvidence(s);
    const activityPart = canonical ? formatDistanceLabel(s.cardioMetrics?.distance, s.cardioMetrics?.distanceUnit) || null : activityMetrics?.distanceLabel
      ? activityMetrics.distanceLabel
      : !showInProgress && activityMetrics?.durationLabel && activityMetrics.durationLabel !== dur
        ? activityMetrics.durationLabel
        : null;
    const prHits = parseSessionPrHits(s.prsJson);
    const prs = prHits.length || safeParsePrsCount(s.prsJson);
    const hasPrDetails = prHits.length > 0;
    const prsExpanded = expandedPrSessionIds.includes(s.id);
    const metaParts = [
      date,
      !showInProgress && dur !== "—" ? dur : null,
      activityPart ?? (canonical ? (reportedCardioDuration(s) === undefined ? 'Measurements unavailable' : null) : `${fmtTotal(total)} lb`),
    ].filter((value): value is string => !!value);

    return (
      <div style={{ minWidth: 0, flex: "1 1 auto" }}>
        {/* Line 1: Title */}
        <div style={{ display: "flex", minWidth: 0, maxWidth: "100%" }}>
          <div
            className="card-title"
            data-testid={`history-template:${s.id}`}
            style={{
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              minWidth: 0,
              flex: "1 1 180px",
            }}
          >
            {s.templateName ?? "Ad-hoc"}
          </div>

        </div>

        {/* Line 2: Metadata */}
        <div
          className="muted"
          style={{
            marginTop: 4,
            display: "flex",
            gap: 0,
            alignItems: "center",
            flexWrap: "wrap",
            fontSize: 13,
            minWidth: 0,
          }}
          data-testid={`history-metrics:${s.id}`}
        >
          {metaParts.map((part, index) => {
            const testId =
              index === 0
                ? `history-date:${s.id}`
                : part === dur
                  ? `history-duration:${s.id}`
                  : part.includes("lb")
                    ? `history-total:${s.id}`
                    : undefined;

            return (
              <span key={`${s.id}-${part}-${index}`} data-testid={testId} style={{ whiteSpace: "nowrap" }}>
                {index > 0 ? <MetaSeparator /> : null}
                {part}
              </span>
            );
          })}
          {metaParts.length > 0 ? <MetaSeparator /> : null}
          {hasPrDetails ? (
            <button
              type="button"
              className="muted"
              data-testid={`history-prs-toggle:${s.id}`}
              aria-expanded={prsExpanded}
              onClick={(e) => {
                e.stopPropagation();
                togglePrDetails(s.id);
              }}
              style={{
                border: "none",
                background: "transparent",
                padding: 0,
                margin: 0,
                cursor: "pointer",
                fontSize: 13,
                color: "inherit",
                textDecoration: "underline",
                textUnderlineOffset: 2,
                whiteSpace: "nowrap",
              }}
            >
              {prs} PR{prs === 1 ? "" : "s"}
            </button>
          ) : (
            <span data-testid={`history-prs:${s.id}`} style={{ whiteSpace: "nowrap" }}>
              {prs} PR{prs === 1 ? "" : "s"}
            </span>
          )}
        </div>
        {hasPrDetails && prsExpanded ? (
          <div
            data-testid={`history-prs-panel:${s.id}`}
            style={{
              marginTop: 7,
              paddingTop: 7,
              borderTop: "1px solid var(--line)",
              minWidth: 0,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="muted"
              style={{ fontSize: 11, letterSpacing: "0.03em", marginBottom: 3 }}
            >
              PRs
            </div>
            <div style={{ display: "grid", gap: 3 }} data-testid={`history-prs-list:${s.id}`}>
              {prHits.map((hit) => (
                <div
                  key={`${s.id}-${hit.trackId}`}
                  style={{
                    minWidth: 0,
                    display: "grid",
                    gridTemplateColumns: "minmax(0, 1fr) auto",
                    alignItems: "baseline",
                    columnGap: 8,
                    lineHeight: 1.3,
                    fontSize: 13,
                  }}
                >
                  <span
                    title={hit.trackName}
                    style={{
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      fontWeight: 500,
                    }}
                  >
                    {hit.trackName}
                  </span>
                  <span className="muted" style={{ whiteSpace: "nowrap" }}>
                    {formatPrBestSet(hit)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="card" data-testid="history-page">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <h2 data-testid="history-title" style={{ margin: 0 }}>
          History
        </h2>
      </div>

      <p className="muted">Review past workouts and conditioning sessions. Resume anything still in progress.</p>
      <div
        className="row"
        style={{ gap: 8, flexWrap: "wrap", marginTop: 10, marginBottom: 2 }}
        data-testid="history-filters"
      >
        {HISTORY_FILTER_OPTIONS.map((option) => {
          const selected = activeFilter === option.key;
          return (
            <button
              key={option.key}
              type="button"
              className="badge"
              data-testid={`history-filter:${option.key}`}
              aria-pressed={selected}
              onClick={() => setActiveFilter(option.key)}
              style={{
                cursor: "pointer",
                border: "none",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                minHeight: 28,
                padding: "4px 10px",
                background: selected ? "rgba(15,23,42,0.08)" : "#f3f4f6",
                color: selected ? "#0f172a" : "var(--muted)",
                boxShadow: selected ? "inset 0 0 0 1px rgba(15,23,42,0.12)" : "none",
                opacity: 1,
              }}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      <hr />

      <div className="card" data-testid="recent-notes" style={{ marginBottom: 14 }}>
        <button
          type="button"
          className="row recent-notes-toggle"
          data-testid="recent-notes-toggle"
          aria-expanded={recentNotesExpanded}
          aria-controls="recent-notes-panel"
          onClick={() => setRecentNotesExpanded((expanded) => !expanded)}
          style={{
            width: "100%",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            border: 0,
            borderRadius: 6,
            padding: 0,
            background: "transparent",
            color: "inherit",
            textAlign: "left",
            cursor: "pointer",
          }}
        >
          <span className="row" style={{ gap: 9, alignItems: "center", minWidth: 0 }}>
            <h3 style={{ margin: 0 }}>Recent Notes</h3>
            {recentNotes !== undefined ? <span className="badge" data-testid="recent-notes-count">{recentNotes.length}</span> : null}
            <span className="muted" data-testid="recent-notes-window" style={{ fontSize: 12 }}>
              Last {RECENT_SESSION_NOTES_DEFAULT_DAYS} days
            </span>
          </span>
          <span aria-hidden="true" data-testid="recent-notes-chevron" data-expanded={recentNotesExpanded} style={{ fontSize: 19, lineHeight: 1, flex: "0 0 auto" }}>
            {recentNotesExpanded ? "⌄" : "›"}
          </span>
        </button>

        <div
          id="recent-notes-panel"
          data-testid="recent-notes-panel"
          hidden={!recentNotesExpanded}
          style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--line)" }}
        >
        <div data-testid="recent-notes-handoff">
          <div className="muted" style={{ fontSize: 12, fontWeight: 700, marginBottom: 7 }}>Handoff window</div>
          <div className="row" role="group" aria-label="Recent notes handoff window" style={{ gap: 6 }}>
            {RECENT_NOTES_HANDOFF_WINDOWS.map((option) => {
              const selected = option.value === handoffWindow;
              return (
                <button
                  key={option.value}
                  type="button"
                  className="btn small"
                  data-testid={`recent-notes-handoff-window:${option.value}`}
                  aria-pressed={selected}
                  onClick={() => {
                    setHandoffWindow(option.value);
                    setHandoffStatus("");
                  }}
                  style={{
                    background: selected ? "rgba(15,23,42,0.08)" : undefined,
                    boxShadow: selected ? "inset 0 0 0 1px rgba(15,23,42,0.12)" : undefined,
                  }}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          <div className="muted" data-testid="recent-notes-handoff-counts" style={{ marginTop: 8, fontSize: 12 }}>
            {handoffNotes === undefined
              ? "Loading handoff evidence…"
              : `${handoffSessionCount} ${handoffSessionCount === 1 ? "session" : "sessions"} · ${handoffNotes.length} ${handoffNotes.length === 1 ? "note" : "notes"}`}
          </div>
          <div className="row" style={{ gap: 8, marginTop: 9 }}>
            <button
              type="button"
              className="btn primary small"
              data-testid="copy-recent-notes-handoff"
              disabled={!handoffNotes?.length || handoffBusy}
              onClick={copyRecentNotesHandoff}
            >
              Copy for AI / OODA
            </button>
            <button
              type="button"
              className="btn small"
              data-testid="download-recent-notes-handoff"
              disabled={!handoffNotes?.length || handoffBusy}
              onClick={downloadRecentNotesHandoff}
            >
              Download .md
            </button>
          </div>
          {handoffNotes !== undefined && handoffNotes.length === 0 ? (
            <div className="muted" data-testid="recent-notes-handoff-empty" style={{ marginTop: 8, fontSize: 12 }}>
              No session or set notes are available for this handoff window.
            </div>
          ) : null}
          {handoffStatus ? (
            <div role="status" data-testid="recent-notes-handoff-status" style={{ marginTop: 8, fontSize: 12 }}>
              {handoffStatus}
            </div>
          ) : null}
        </div>

        {recentNotes === undefined ? (
          <div className="muted" data-testid="recent-notes-loading" style={{ marginTop: 12 }}>Loading…</div>
        ) : recentNoteGroups.length === 0 ? (
          <p className="muted" data-testid="recent-notes-empty" style={{ marginTop: 12, marginBottom: 0 }}>
            No session or set notes recorded in the last 21 days.
          </p>
        ) : (
          <div className="list" data-testid="recent-notes-list" style={{ marginTop: 12, display: "grid", gap: 10 }}>
            {recentNoteGroups.map((group) => (
              <div key={group.sessionId} className="card list-card" data-testid={`recent-notes-session:${group.sessionId}`} style={{ padding: 10 }}>
                <button
                  type="button"
                  data-testid={`recent-notes-link:${group.sessionId}`}
                  onClick={() => openSessionDetails(group.sessionId)}
                  style={{ border: 0, background: "transparent", padding: 0, cursor: "pointer", textAlign: "left", color: "inherit", font: "inherit" }}
                >
                  <span style={{ fontWeight: 600 }}>{fmtDayShort(group.occurredAt)} · {group.sessionName}</span>
                </button>
                <div style={{ display: "grid", gap: 10, marginTop: 9 }}>
                  {group.notes.map((note) => {
                    const context = formatRecentNoteSetContext(note);
                    return (
                      <div key={note.evidenceId} data-testid={`recent-note:${note.evidenceId}`} style={{ borderTop: "1px solid var(--line)", paddingTop: 8 }}>
                        {context ? <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 3 }}>{context}</div> : null}
                        <div className="muted" style={{ fontSize: 11, letterSpacing: "0.03em", textTransform: "uppercase" }}>
                          {note.sourceKind === "session_note" ? "Session note" : "Set note"}
                        </div>
                        <div style={{ marginTop: 3, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{note.rawText}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        </div>
      </div>

      {sessions === undefined ? (
        <div className="muted" data-testid="history-loading">
          Loading…
        </div>
      ) : (
        <div data-testid="history-ready">
          {/* In progress */}
          <div className="card" style={{ marginBottom: 14 }} data-testid="history-inprogress">
            <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
              <h3 style={{ margin: 0 }}>In progress</h3>
              <span className="badge" data-testid="history-inprogress-count">
                {inProgress.length}
              </span>
            </div>

            <div className="list" style={{ marginTop: 12 }} data-testid="history-inprogress-list">
              {inProgress.length ? (
                inProgress.map((s) => {
                  const menuItems: MenuItem[] = [
                    { label: "Resume", icon: MenuIcons.edit, onClick: () => resumeSession(s.id) },
                    { label: "View details", icon: MenuIcons.share, onClick: () => openSessionDetails(s.id) },
                    { type: "sep" },
                    { label: "Delete", icon: MenuIcons.trash, danger: true, onClick: () => deleteSessionCascade(s.id) },
                  ];

                  return (
                    <div
                      key={s.id}
                      className="card list-card clickable"
                      role="button"
                      tabIndex={0}
                      data-testid={`history-inprogress-card:${s.id}`}
                      onClick={() => openSessionDetails(s.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") openSessionDetails(s.id);
                      }}
                      style={{ position: "relative", paddingTop: 10, paddingBottom: 10 }}
                    >
                      <div
                        className="card-head"
                        style={{
                          alignItems: "flex-start",
                          justifyContent: "space-between",
                          gap: 12,
                          width: "100%",
                          maxWidth: "100%",
                          minWidth: 0,
                          boxSizing: "border-box",
                        }}
                      >
                        <RowMeta s={s} showInProgress={true} />

                        {/* Breadcrumb 3b — Actions cluster (STOP CLICK BUBBLE HERE) */}
                        <div
                          className="row"
                          style={{ gap: 4, alignItems: "center", flexShrink: 0, marginLeft: 4 }}
                          onClick={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                        >
                          <span className="badge" style={{ paddingInline: 8, minHeight: 24 }}>
                            In progress
                          </span>
                          <SharedActionMenu
                            theme="light"
                            compact
                            ariaLabel="Open session actions"
                            items={menuItems}
                            minWidth={196}
                            offsetX={2}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <p className="muted" style={{ marginTop: 10 }}>
                  No active sessions right now.
                </p>
              )}
            </div>
          </div>

          {/* Completed */}
          <div className="card" data-testid="history-completed">
            <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
              <h3 style={{ margin: 0 }}>Completed</h3>
              <span className="badge" data-testid="history-completed-count">
                {completed.length}
              </span>
            </div>

            <div className="list history-completed-list" style={{ marginTop: 12 }} data-testid="history-completed-list">
              {completed.length ? (
                groupedVisibleCompleted.map((group) => (
                  <div key={group.key} className="history-completed-group" style={{ display: "grid", gap: 8 }} data-testid={`history-group:${group.key}`}>
                    <div
                      className="muted"
                      style={{
                        fontSize: 12,
                        letterSpacing: "0.04em",
                        textTransform: "uppercase",
                        marginTop: 4,
                      }}
                    >
                      {group.label}
                    </div>
                    {group.sessions.map((s) => {
                      const menuItems: MenuItem[] = [
                        { label: "View details", icon: MenuIcons.share, onClick: () => openSessionDetails(s.id) },
                        { type: "sep" },
                        { label: "Delete", icon: MenuIcons.trash, danger: true, onClick: () => deleteSessionCascade(s.id) },
                      ];

                      return (
                        <div
                          key={s.id}
                          className="card list-card clickable history-completed-card"
                          role="button"
                          tabIndex={0}
                          data-testid={`history-completed-card:${s.id}`}
                          onClick={() => openSessionDetails(s.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") openSessionDetails(s.id);
                          }}
                          style={{ position: "relative", paddingTop: 10, paddingBottom: 10 }}
                        >
                          <div
                            className="card-head"
                            style={{
                              alignItems: "flex-start",
                              justifyContent: "space-between",
                              gap: 12,
                              width: "100%",
                              maxWidth: "100%",
                              minWidth: 0,
                              boxSizing: "border-box",
                            }}
                          >
                            <RowMeta s={s} showInProgress={false} />

                            <div
                              className="row"
                              style={{ gap: 4, alignItems: "center", flexShrink: 0, marginLeft: 4 }}
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                            >
                              <span className="badge" style={{ paddingInline: 8, minHeight: 24 }}>
                                Done
                              </span>
                              <SharedActionMenu
                                theme="light"
                                compact
                                ariaLabel="Open session actions"
                                items={menuItems}
                                minWidth={196}
                                offsetX={2}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))              ) : (
                <p className="muted" style={{ marginTop: 10 }}>
                  No completed sessions yet - start your first workout from Start.
                </p>
              )}
            </div>
            {remainingCompletedCount > 0 ? (
              <div style={{ marginTop: 12, display: "grid", gap: 8, justifyItems: "start" }}>
                <button
                  type="button"
                  className="btn"
                  data-testid="history-load-more"
                  onClick={() => setVisibleCompletedCount((count) => count + HISTORY_COMPLETED_BATCH_SIZE)}
                  style={{ minHeight: 36, paddingInline: 14 }}
                >
                  Load {Math.min(HISTORY_COMPLETED_BATCH_SIZE, remainingCompletedCount)} more
                </button>
                <div className="muted" data-testid="history-load-more-status" style={{ fontSize: 12 }}>
                  Showing {visibleCompleted.length} of {completed.length}
                </div>
              </div>
            ) : completed.length > HISTORY_COMPLETED_BATCH_SIZE ? (
              <div className="muted" data-testid="history-load-more-status" style={{ marginTop: 12, fontSize: 12 }}>
                Showing {visibleCompleted.length} of {completed.length}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}



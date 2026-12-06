// src/pages/PasteWorkoutPage.tsx
/* ============================================================================
   PasteWorkoutPage.tsx — Paste Coach Workout -> Preview -> Import -> Rollback
   ----------------------------------------------------------------------------
   BUILD_ID: 2026-03-17-PASTEWORKOUT-08
   FILE: src/pages/PasteWorkoutPage.tsx

   Purpose
   - Allow ChatGPT coach output to be pasted directly into IronForge
   - Parse a simple workout text format
   - Preview before writing to DB
   - Support dry run + rollback
   - Preserve real session date/start/end times
   - Reuse existing exercise / track matching via normalizeName()
   - Block accidental duplicate session imports for the same day + program day

   Supported input format (MVP+)
   ----------------------------------------------------------------------------
   Session: Upper A
   Date: 2026-03-09
   Start: 08:20
   End: 10:17

   Bench Press
   warmup 45x10
   warmup 95x8
   warmup 115x5
   warmup 125x3
   work 135x9 @2.5 full ROM
   work 145x6 @2 full ROM
   work 150x3 @1 deeper range

   Additional supported set variants
   - work BWx12
   - work BWx12/side
   - work BWx30s
   - work BWx30s/side
   - work 15x12/side @3
   - warmup Barx10
   - technique 65x10 notes
   - test 95x12 @4 notes
   - cardio 15 min Zone 1 treadmill
   - work 50x40m
   - work 15min
   - warmup x15
   - warmup x6/side

   Notes
   - Exercise line = plain text line that is not metadata and not a set line
   - Section headers like "Correctives" or "# Main Lifts" are ignored
   - technique / test / cardio are imported as working sets with a tag in notes
   - /side is preserved in notes as "per-side" for now
   - "Bar" is interpreted as 45 lb
   - Distance sets are preserved in notes for now (e.g. "40m")
   - Time-only sets are imported into seconds when possible
   - Loadless rep-only sets import as repsOnly
   - Existing tracks may be upgraded when parsed data clearly indicates a better
     tracking mode (e.g. stale timeSeconds -> weightedReps)
   - Duplicate guard blocks import when the same program day already exists on
     the same calendar date
   ============================================================================ */

import { useMemo, useState } from "react";
import { db } from "../db";
import { addAppLog } from "../appLog";
import { dispatchCoachDashboardRefresh } from "../lib/coachDashboardEvents";
import { isNonStrengthTrackType } from "../domain/trackingMode";
import { IRONFORGE_FORMATTING_HELP_PROMPT } from "../domain/import/ironForgeFormattingHelp";
import {
  type ParsedWorkout, type LastPasteImportRecord, type PreviewSummary,
  type ResultTone, type ResultStyle, PAGE_VERSION, BUILD_ID, FILE_FOOTER, SAMPLE_TEXT,
  loadLastImport, clearLastImport, inferTrackTypeFromParsedSets, formatParsedSetPreview,
  parseWorkoutText, buildLegacyWorkoutPreview, persistLegacyWorkout,
} from '../domain/import/legacyWorkoutImport';
export { parseWorkoutText } from '../domain/import/legacyWorkoutImport';

export default function PasteWorkoutPage() {
  const [pasteText, setPasteText] = useState<string>(SAMPLE_TEXT);
  const [status, setStatus] = useState<string>("");
  const [dryRun, setDryRun] = useState<boolean>(true);
  const [parsed, setParsed] = useState<ParsedWorkout | null>(null);
  const [preview, setPreview] = useState<PreviewSummary | null>(null);
  const [reviewAcknowledged, setReviewAcknowledged] = useState<boolean>(false);
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState<boolean>(false);
  const [selectedExistingByName, setSelectedExistingByName] = useState<Record<string, string>>({});
  const [rememberAliasByName, setRememberAliasByName] = useState<Record<string, boolean>>({});
  const [promptCopyState, setPromptCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [lastImport, setLastImport] = useState<LastPasteImportRecord | null>(() =>
    loadLastImport()
  );

  const canImport = useMemo(() => !!parsed && !!preview, [parsed, preview]);
  const canRollback = useMemo(() => !!lastImport?.sessionIds?.length, [lastImport]);
  const unresolvedReviewNames = useMemo(
    () => preview?.reviewExerciseNames.filter((name) => !selectedExistingByName[name]) ?? [],
    [preview, selectedExistingByName]
  );
  const effectiveWouldAddExercises = useMemo(
    () => (preview?.newExerciseNames.length ?? 0) + unresolvedReviewNames.length,
    [preview, unresolvedReviewNames]
  );
  const effectiveWouldAddSessions = preview?.duplicateSessionFound && duplicateAcknowledged
    ? 1
    : preview?.wouldAddSessions ?? 0;
  const effectiveWouldAddSessionItems = preview?.duplicateSessionFound && duplicateAcknowledged
    ? (preview.wouldAddSessionItems || parsed?.exercises.filter((exercise) => exercise.sets.length > 0).length || 0)
    : preview?.wouldAddSessionItems ?? 0;
  const effectiveWouldAddSets = preview?.duplicateSessionFound && duplicateAcknowledged
    ? (preview.wouldAddSets || parsed?.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0) || 0)
    : preview?.wouldAddSets ?? 0;
  const footer = useMemo(
    () => `${FILE_FOOTER} • v${PAGE_VERSION} • ${BUILD_ID}`,
    []
  );

  const topResultTitle = useMemo(() => {
    if (!status) return "";

    const s = status.toLowerCase();

    if (dryRun && s.includes("dry run")) return "Dry Run Result";
    if (!dryRun && s.includes("imported")) return "Import Complete";
    if (s.includes("parsing")) return "Parsing";
    if (s.includes("parsed")) return "Preview Ready";
    if (s.includes("rollback")) return "Rollback";
    if (s.includes("blocked")) return "Import Blocked";

    return "Status";
  }, [status, dryRun]);

  const topResultTone = useMemo<ResultTone>(() => {
    const s = status.toLowerCase();

    if (s.includes("blocked") || s.includes("failed")) return "warn";
    if (s.includes("imported") || s.includes("parsed") || s.includes("dry run ✓")) {
      return "success";
    }

    return "info";
  }, [status]);

  const topResultStyles = useMemo<ResultStyle>(() => {
    if (topResultTone === "success") {
      return {
        border: "1px solid var(--line)",
        background: "var(--card)",
        accent: "✓",
      };
    }

    if (topResultTone === "warn") {
      return {
        border: "1px solid var(--line)",
        background: "var(--card)",
        accent: "!",
      };
    }

    return {
      border: "1px solid var(--line)",
      background: "var(--card)",
      accent: "…",
    };
  }, [topResultTone]);

  /* --------------------------------------------------------------------------
     Breadcrumb 6 — Preview parse + dry run summary
     ----------------------------------------------------------------------- */

  async function copyChatGptPrompt() {
    try {
      if (!navigator?.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(IRONFORGE_FORMATTING_HELP_PROMPT);
      setPromptCopyState("copied");
      window.setTimeout(() => {
        setPromptCopyState((current) => (current === "copied" ? "idle" : current));
      }, 1800);
    } catch {
      setPromptCopyState("error");
      window.setTimeout(() => {
        setPromptCopyState((current) => (current === "error" ? "idle" : current));
      }, 2200);
    }
  }

  async function parsePreviewNow() {
    setStatus("Parsing pasted workout…");

    let p: ParsedWorkout;
    let pv: PreviewSummary;
    try {
      p = parseWorkoutText(pasteText);
      pv = await buildLegacyWorkoutPreview(p);
    } catch (error) {
      setParsed(null);
      setPreview(null);
      setStatus(`Import validation failed:\n${error instanceof Error ? error.message : String(error)}`);
      return;
    }

    if (pv.duplicateSessionFound) {
      p.warnings.push(`Likely duplicate session already exists for ${p.programDay} on ${p.date}`);
    }

    setParsed(p);
    setPreview({
      ...pv,
      warningCount: p.warnings.length,
      failedLineCount: p.failedLines.length,
    });
    setReviewAcknowledged(false);
    setDuplicateAcknowledged(false);
    setSelectedExistingByName({});
    setRememberAliasByName({});

    await addAppLog({
      type: "import",
      level: "info",
      message: "Parsed pasted workout for preview",
      detailsJson: JSON.stringify({
        programDay: p.programDay,
        date: p.date,
        start: p.start,
        end: p.end,
        exerciseCount: pv.exerciseCount,
        setCount: pv.setCount,
        duplicateSessionFound: pv.duplicateSessionFound,
        duplicateSessionId: pv.duplicateSessionId,
        warnings: p.warnings,
        failedLines: p.failedLines,
      }),
    });

    setStatus("Parsed ✓ Review preview below.");
  }

  /* --------------------------------------------------------------------------
     Breadcrumb 7 — Rollback
     ----------------------------------------------------------------------- */

  async function rollbackLastImport() {
    const rec = loadLastImport();
    if (!rec || !rec.sessionIds?.length) {
      setStatus("No last paste import found to rollback.");
      setLastImport(null);
      return;
    }

    setStatus(`Rolling back last paste import (${rec.sessionIds.length} sessions)…`);

    const setIds = await db.sets.where("sessionId").anyOf(rec.sessionIds).primaryKeys();
    if (setIds.length) await db.sets.bulkDelete(setIds as string[]);

    const siIds = await db.sessionItems
      .where("sessionId")
      .anyOf(rec.sessionIds)
      .primaryKeys();
    if (siIds.length) await db.sessionItems.bulkDelete(siIds as string[]);

    await db.sessions.bulkDelete(rec.sessionIds);

    clearLastImport();
    setLastImport(null);

    await addAppLog({
      type: "import",
      level: "warn",
      message: "Rolled back last paste import",
      detailsJson: JSON.stringify({
        importId: rec.importId,
        sessionCount: rec.sessionIds.length,
        deletedSessionItems: siIds.length,
        deletedSets: setIds.length,
      }),
    });

    setStatus(
      `Rollback complete ✓ Deleted ${rec.sessionIds.length} sessions, ${siIds.length} session items, ${setIds.length} sets. (Tracks/Exercises remain.)`
    );
    dispatchCoachDashboardRefresh("session:delete");
  }

  /* --------------------------------------------------------------------------
     Breadcrumb 8 — Import
     ----------------------------------------------------------------------- */

  async function importParsedWorkout() {
    await persistLegacyWorkout({ parsed, preview, dryRun, duplicateAcknowledged,
      unresolvedReviewNames, reviewAcknowledged, selectedExistingByName, rememberAliasByName,
      setStatus, setLastImport });
  }

  /* --------------------------------------------------------------------------
     Breadcrumb 9 — Render
     ----------------------------------------------------------------------- */

  return (
    <div className="card" style={{ maxWidth: 980 }}>
      <h2>Paste Workout</h2>
      <p className="muted">
        Paste coach-formatted workout text, preview the parse, then dry run or import
        directly into <b>Exercises</b> + <b>Tracks</b> + <b>Sessions</b> +{" "}
        <b>SessionItems</b> + <b>Sets</b>.
      </p>

      <details
        style={{
          marginTop: 12,
          border: "1px solid var(--border)",
          borderRadius: 14,
          padding: 12,
          background: "var(--card)",
        }}
      >
        <summary style={{ cursor: "pointer", fontWeight: 700 }}>
          Need help formatting a workout?
        </summary>

        <div style={{ marginTop: 10, display: "grid", gap: 10 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <div className="muted" style={{ fontSize: 13 }}>
              Copy this full prompt into ChatGPT, then paste your notes at the bottom.
            </div>
            <button className="btn small" type="button" onClick={copyChatGptPrompt}>
              {promptCopyState === "copied"
                ? "Copied"
                : promptCopyState === "error"
                ? "Copy failed"
                : "Copy"}
            </button>
          </div>

          <pre
            style={{
              margin: 0,
              padding: 12,
              borderRadius: 12,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text)",
              fontSize: 13,
              lineHeight: 1.45,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
            }}
          >
            {IRONFORGE_FORMATTING_HELP_PROMPT}
          </pre>
        </div>
      </details>

      <hr />

      <div className="row" style={{ gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <label style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <input
            type="checkbox"
            checked={dryRun}
            onChange={(e) => setDryRun(e.target.checked)}
          />
          Dry run (don’t write to DB)
        </label>

        <div className="muted" style={{ marginLeft: "auto", fontSize: 13 }}>
          {dryRun ? "Preview mode only" : "DB write enabled"}
        </div>
      </div>

      <hr />

      <label className="muted" style={{ display: "block", marginBottom: 8 }}>
        Paste coach workout text
      </label>

      <textarea
        value={pasteText}
        onChange={(e) => {
          setPasteText(e.target.value);
          setReviewAcknowledged(false);
          setDuplicateAcknowledged(false);
          setSelectedExistingByName({});
          setRememberAliasByName({});
        }}
        style={{
          width: "100%",
          minHeight: 360,
          resize: "vertical",
          padding: 12,
          borderRadius: 12,
          border: "1px solid var(--border)",
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
          fontSize: 14,
          lineHeight: 1.45,
          background: "var(--card)",
          color: "var(--text)",
        }}
      />

      <div className="row" style={{ gap: 10, marginTop: 12, flexWrap: "wrap" }}>
        <button className="btn" onClick={() => setPasteText(SAMPLE_TEXT)}>
          Load Sample
        </button>
        <button className="btn" onClick={() => setPasteText("")}>
          Clear
        </button>
        <button className="btn primary" onClick={parsePreviewNow}>
          Parse Preview
        </button>
        <button className="btn primary" disabled={!canImport} onClick={importParsedWorkout}>
          {dryRun ? "Run Dry Import (No DB Write)" : "Import Now"}
        </button>
        <button
          className="btn danger"
          disabled={!canRollback || dryRun}
          onClick={rollbackLastImport}
        >
          Rollback last import
        </button>
      </div>

      {status && (
        <div
          style={{
            marginTop: 14,
            padding: 14,
            borderRadius: 14,
            border: topResultStyles.border,
            background: topResultStyles.background,
            display: "grid",
            gap: 10,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 999,
                  border: "1px solid var(--line)",
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 700,
                  color: "var(--text)",
                  flex: "0 0 auto",
                }}
              >
                {topResultStyles.accent}
              </div>

              <div>
                <div style={{ fontWeight: 700 }}>{topResultTitle}</div>
                <div className="muted" style={{ fontSize: 13 }}>
                  {dryRun
                    ? "No data will be written while Dry run is checked."
                    : "Changes can be written to the database."}
                </div>
              </div>
            </div>

            {preview && (
              <div className="muted" style={{ fontSize: 13 }}>
                {preview.duplicateSessionFound ? "Duplicate detected" : "Ready for next step"}
              </div>
            )}
          </div>

          <div className="muted" style={{ whiteSpace: "pre-wrap" }}>
            {status}
          </div>

          {(status.toLowerCase().includes("dry run") ||
            status.toLowerCase().includes("imported")) &&
            preview && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                  gap: 10,
                }}
              >
                <div className="card" style={{ padding: 10 }}>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Exercises
                  </div>
                  <div style={{ fontWeight: 700 }}>{effectiveWouldAddExercises}</div>
                </div>

                <div className="card" style={{ padding: 10 }}>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Tracks
                  </div>
                  <div style={{ fontWeight: 700 }}>{preview.wouldAddTracks}</div>
                </div>

                <div className="card" style={{ padding: 10 }}>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Sessions
                  </div>
                  <div style={{ fontWeight: 700 }}>{preview.wouldAddSessions}</div>
                </div>

                <div className="card" style={{ padding: 10 }}>
                  <div className="muted" style={{ fontSize: 12 }}>
                    SessionItems
                  </div>
                  <div style={{ fontWeight: 700 }}>{preview.wouldAddSessionItems}</div>
                </div>

                <div className="card" style={{ padding: 10 }}>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Sets
                  </div>
                  <div style={{ fontWeight: 700 }}>{preview.wouldAddSets}</div>
                </div>
              </div>
            )}

          {lastImport && (
            <div
              style={{
                marginTop: 2,
                paddingTop: 10,
                borderTop: "1px solid var(--line)",
              }}
            >
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>
                Last paste import
              </div>
              <div className="muted" style={{ fontSize: 13 }}>
                <b>{new Date(lastImport.createdAt).toLocaleString()}</b> • {lastImport.summary}
              </div>
            </div>
          )}
        </div>
      )}

      {parsed && preview && (
        <>
          <hr />

          <h3 style={{ marginTop: 0 }}>Preview</h3>

          <div className="kv">
            <span>Format</span>
            <span>{parsed.formatVersion ? `IF Workout v${parsed.formatVersion}` : "Legacy IF format"}</span>
          </div>
          <div className="kv">
            <span>Import semantics</span>
            <span>Completed workout</span>
          </div>
          <div className="kv">
            <span>Session</span>
            <span>{parsed.programDay || "—"}</span>
          </div>
          <div className="kv">
            <span>Date</span>
            <span>{parsed.date || "—"}</span>
          </div>
          <div className="kv">
            <span>Start</span>
            <span>{parsed.start || "—"}</span>
          </div>
          <div className="kv">
            <span>End</span>
            <span>{parsed.end || "—"}</span>
          </div>
          <div className="kv">
            <span>Exercises</span>
            <span>{preview.exerciseCount}</span>
          </div>
          {parsed.activityType || parsed.conditioningIntent || parsed.cardioFormat ? (
            <div className="kv">
              <span>Cardio metadata</span>
              <span>{[
                parsed.activityType ? `Activity Type: ${parsed.activityType}` : undefined,
                parsed.conditioningIntent ? `Intent: ${parsed.conditioningIntent}` : undefined,
                parsed.cardioFormat ? `Format: ${parsed.cardioFormat}` : undefined,
              ].filter(Boolean).join(" | ")}</span>
            </div>
          ) : null}
          <div className="kv">
            <span>Sets</span>
            <span>{preview.setCount}</span>
          </div>
          <div className="kv">
            <span>Warnings</span>
            <span>{preview.warningCount}</span>
          </div>
          <div className="kv">
            <span>Failed lines</span>
            <span>{preview.failedLineCount}</span>
          </div>

          <hr />

          <div className="kv">
            <span>Duplicate session found</span>
            <span>{preview.duplicateSessionFound ? "Yes" : "No"}</span>
          </div>
          <div className="kv">
            <span>Would add Exercises</span>
            <span>{effectiveWouldAddExercises}</span>
          </div>
          <div className="kv">
            <span>Would add Tracks</span>
            <span>{preview.wouldAddTracks}</span>
          </div>
          <div className="kv">
            <span>Would add Sessions</span>
            <span>{effectiveWouldAddSessions}</span>
          </div>
          <div className="kv">
            <span>Would add SessionItems</span>
            <span>{effectiveWouldAddSessionItems}</span>
          </div>
          <div className="kv">
            <span>Would add Sets</span>
            <span>{effectiveWouldAddSets}</span>
          </div>

          {preview.duplicateSessionFound && (
            <>
              <hr />
              <div className="muted">
                Possible duplicate detected: {preview.duplicateSessionLabel}. Import remains blocked unless you explicitly confirm below.
              </div>
              <label style={{ display: "flex", gap: 10, alignItems: "flex-start", marginTop: 10 }}>
                <input
                  type="checkbox"
                  checked={duplicateAcknowledged}
                  onChange={(event) => setDuplicateAcknowledged(event.target.checked)}
                />
                <span>I reviewed this possible duplicate and want to import another session intentionally.</span>
              </label>
            </>
          )}

          {preview.newExerciseNames.length > 0 && (
            <>
              <hr />
              <div className="muted" style={{ whiteSpace: "pre-wrap" }}>
                <b>Unknown exercises to create</b>
                {"\n"}{preview.newExerciseNames.map((name) => `• ${name}`).join("\n")}
              </div>
            </>
          )}

          {preview.reviewExerciseNames.length > 0 && (
            <>
              <hr />
              <div
                style={{
                  display: "grid",
                  gap: 10,
                  padding: 12,
                  borderRadius: 12,
                  border: "1px solid rgba(245, 158, 11, 0.35)",
                  background: "rgba(245, 158, 11, 0.08)",
                }}
              >
                <div style={{ fontWeight: 700 }}>Review before create</div>
                <div className="muted">
                  Possible duplicates were found. IronForge will not create these exercises until you explicitly continue.
                </div>
                {unresolvedReviewNames.length > 0 && (
                  <label style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <input
                      type="checkbox"
                      checked={reviewAcknowledged}
                      onChange={(e) => setReviewAcknowledged(e.target.checked)}
                    />
                    <span>
                      I reviewed these possible duplicates and want to continue creating new exercises if I proceed.
                    </span>
                  </label>
                )}
              </div>
            </>
          )}

          {parsed.warnings.length > 0 && (
            <>
              <hr />
              <div className="muted" style={{ whiteSpace: "pre-wrap" }}>
                <b>Warnings</b>
                {"\n"}
                {parsed.warnings.map(
                  (w, i) => `• ${w}${i < parsed.warnings.length - 1 ? "\n" : ""}`
                )}
              </div>
            </>
          )}

          {parsed.failedLines.length > 0 && (
            <>
              <hr />
              <div className="muted" style={{ whiteSpace: "pre-wrap" }}>
                <b>Failed lines</b>
                {"\n"}
                {parsed.failedLines.map(
                  (w, i) => `• ${w}${i < parsed.failedLines.length - 1 ? "\n" : ""}`
                )}
              </div>
            </>
          )}

          <hr />

          <h3 style={{ marginTop: 0 }}>Parsed exercises</h3>
          <div style={{ display: "grid", gap: 12 }}>
            {parsed.exercises.map((ex, exIdx) => (
              <div key={`${ex.exercise}-${exIdx}`} className="card" style={{ padding: 12 }}>
                {(() => {
                  const review = preview.duplicateReviews.find((row) => row.exerciseName === ex.exercise);
                  const showReview = preview.reviewExerciseNames.includes(ex.exercise) && !!review;
                  const inferredTrackType = inferTrackTypeFromParsedSets(ex.exercise, ex.sets);
                  return (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                    marginBottom: 8,
                  }}
                >
                  <div style={{ fontWeight: 700 }}>{ex.exercise}</div>
                  {selectedExistingByName[ex.exercise] ? (
                    <span className="badge">USE EXISTING</span>
                  ) : showReview ? (
                    <span className="badge" style={{ background: "#f59e0b", color: "#111827" }}>
                      REVIEW
                    </span>
                  ) : preview.newExerciseNames.includes(ex.exercise) ? (
                    <span className="badge">NEW</span>
                  ) : null}
                  {isNonStrengthTrackType(inferredTrackType) ? (
                    <span className="badge" style={{ background: "rgba(15, 118, 110, 0.12)", color: "#115e59" }}>
                      {inferredTrackType}
                    </span>
                  ) : null}
                </div>
                  );
                })()}
                {(() => {
                  const inferredTrackType = inferTrackTypeFromParsedSets(ex.exercise, ex.sets);
                  if (!isNonStrengthTrackType(inferredTrackType)) return null;
                  return (
                    <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
                      Logged as {inferredTrackType} work. Excluded from strength metrics.
                    </div>
                  );
                })()}
                {(() => {
                  const review = preview.duplicateReviews.find((row) => row.exerciseName === ex.exercise);
                  if (!review) return null;
                  return (
                    <div
                      style={{
                        display: "grid",
                        gap: 8,
                        marginBottom: 10,
                        padding: 10,
                        borderRadius: 10,
                        border: "1px solid rgba(245, 158, 11, 0.35)",
                        background: "rgba(245, 158, 11, 0.08)",
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 13 }}>Possible duplicate</div>
                      {review.candidates.map((candidate) => (
                        <div key={`${ex.exercise}-${candidate.exerciseId}`} className="muted" style={{ fontSize: 13 }}>
                          <div style={{ color: "var(--text)", fontWeight: 700 }}>{candidate.name}</div>
                          <div>{candidate.reason}</div>
                          <div>
                            Sets {candidate.evidence.setCount} • Tracks {candidate.evidence.trackCount}
                            {candidate.evidence.equipment ? ` • ${candidate.evidence.equipment}` : ""}
                            {candidate.evidence.bodyPart ? ` • ${candidate.evidence.bodyPart}` : ""}
                          </div>
                        </div>
                      ))}
                      {review.candidates[0] && (
                        <div style={{ marginTop: 6, display: "flex", gap: 8, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              setSelectedExistingByName((prev) => ({
                                ...prev,
                                [ex.exercise]: review.candidates[0].exerciseId,
                              }));
                              setRememberAliasByName((prev) => ({
                                ...prev,
                                [ex.exercise]: false,
                              }));
                              setReviewAcknowledged(false);
                            }}
                          >
                            Use existing
                          </button>
                          {selectedExistingByName[ex.exercise] === review.candidates[0].exerciseId && (
                            <span style={{ color: "var(--text)", fontWeight: 700 }}>
                              Using existing: {review.candidates[0].name}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
                {selectedExistingByName[ex.exercise] && (
                  <div style={{ marginBottom: 10, display: "grid", gap: 10 }}>
                    <label style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                      <input
                        type="checkbox"
                        checked={!!rememberAliasByName[ex.exercise]}
                        onChange={(e) =>
                          setRememberAliasByName((prev) => ({
                            ...prev,
                            [ex.exercise]: e.target.checked,
                          }))
                        }
                      />
                      <span>Remember this as an alias for future imports</span>
                    </label>
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        {
                          setSelectedExistingByName((prev) => {
                            const next = { ...prev };
                            delete next[ex.exercise];
                            return next;
                          });
                          setRememberAliasByName((prev) => {
                            const next = { ...prev };
                            delete next[ex.exercise];
                            return next;
                          });
                          setReviewAcknowledged(false);
                        }
                      }
                    >
                      Create new instead
                    </button>
                  </div>
                )}
                {!ex.sets.length ? (
                  <div className="muted">No parsed sets</div>
                ) : (
                  <div style={{ display: "grid", gap: 6 }}>
                    {ex.sets.map((s, idx) => (
                      <div key={`${ex.exercise}-${exIdx}-${idx}`} className="muted">
                        {formatParsedSetPreview(s)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      <div style={{ marginTop: 10, fontSize: 12, color: "var(--muted)" }}>{footer}</div>
    </div>
  );
}

/* ============================================================================
   End of file: src/pages/PasteWorkoutPage.tsx
   ============================================================================ */

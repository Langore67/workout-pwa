import { useEffect, useRef, useState } from "react";
import { db } from "../db";
import {
  reconcileTrainingEvidenceForSession,
  type TrainingEvidenceReconciliation,
} from "../domain/training/trainingEvidenceReconciliation";

type SelectedReport = {
  sessionId: string;
  json: string;
  report: TrainingEvidenceReconciliation;
};

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Try the same local browser fallback used by the existing session snapshot.
  }

  let area: HTMLTextAreaElement | undefined;
  try {
    area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area?.remove();
  }
}

function countExcludedRows(report: TrainingEvidenceReconciliation): number {
  return report.rows.filter((row) => Object.values(row.eligibility).includes("excluded")).length;
}

export function SessionEvidenceDiagnostics({ sessionId }: { sessionId: string }) {
  const generation = useRef(0);
  const [selectedReport, setSelectedReport] = useState<SelectedReport | null>(null);
  const [busy, setBusy] = useState<"generate" | "copy" | null>(null);
  const [message, setMessage] = useState("");
  const report = selectedReport?.sessionId === sessionId ? selectedReport : null;

  useEffect(() => {
    generation.current += 1;
    setSelectedReport(null);
    setBusy(null);
    setMessage("");
    return () => {
      generation.current += 1;
    };
  }, [sessionId]);

  async function generateReport() {
    const requestedSessionId = sessionId;
    const requestGeneration = ++generation.current;
    setSelectedReport(null);
    setBusy("generate");
    setMessage("");

    try {
      const session = await db.sessions.get(requestedSessionId);
      if (!session || !Number.isFinite(session.endedAt)) {
        if (generation.current === requestGeneration) {
          setMessage("This completed session is no longer available for reconciliation.");
        }
        return;
      }

      const [sets, sessionItems] = await Promise.all([
        db.sets.where("sessionId").equals(requestedSessionId).toArray(),
        db.sessionItems.where("sessionId").equals(requestedSessionId).toArray(),
      ]);
      const trackIds = [...new Set([...sets.map((row) => row.trackId), ...sessionItems.map((row) => row.trackId)])];
      const tracks = (await db.tracks.bulkGet(trackIds)).filter((row): row is NonNullable<typeof row> => Boolean(row));

      let exercises = (await db.exercises.bulkGet([...new Set(tracks.map((track) => track.exerciseId))]))
        .filter((row): row is NonNullable<typeof row> => Boolean(row));
      // Exact canonical-identity merge targets are included only as needed by the selected tracks.
      const loadedExerciseIds = new Set(exercises.map((exercise) => exercise.id));
      while (true) {
        const missingTargets = [...new Set(exercises.map((exercise) => exercise.mergedIntoExerciseId).filter((id): id is string => Boolean(id) && !loadedExerciseIds.has(id)))];
        if (!missingTargets.length) break;
        const targets = (await db.exercises.bulkGet(missingTargets)).filter((row): row is NonNullable<typeof row> => Boolean(row));
        if (!targets.length) break;
        targets.forEach((exercise) => loadedExerciseIds.add(exercise.id));
        exercises = [...exercises, ...targets];
      }

      const occurrence = session.plannedOccurrenceId
        ? await db.mesocycleOccurrences.get(session.plannedOccurrenceId)
        : undefined;
      const revision = occurrence ? await db.mesocycleRevisions.get(occurrence.revisionId) : undefined;
      const reconciliation = reconcileTrainingEvidenceForSession({
        session,
        sets,
        tracks,
        exercises,
        sessionItems,
        occurrences: occurrence ? [occurrence] : [],
        revisions: revision ? [revision] : [],
        asOf: Date.now(),
      });

      if (generation.current !== requestGeneration) return;
      setSelectedReport({ sessionId: requestedSessionId, report: reconciliation, json: JSON.stringify(reconciliation, null, 2) });
      setMessage("Evidence reconciliation is ready. No session records were changed.");
    } catch {
      if (generation.current === requestGeneration) {
        setMessage("Evidence reconciliation could not be generated. The session was not changed; try again.");
      }
    } finally {
      if (generation.current === requestGeneration) setBusy(null);
    }
  }

  async function copyReport() {
    if (!report || report.sessionId !== sessionId) return;
    const requestGeneration = generation.current;
    setBusy("copy");
    setMessage("");
    const copied = await copyText(report.json);
    if (generation.current !== requestGeneration || report.sessionId !== sessionId) return;
    setBusy(null);
    setMessage(copied ? "Evidence reconciliation copied." : "Could not copy the evidence report in this browser.");
  }

  return (
    <details data-testid="session-evidence-diagnostics" style={{ marginTop: 12 }}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>Session Evidence Diagnostics</summary>
      <p className="muted" style={{ margin: "8px 0", fontSize: 12 }}>
        Reconciles persisted sets for this completed session against existing evidence scopes. Eligibility is not a claim that a set contributed to a ranked or aggregated result.
      </p>
      <button className="btn small" type="button" onClick={() => void generateReport()} disabled={busy !== null}>
        {busy === "generate" ? "Generating evidence report…" : report ? "Regenerate Evidence Report" : "Generate Evidence Report"}
      </button>
      {message ? <p role="status" aria-live="polite" className="muted" data-testid="evidence-diagnostics-status">{message}</p> : null}
      {report ? (
        <section aria-label="Session evidence reconciliation summary" data-testid="evidence-reconciliation-summary" style={{ marginTop: 10, display: "grid", gap: 8 }}>
          <strong>Selected session only · {report.report.scope.sessionDate ? new Date(report.report.scope.sessionDate).toLocaleString() : "date unavailable"}</strong>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))", gap: 6 }}>
            <span>Total persisted sets: {report.report.counts.persistedSets}</span>
            <span>Warmup sets: {report.report.counts.warmups}</span>
            <span>Working sets: {report.report.counts.workingSets}</span>
            <span>Training Exposure qualifying sets: {report.report.counts.trainingExposureQualifyingSets}</span>
            <span>Structured working-set rows: {report.report.rows.filter((row) => row.setType === "working" && row.eligibility.structuredEvidence === "eligible").length}</span>
            <span>Other structured evidence rows: {Math.max(0, report.report.counts.structuredEvidenceRows - report.report.rows.filter((row) => row.setType === "working" && row.eligibility.structuredEvidence === "eligible").length)}</span>
            <span>Legacy or unspecified-intent rows: {report.report.rows.filter((row) => row.intent.source === "legacy" || row.intent.source === "unspecified_historical").length}</span>
            <span>Rows excluded from at least one consumer scope: {countExcludedRows(report.report)}</span>
            <span>Unresolved or ambiguous context: {report.report.counts.unresolvedOrAmbiguousEvidence}</span>
          </div>
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>
            Counts describe different populations and may not match. Detailed rows retain canonical names and IDs, side, measurements, intent provenance, eligibility, reasons, occurrence links, and conservative timestamp provenance.
          </p>
          <button className="btn" type="button" onClick={() => void copyReport()} disabled={busy !== null}>
            {busy === "copy" ? "Copying…" : "Copy Evidence Reconciliation"}
          </button>
        </section>
      ) : null}
    </details>
  );
}

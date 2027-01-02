import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link, useNavigate } from "react-router-dom";
import { db } from "../db";
import { activateMesocycle, completeMesocycle, removeUnexecutedMesocycle, rescheduleMesocycleOccurrence, retireMesocycle } from "../domain/mesocycle/persistence";
import { compareMesocycleOccurrence } from "../domain/mesocycle/comparison";
import { summarizePrescription } from "../domain/mesocycle/contract";
import { Page, Section } from "../components/Page";

export default function MesocyclesPage() {
  const navigate = useNavigate(), [selectedId, setSelectedId] = useState<string>(), [message, setMessage] = useState("");
  const [newDates, setNewDates] = useState<Record<string, string>>({});
  const plans = useLiveQuery(() => db.mesocycles.orderBy("startDate").toArray(), []);
  const occurrences = useLiveQuery(() => db.mesocycleOccurrences.toArray(), []);
  const definitions = useLiveQuery(() => db.mesocycleWorkoutDefinitions.toArray(), []);
  const revisions = useLiveQuery(() => db.mesocycleRevisions.toArray(), []);
  const selected = plans?.find(row => row.id === selectedId);
  const selectedOccurrences = useMemo(() => (occurrences ?? []).filter(row => row.mesocycleId === selected?.id).sort((a,b) => a.date.localeCompare(b.date) || a.orderIndex-b.orderIndex), [occurrences, selected?.id]);
  const sessionKey = [...new Set(selectedOccurrences.map(row => row.sessionId).filter((id): id is string => !!id))].sort().join("|");
  const linkedSessionIds = sessionKey ? sessionKey.split("|") : [];
  const sessions = useLiveQuery(() => linkedSessionIds.length ? db.sessions.bulkGet(linkedSessionIds) : [], [sessionKey]);
  const sessionItems = useLiveQuery(() => linkedSessionIds.length ? db.sessionItems.where("sessionId").anyOf(linkedSessionIds).toArray() : [], [sessionKey]);
  const sets = useLiveQuery(() => linkedSessionIds.length ? db.sets.where("sessionId").anyOf(linkedSessionIds).toArray() : [], [sessionKey]);
  const comparisons = useMemo(() => {
    const result = new Map<string, ReturnType<typeof compareMesocycleOccurrence>>();
    for (const occurrence of selectedOccurrences) {
      const session = sessions?.find(row => row?.id === occurrence.sessionId), definition = definitions?.find(row => row.id === occurrence.workoutDefinitionId);
      if (!session?.endedAt || !definition) continue;
      result.set(occurrence.id, compareMesocycleOccurrence({ occurrence, definition, session,
        sessionItems: (sessionItems ?? []).filter(row => row.sessionId === session.id), sets: (sets ?? []).filter(row => row.sessionId === session.id) }));
    }
    return result;
  }, [selectedOccurrences, sessions, definitions, sessionItems, sets]);
  const revisionById = new Map((revisions ?? []).map(row => [row.id, row]));
  async function act(fn: () => Promise<unknown>, success: string) { setMessage(""); try { await fn(); setMessage(success); } catch (error) { setMessage((error as Error).message); } }
  return <Page title="Mesocycles" subtitle="Review planned training, revisions, and linked workout history.">
    <Section title="Plans">
      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <Link className="btn" to="/training-calendar">Training Calendar</Link>
        <button className="btn primary" onClick={() => navigate("/import-activity")}>Import or revise a plan</button>
        <Link className="btn" to="/import-activity">Mesocycle Coach formatting instructions</Link>
      </div>
      {message && <p role="status">{message}</p>}
      <div className="grid" style={{ marginTop: 12 }}>
        {(plans ?? []).map(plan => <article className="card" key={plan.id}>
          <button className="btn" onClick={() => setSelectedId(selectedId === plan.id ? undefined : plan.id)} aria-expanded={selectedId === plan.id}>
            {plan.name} · {plan.status} · {plan.startDate} – {plan.endDate}
          </button>
          <p>{plan.objective || "Objective not supplied"} · Revision {revisionById.get(plan.currentRevisionId)?.revisionNumber ?? "unknown"}</p>
          {selectedId === plan.id && <>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              {plan.status !== "active" && plan.status !== "retired" && <button className="btn primary" onClick={() => void act(() => activateMesocycle(plan.id), "Mesocycle activated.")}>Activate schedule</button>}
              {plan.status === "active" && <button className="btn" onClick={() => void act(() => completeMesocycle(plan.id), "Mesocycle marked completed.")}>Mark completed</button>}
              {plan.status !== "retired" && <button className="btn" onClick={() => void act(() => retireMesocycle(plan.id), "Mesocycle retired. Started and completed workouts were preserved.")}>Retire</button>}
              {plan.status === "draft" && <button className="btn" onClick={() => {
                if (window.confirm("Remove this unexecuted import and only its plan records?")) void act(() => removeUnexecutedMesocycle(plan.id), "Unexecuted import removed.");
              }}>Undo unexecuted import</button>}
            </div>
            <p className="muted">Revisions are immutable. Import a higher source revision to change future programming; started and completed workout snapshots remain linked to their original revision.</p>
            {(() => {
              const currentRows = selectedOccurrences.filter(row => row.revisionId === plan.currentRevisionId), completedComparisons = currentRows.map(row => comparisons.get(row.id)).filter((row): row is NonNullable<typeof row> => !!row);
              return <p aria-label="Mesocycle comparison summary">Current revision: {completedComparisons.length} linked completed workout comparison{completedComparisons.length === 1 ? "" : "s"}; {completedComparisons.filter(row => row.workoutStatus === "completed").length} complete, {completedComparisons.filter(row => row.workoutStatus === "partially_completed").length} partial. Future workouts are not counted as missed.</p>;
            })()}
            {plan.weeks.map(week => {
              const rows = selectedOccurrences.filter(row => row.weekNumber === week.number && row.revisionId === plan.currentRevisionId);
              const weekComparisons = rows.map(row => comparisons.get(row.id)).filter((row): row is NonNullable<typeof row> => !!row);
              return <section key={week.number} className="card" aria-label={`Week ${week.number}`}>
                <h3>Week {week.number}{week.type === "recovery" ? " · Recovery" : ""} · {week.startDate} – {week.endDate}</h3>
                {weekComparisons.length > 0 && <p aria-label={`Week ${week.number} comparison summary`}>{weekComparisons.length} linked completed workout{weekComparisons.length === 1 ? "" : "s"}: {weekComparisons.filter(row => row.workoutStatus === "completed").length} complete, {weekComparisons.filter(row => row.workoutStatus === "partially_completed").length} partial.</p>}
                {week.notes?.map(note => <p key={note}>{note}</p>)}
                {!rows.length && <p className="muted">No scheduled workouts this week.</p>}
                {rows.map(row => {
                  const definition = definitions?.find(item => item.id === row.workoutDefinitionId);
                  const items = row.exercisePrescriptions ?? definition?.exerciseOccurrences ?? [];
                  return <article key={row.id} style={{ borderTop: "1px solid #ddd", padding: "8px 0" }}>
                    <h4>{row.date} · {definition?.name ?? "Workout"} · {row.status}</h4>
                    <ol>{items.slice().sort((a,b) => a.orderIndex-b.orderIndex).map(item => <li key={"sourceExerciseOccurrenceId" in item ? item.sourceExerciseOccurrenceId : item.id}>
                      Exercise {item.exerciseId} · track {item.trackId} · {item.selection}{item.notes ? ` · ${item.notes}` : ""}
                    </li>)}</ol>
                    {comparisons.has(row.id) && <details><summary>Planned versus completed evidence</summary>
                      <p>Workout status: {comparisons.get(row.id)!.workoutStatus}. Comparison basis: {comparisons.get(row.id)!.comparisonBasis === "selected_after_completion" ? "plan revision explicitly selected after completion; prescription was not frozen before execution" : comparisons.get(row.id)!.comparisonBasis === "frozen_before_execution" ? "prescription frozen before execution" : "unknown"}. This is a factual comparison, not an adherence score.</p>
                      {comparisons.get(row.id)!.exercises.map(exercise => <div key={exercise.plannedExerciseOccurrenceId}>
                        <h5>{exercise.exerciseId} · {exercise.status} · working sets {exercise.actualWorkingSets}/{exercise.targetWorkingSets ?? "unknown"}</h5>
                        <p>Original prescription: {summarizePrescription(exercise.originalPrescription)}</p>
                        {exercise.adjustedTarget && <p>Session-adjusted target: {summarizePrescription(exercise.adjustedTarget)}</p>}
                        {exercise.actual.map((set,index) => <p key={index}>Completed {set.setType}: {set.weight === undefined ? "load unknown" : `${set.weight} lb`} · {set.reps === undefined ? "repetitions unknown" : `${set.reps} reps`} · {set.rir === undefined ? "RIR unknown" : `${set.rir} RIR`}{set.seconds === undefined ? "" : ` · ${set.seconds}s`}{set.distance === undefined ? "" : ` · ${set.distance} ${set.distanceUnit ?? "unit unknown"}`}</p>)}
                        {Object.entries(exercise.comparisons).flatMap(([field, values]) => (values ?? []).map((value,index) => <p key={`${field}-${index}`}>{field}: {value}</p>))}
                      </div>)}
                      {!!comparisons.get(row.id)!.unplannedOccurrences.length && <p>Unplanned session occurrences: {comparisons.get(row.id)!.unplannedOccurrences.join(", ")}</p>}
                    </details>}
                    {row.status === "scheduled" && plan.status === "active" && <Link className="btn primary" to={`/mesocycles/start/${row.id}`}>Review and start</Link>}
                    {row.status === "scheduled" && plan.status === "active" && <span style={{ display: "inline-flex", gap: 6, margin: 6 }}>
                      <label>Reschedule within week<input aria-label={`Reschedule ${row.id}`} type="date" value={newDates[row.id] ?? row.date} onChange={event => setNewDates(current => ({ ...current, [row.id]: event.target.value }))} /></label>
                      <button className="btn" onClick={() => void act(() => rescheduleMesocycleOccurrence(row.id, newDates[row.id] ?? row.date), "Workout rescheduled.")}>Save date</button>
                    </span>}
                    {row.sessionId && <Link className="btn" to={`/gym/${row.sessionId}`}>Open linked session</Link>}
                  </article>;
                })}
              </section>;
            })}
            {selectedOccurrences.some(row => row.revisionId !== plan.currentRevisionId && row.sessionId && comparisons.has(row.id)) && <section aria-label="Prior revision comparisons">
              <h3>Completed workouts from prior revisions</h3>
              {selectedOccurrences.filter(row => row.revisionId !== plan.currentRevisionId && row.sessionId && comparisons.has(row.id)).sort((a,b) => a.date.localeCompare(b.date)).map(row => {
                const definition = definitions?.find(item => item.id === row.workoutDefinitionId), revision = revisionById.get(row.revisionId), comparison = comparisons.get(row.id)!;
                return <details key={row.id}><summary>{row.date} · {definition?.name ?? "Workout"} · revision {revision?.revisionNumber ?? "unknown"}</summary>
                  <p>Workout status: {comparison.workoutStatus}. Comparison basis: {comparison.comparisonBasis === "selected_after_completion" ? "plan revision explicitly selected after completion; prescription was not frozen before execution" : comparison.comparisonBasis === "frozen_before_execution" ? "prescription frozen before execution" : "unknown"}.</p>
                  {comparison.exercises.map(exercise => <p key={exercise.plannedExerciseOccurrenceId}>{exercise.exerciseId}: {exercise.status}; original {summarizePrescription(exercise.originalPrescription)}{exercise.adjustedTarget ? `; adjusted ${summarizePrescription(exercise.adjustedTarget)}` : ""}; completed working sets {exercise.actualWorkingSets}/{exercise.targetWorkingSets ?? "unknown"}. {exercise.actual.map(set => `${set.weight ?? "load unknown"} lb · ${set.reps ?? "repetitions unknown"} reps${set.rir === undefined ? "" : ` @${set.rir} RIR`}`).join("; ")}</p>)}
                </details>;
              })}
            </section>}
            <details><summary>Revision history</summary>{(revisions ?? []).filter(row => row.mesocycleId === plan.id).sort((a,b) => b.revisionNumber-a.revisionNumber).map(row => <p key={row.id}>Revision {row.revisionNumber} · {row.sourceRevisionId} · imported {new Date(row.importedAt).toLocaleString()}{row.id === plan.currentRevisionId ? " · current" : ""}</p>)}</details>
          </>}
        </article>)}
        {!plans?.length && <p>No mesocycles imported. Existing templates and the weekly schedule continue to work as before.</p>}
      </div>
    </Section>
  </Page>;
}

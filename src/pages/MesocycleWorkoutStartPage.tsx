import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link, useNavigate, useParams } from "react-router-dom";
import { db } from "../db";
import { startMesocycleWorkout } from "../domain/mesocycle/startMesocycleWorkout";
import { Page, Section } from "../components/Page";

export default function MesocycleWorkoutStartPage() {
  const { occurrenceId = "" } = useParams(), navigate = useNavigate();
  const occurrence = useLiveQuery(() => db.mesocycleOccurrences.get(occurrenceId), [occurrenceId]);
  const plan = useLiveQuery(async () => { const row = await db.mesocycleOccurrences.get(occurrenceId); return row ? db.mesocycles.get(row.mesocycleId) : undefined; }, [occurrenceId]);
  const definition = useLiveQuery(async () => { const row = await db.mesocycleOccurrences.get(occurrenceId); return row ? db.mesocycleWorkoutDefinitions.get(row.workoutDefinitionId) : undefined; }, [occurrenceId]);
  const items = useMemo(() => occurrence ? occurrence.exercisePrescriptions ?? definition?.exerciseOccurrences.map(item => ({ sourceExerciseOccurrenceId: item.id, ...item })) ?? [] : [], [occurrence, definition]);
  const initialSelection = () => {
    if (definition?.selectionMode === "choose_one") return items[0] ? [items[0].sourceExerciseOccurrenceId] : [];
    const chosen = items.filter(item => item.selection === "required").map(item => item.sourceExerciseOccurrenceId);
    const groups = new Set<string>();
    for (const item of items) if (item.selection === "alternating" && item.alternateGroupId && !groups.has(item.alternateGroupId)) { groups.add(item.alternateGroupId); chosen.push(item.sourceExerciseOccurrenceId); }
    return chosen;
  };
  const [selected, setSelected] = useState<string[] | undefined>(), [error, setError] = useState("");
  const selectedIds = selected ?? initialSelection();
  function toggle(id: string, checked: boolean) {
    const target = items.find(item => item.sourceExerciseOccurrenceId === id);
    setSelected(currentValue => {
      const current = currentValue ?? initialSelection();
      let next = checked ? [...new Set([...current, id])] : current.filter(value => value !== id);
      if (checked && target?.selection === "alternating" && target.alternateGroupId) next = next.filter(value => {
        const item = items.find(row => row.sourceExerciseOccurrenceId === value);
        return value === id || item?.alternateGroupId !== target.alternateGroupId;
      });
      if (checked && definition?.selectionMode === "choose_one") next = [id];
      return next;
    });
  }
  async function start() { setError(""); try { const result = await startMesocycleWorkout(occurrenceId, selectedIds); navigate(`/gym/${result.sessionId}`); } catch (e) { setError((e as Error).message); } }
  if (!occurrence || !definition || !plan) return <Page title="Planned workout"><p>Loading planned workout…</p></Page>;
  return <Page title={definition.name} subtitle={`${plan.name} · Revision ${occurrence.revisionId} · Week ${occurrence.weekNumber} · ${occurrence.date}`}>
    <Section title="Review exercise selection"><p>Select optional or alternating exercises before starting. Each selected occurrence receives its own frozen prescription snapshot.</p>
      <div className="card">{items.slice().sort((a,b) => a.orderIndex-b.orderIndex).map(item => {
        const id = item.sourceExerciseOccurrenceId, optional = item.selection !== "required";
        return <label key={id} style={{ display: "block", padding: 8 }}><input type="checkbox" disabled={!optional} checked={selectedIds.includes(id)} onChange={event => toggle(id, event.target.checked)} />
          {item.exerciseId} · track {item.trackId} · {item.selection}{item.alternateGroupId ? ` (${item.alternateGroupId})` : ""}{item.notes ? ` · ${item.notes}` : ""}
        </label>;
      })}</div>
      {definition.selectionMode === "choose_one" && <p className="muted">Choose-one workout: use the matching template to select one exercise, or add the intended alternative explicitly before confirmation.</p>}
      <button className="btn primary" onClick={() => void start()}>Start this planned workout</button>
      <Link className="btn" to="/mesocycles">Cancel</Link>
      {error && <p role="alert">{error}</p>}
    </Section>
  </Page>;
}

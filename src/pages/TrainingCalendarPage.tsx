import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Link } from "react-router-dom";
import { Page, Section } from "../components/Page";
import { db, type MesocycleOccurrence, type Session } from "../db";
import { localCalendarDateKey, readTrainingSchedulesForDates } from "../domain/schedule/trainingScheduleResolver";
import { addLocalCalendarDays, formatLocalDate, localWeekDateKeys } from "../domain/schedule/trainingCalendarDates";
import { summarizePrescription } from "../domain/mesocycle/contract";
import { useLocalTodayDate } from "../hooks/useLocalTodayDate";

const lifecycleLabel: Record<MesocycleOccurrence["status"], string> = {
  scheduled: "Scheduled", started: "In progress", completed: "Completed and associated", skipped: "Skipped", retired: "Retained from prior revision",
};

function localSessionDate(session: Session): string | undefined {
  return typeof session.endedAt === "number" && Number.isFinite(session.endedAt)
    ? localCalendarDateKey(new Date(session.endedAt)) : undefined;
}

export default function TrainingCalendarPage() {
  const today = useLocalTodayDate();
  const [anchorDate, setAnchorDate] = useState(today);
  const [selectedDate, setSelectedDate] = useState(today);
  const [planId, setPlanId] = useState("");
  const previousToday = useRef(today);
  useEffect(() => {
    const prior = previousToday.current;
    if (selectedDate === prior) {
      setAnchorDate(today);
      setSelectedDate(today);
    }
    previousToday.current = today;
  }, [selectedDate, today]);
  const weekDates = useMemo(() => localWeekDateKeys(anchorDate), [anchorDate]);
  const weekKey = weekDates.join("|");
  const records = useLiveQuery(async () => {
    const [plans, revisions, definitions, occurrences, sessions, exercises, tracks] = await Promise.all([
      db.mesocycles.toArray(), db.mesocycleRevisions.toArray(), db.mesocycleWorkoutDefinitions.toArray(),
      db.mesocycleOccurrences.toArray(), db.sessions.toArray(), db.exercises.toArray(), db.tracks.toArray(),
    ]);
    return { plans, revisions, definitions, occurrences, sessions, exercises, tracks };
  }, []);
  const resolutions = useLiveQuery(() => readTrainingSchedulesForDates(weekDates), [weekKey]);

  const plans = (records?.plans ?? []).slice().sort((a, b) => a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name));
  const selectedPlan = plans.find(plan => plan.id === planId) ?? plans.find(plan => plan.status === "active") ?? null;
  const resolutionByDate = useMemo(() => new Map((resolutions ?? []).map(row => [row.selectedLocalDate, row])), [resolutions]);
  const occurrenceByDate = useMemo(() => {
    const result = new Map<string, MesocycleOccurrence[]>();
    if (!selectedPlan || selectedPlan.status === "active") return result;
    for (const row of records?.occurrences ?? []) {
      if (row.mesocycleId !== selectedPlan.id || row.status === "retired") continue;
      const effective = row.revisionId === selectedPlan.currentRevisionId || row.status === "started" || row.status === "completed" || row.status === "skipped";
      if (!effective) continue;
      result.set(row.date, [...(result.get(row.date) ?? []), row]);
    }
    for (const rows of result.values()) rows.sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id));
    return result;
  }, [records?.occurrences, selectedPlan?.id, selectedPlan?.currentRevisionId, selectedPlan?.status]);

  const completedSessionsByDate = useMemo(() => {
    const result = new Map<string, Session[]>();
    for (const session of records?.sessions ?? []) {
      const date = localSessionDate(session);
      if (!date || session.deletedAt) continue;
      result.set(date, [...(result.get(date) ?? []), session]);
    }
    for (const sessions of result.values()) sessions.sort((a, b) => (a.endedAt ?? 0) - (b.endedAt ?? 0) || a.id.localeCompare(b.id));
    return result;
  }, [records?.sessions]);

  const todayDate = today;
  const planOccurrences = selectedPlan ? (records?.occurrences ?? []).filter(row => row.mesocycleId === selectedPlan.id) : [];
  const relevantOccurrences = planOccurrences.filter(row => row.status !== "retired" &&
    (row.revisionId === selectedPlan?.currentRevisionId || row.status === "started" || row.status === "completed" || row.status === "skipped"));
  const associatedCompleted = relevantOccurrences.filter(row => row.status === "completed" && !!row.sessionId).length;
  const skipped = relevantOccurrences.filter(row => row.status === "skipped").length;
  const futureScheduled = relevantOccurrences.filter(row => row.status === "scheduled" && row.date > todayDate).length;
  const pastUnresolved = relevantOccurrences.filter(row => row.status === "scheduled" && row.date < todayDate).length;
  const unassociatedCompleted = selectedPlan ? (records?.sessions ?? []).filter(session => {
    const date = localSessionDate(session);
    return !!date && !session.deletedAt && !session.plannedOccurrenceId && date >= selectedPlan.startDate && date <= selectedPlan.endDate;
  }).length : 0;

  const moveWeek = (amount: number) => {
    const next = addLocalCalendarDays(anchorDate, amount * 7);
    if (next) { setAnchorDate(next); setSelectedDate(next); }
  };
  const returnCurrentWeek = () => { setPlanId(""); setAnchorDate(today); setSelectedDate(today); };
  const choosePlan = (id: string) => {
    setPlanId(id);
    const chosen = plans.find(plan => plan.id === id);
    if (chosen && (today < chosen.startDate || today > chosen.endDate)) {
      setAnchorDate(chosen.startDate);
      setSelectedDate(chosen.startDate);
    } else {
      setAnchorDate(today);
      setSelectedDate(today);
    }
  };

  const renderSessionLink = (session: Session) => <Link className="btn small" to={`/session/${session.id}`}>Open completed workout in History</Link>;
  const renderOccurrence = (row: MesocycleOccurrence) => {
    const definition = records?.definitions.find(item => item.id === row.workoutDefinitionId);
    const linkedSession = (records?.sessions ?? []).find(session => session.id === row.sessionId);
    const prescriptionItems = row.exercisePrescriptions ?? definition?.exerciseOccurrences ?? [];
    const exerciseById = new Map((records?.exercises ?? []).map(exercise => [exercise.id, exercise]));
    const trackById = new Map((records?.tracks ?? []).map(track => [track.id, track]));
    return <article key={row.id} data-testid={`training-calendar-occurrence-${row.id}`} style={{ borderTop: "1px solid var(--border, rgba(127,127,127,.25))", padding: "10px 0", minWidth: 0 }}>
      <div style={{ fontWeight: 800, overflowWrap: "anywhere" }}>{definition?.name ?? "Planned workout unavailable"}</div>
      <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>{lifecycleLabel[row.status]} · Week {row.weekNumber} · Revision {records?.revisions.find(revision => revision.id === row.revisionId)?.revisionNumber ?? "unavailable"}</div>
      {row.status === "completed" && linkedSession ? <p>Performed: {linkedSession.templateName || "Completed workout"} · association established explicitly.</p> : null}
      {row.status === "started" && linkedSession ? <p>Started session: {linkedSession.templateName || "Workout in progress"}.</p> : null}
      {row.status === "completed" && linkedSession ? renderSessionLink(linkedSession) : null}
      {prescriptionItems.length ? <details style={{ marginTop: 6 }}><summary>Review planned exercise prescriptions ({prescriptionItems.length})</summary>
        <ol>{prescriptionItems.slice().sort((a, b) => a.orderIndex - b.orderIndex).map(item => <li key={"sourceExerciseOccurrenceId" in item ? item.sourceExerciseOccurrenceId : item.id} style={{ marginTop: 5, overflowWrap: "anywhere" }}>
          {exerciseById.get(item.exerciseId)?.name ?? "Exercise unavailable"} · {trackById.get(item.trackId)?.displayName ?? "Track unavailable"} · {item.selection} · {summarizePrescription(item.prescription)}{item.notes ? ` · ${item.notes}` : ""}
        </li>)}</ol>
      </details> : <p className="muted">No prescription details available.</p>}
    </article>;
  };

  return <Page title="Training Calendar" subtitle="Read-only planned and performed training review.">
    <Section title="Mesocycle and week">
      <div className="row" style={{ alignItems: "end", gap: 10, flexWrap: "wrap" }}>
        <label style={{ minWidth: 220, flex: "1 1 240px" }}>Review a mesocycle
          <select className="input" aria-label="Review a mesocycle" value={selectedPlan?.id ?? ""} onChange={event => choosePlan(event.target.value)}>
            <option value="">Current schedule</option>{plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name} · {plan.status}</option>)}
          </select>
        </label>
        <Link className="btn" to="/mesocycles">Manage mesocycles</Link>
      </div>
      {selectedPlan ? <div aria-label="Selected mesocycle" style={{ marginTop: 10 }}>
        <strong>{selectedPlan.name}</strong> · {selectedPlan.objective || "Objective not supplied"}<br />
        <span className="muted">{selectedPlan.startDate} – {selectedPlan.endDate} · {selectedPlan.weeks.length} weeks · {selectedPlan.status}</span>
      </div> : <p className="muted">No mesocycle selected. The canonical resolver shows the active weekly schedule when no active mesocycle governs a date.</p>}
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
        <button className="btn small" aria-label="Previous week" onClick={() => moveWeek(-1)}>‹ Previous week</button>
        <strong aria-live="polite">{formatLocalDate(weekDates[0], { month: "short", day: "numeric", year: "numeric" })} – {formatLocalDate(weekDates[6], { month: "short", day: "numeric", year: "numeric" })}</strong>
        <button className="btn small" aria-label="Next week" onClick={() => moveWeek(1)}>Next week ›</button>
      </div>
      <div style={{ display: "flex", justifyContent: "center", marginTop: 6 }}><button className="btn small" onClick={returnCurrentWeek}>Return to current week</button></div>
    </Section>

    {selectedPlan ? <Section title="Mesocycle progress" subtitle="Counts describe distinct occurrence and session records; they are not an adherence score.">
      <p aria-label="Mesocycle progress counts">Planned occurrences: {relevantOccurrences.length} (unique effective occurrence records). Explicitly associated completed occurrences: {associatedCompleted}. Skipped occurrences: {skipped}. Future scheduled occurrences: {futureScheduled}. Past scheduled occurrences without a recorded lifecycle update: {pastUnresolved}. Completed sessions in the mesocycle date range without an explicit planned occurrence link: {unassociatedCompleted}.</p>
      <p className="muted">Unassociated sessions are shown separately and do not imply substitution, missed training, or completion of a planned occurrence.</p>
    </Section> : null}

    <Section title="Weeks">
      <div style={{ display: "grid", gap: 8 }}>
        {weekDates.length !== 7 ? <p role="status">Local calendar dates could not be resolved.</p> : weekDates.filter(date => !selectedPlan || (date >= selectedPlan.startDate && date <= selectedPlan.endDate) || selectedPlan.status === "active").length === 0 ? <p>This week is outside the selected mesocycle. Choose another week to review its dates.</p> : weekDates.map(date => {
          const activeResolution = resolutionByDate.get(date);
          const historicalRows = occurrenceByDate.get(date) ?? [];
          const isHistoricalPlan = !!selectedPlan && selectedPlan.status !== "active";
          const occurrences = isHistoricalPlan ? historicalRows : (selectedPlan && activeResolution?.mesocycle?.id !== selectedPlan.id ? [] : (records?.occurrences ?? []).filter(row => activeResolution?.occurrences.some(resolved => resolved.occurrenceId === row.id)));
          const weekly = !selectedPlan || (selectedPlan.status === "active" && !activeResolution?.mesocycle);
          const resolution = activeResolution;
          const resolvedMesocycle = resolution?.source === "mesocycle" ? resolution.mesocycle : undefined;
          const selectedSessions = completedSessionsByDate.get(date) ?? [];
          const linkedIds = new Set(occurrences.map(row => row.sessionId).filter((id): id is string => !!id));
          const unassociated = selectedSessions.filter(session => !session.plannedOccurrenceId && !linkedIds.has(session.id));
          const weekNumber = selectedPlan?.weeks.find(week => week.startDate <= date && week.endDate >= date)?.number;
          const selected = selectedDate === date, isToday = today === date;
          return <details key={date} open={selected} data-testid={`training-calendar-day-${date}`} style={{ border: "1px solid var(--border, rgba(127,127,127,.3))", borderRadius: 10, padding: "8px 10px", minWidth: 0 }}>
            <summary onClick={() => setSelectedDate(date)} style={{ cursor: "pointer", overflowWrap: "anywhere" }}>
              <strong>{formatLocalDate(date, { weekday: "long", month: "short", day: "numeric" })}</strong>{isToday ? " · Today" : ""}{weekNumber ? ` · Week ${weekNumber}` : ""}{selected ? " · Selected" : ""}
            </summary>
            <div style={{ padding: "6px 0 0 16px", minWidth: 0 }}>
              {resolution?.source === "ambiguous" && !isHistoricalPlan ? <p role="status">Ambiguous schedule: multiple active mesocycles govern this date. No plan was selected.</p> : null}
              {!isHistoricalPlan && resolvedMesocycle && resolvedMesocycle.id === selectedPlan?.id ? <p className="muted">Plan week {resolvedMesocycle.weekNumber ?? "unavailable"} of {resolvedMesocycle.totalWeeks}{resolvedMesocycle.weekType === "recovery" ? " · Recovery week" : ""} · revision {resolvedMesocycle.currentRevisionNumber ?? "unavailable"}</p> : null}
              {occurrences.map(renderOccurrence)}
              {weekly && resolution?.source === "weekly_schedule" ? resolution.state === "recovery" ? <p>Explicit recovery day from the weekly schedule.</p> : resolution.weeklyEntry?.dayType === "training" ? <p>Planned: {resolution.weeklyEntry.sessionName || resolution.weeklyEntry.templateName || "Scheduled workout"}{resolution.weeklyEntry.focus ? ` · ${resolution.weeklyEntry.focus}` : ""} (weekly schedule).</p> : <p>No scheduled workout for this date.</p> : null}
              {!isHistoricalPlan && resolvedMesocycle && resolvedMesocycle.id === selectedPlan?.id && !occurrences.length ? <p>{resolution?.state === "recovery" ? "Explicit recovery week; no workout occurrence is scheduled for this date." : "No scheduled occurrence in the active mesocycle on this date."}</p> : null}
              {(!resolution || resolution.source === "none") && !isHistoricalPlan ? <p>No active mesocycle or weekly schedule governs this date.</p> : null}
              {selectedSessions.filter(session => session.plannedOccurrenceId && !linkedIds.has(session.id)).map(session => <p key={session.id}>Performed: {session.templateName || "Completed workout"} · occurrence link exists, but it is not part of this selected plan view. {renderSessionLink(session)}</p>)}
              {unassociated.map(session => <p key={session.id}>Completed but unassociated: {session.templateName || "Completed workout"}. Planned occurrence association is not established. {renderSessionLink(session)}</p>)}
              {selectedPlan && !occurrences.length && !selectedSessions.length && isHistoricalPlan ? <p className="muted">No recorded occurrence or completed workout for this date.</p> : null}
              {resolution?.limitations.map((limitation, index) => <p className="muted" key={`${date}-limitation-${index}`}>{limitation}</p>)}
            </div>
          </details>;
        })}
      </div>
    </Section>
  </Page>;
}

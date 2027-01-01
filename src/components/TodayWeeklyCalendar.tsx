import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { localCalendarDateKey, readTrainingSchedulesForDates, type TrainingScheduleResolution } from "../domain/schedule/trainingScheduleResolver";
import { addLocalCalendarDays, formatLocalDate, localWeekDateKeys } from "../domain/schedule/trainingCalendarDates";

function occurrenceSummary(resolution: TrainingScheduleResolution): string {
  if (resolution.source === "ambiguous") return "Ambiguous active plans";
  if (resolution.occurrences.length) return resolution.occurrences.map(row => `${row.workoutName} (${row.lifecycle})`).join("; ");
  if (resolution.state === "recovery") return "Recovery day";
  if (resolution.source === "weekly_schedule" && resolution.weeklyEntry?.dayType === "training") return resolution.weeklyEntry.sessionName ?? "Scheduled workout";
  return "No scheduled workout";
}

function shortDayStatus(resolution: TrainingScheduleResolution): string {
  if (resolution.source === "ambiguous") return "Review needed";
  if (resolution.state === "recovery") return "Recovery";
  if (resolution.occurrences.length > 1) return `${resolution.occurrences.length} workouts`;
  const lifecycle = resolution.occurrences[0]?.lifecycle;
  if (lifecycle === "started") return "In progress";
  if (lifecycle === "completed") return "Completed";
  if (lifecycle === "skipped") return "Skipped";
  if (lifecycle === "scheduled") return "Scheduled";
  if (resolution.weeklyEntry?.dayType === "training") return "Scheduled";
  return "No workout";
}

function lifecycleLabel(value: string): string {
  return value === "started" ? "In progress" : value === "completed" ? "Completed" : value === "skipped" ? "Skipped" : "Scheduled";
}

export default function TodayWeeklyCalendar() {
  const [now, setNow] = useState(() => new Date());
  const initialToday = localCalendarDateKey(now);
  const [selectedDate, setSelectedDate] = useState(initialToday);

  useEffect(() => {
    const previousToday = localCalendarDateKey(now);
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 50);
    const timer = window.setTimeout(() => {
      const nextNow = new Date();
      const nextToday = localCalendarDateKey(nextNow);
      setNow(nextNow);
      setSelectedDate(current => current === previousToday ? nextToday : current);
    }, Math.max(50, nextMidnight.getTime() - now.getTime()));
    return () => window.clearTimeout(timer);
  }, [now]);

  const todayDate = localCalendarDateKey(now);
  const weekDates = useMemo(() => localWeekDateKeys(selectedDate), [selectedDate]);
  const weekKey = weekDates.join("|");
  const resolutions = useLiveQuery(() => readTrainingSchedulesForDates(weekDates), [weekKey]);
  const resolutionByDate = useMemo(() => new Map((resolutions ?? []).map(row => [row.selectedLocalDate, row])), [resolutions]);
  const selectedResolution = resolutionByDate.get(selectedDate);
  const rangeLabel = weekDates.length === 7
    ? `${formatLocalDate(weekDates[0], { month: "short", day: "numeric", year: "numeric" })} – ${formatLocalDate(weekDates[6], { month: "short", day: "numeric", year: "numeric" })}`
    : "Local dates unavailable";

  const moveWeek = (amount: number) => {
    const next = addLocalCalendarDays(selectedDate, amount * 7);
    if (next) setSelectedDate(next);
  };

  return (
    <div className="card" data-testid="weekly-training-calendar" aria-label="Weekly training calendar" style={{ padding: 12, marginTop: 10, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, minWidth: 0 }}>
        <button type="button" className="btn small" aria-label="Previous week" onClick={() => moveWeek(-1)}>‹ <span className="calendar-nav-word">Previous</span></button>
        <div aria-live="polite" style={{ textAlign: "center", minWidth: 0, fontWeight: 800 }}>
          <div>Training week</div>
          <div className="muted" style={{ fontSize: 12, fontWeight: 600 }}>{rangeLabel}</div>
        </div>
        <button type="button" className="btn small" aria-label="Next week" onClick={() => moveWeek(1)}><span className="calendar-nav-word">Next</span> ›</button>
      </div>
      <div style={{ display: "flex", justifyContent: "center", marginTop: 6 }}>
        <button type="button" className="btn small" onClick={() => setSelectedDate(localCalendarDateKey(new Date()))}>Return to today</button>
      </div>

      <div role="grid" aria-label="Monday through Sunday" data-testid="weekly-calendar-grid" style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 4, marginTop: 10, minWidth: 0 }}>
        {weekDates.map(dateKey => {
          const resolution = resolutionByDate.get(dateKey);
          const isToday = dateKey === todayDate;
          const isSelected = dateKey === selectedDate;
          const summary = resolution ? occurrenceSummary(resolution) : "Loading schedule";
          const weekday = formatLocalDate(dateKey, { weekday: "short" });
          const dayNumber = formatLocalDate(dateKey, { day: "numeric" });
          const spokenDate = formatLocalDate(dateKey, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
          const ariaLabel = `${spokenDate}${isToday ? ", today" : ""}${isSelected ? ", selected" : ""}. ${resolution ? shortDayStatus(resolution) : "Loading schedule"}. ${summary}`;
          return <div role="gridcell" key={dateKey} style={{ minWidth: 0 }}>
            <button
              type="button"
              className="calendar-day-button"
              data-testid={`calendar-day-${dateKey}`}
              aria-label={ariaLabel}
              aria-pressed={isSelected}
              onClick={() => setSelectedDate(dateKey)}
              style={{
                minWidth: 0,
                width: "100%",
                minHeight: 88,
                padding: "5px 2px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 2,
                border: isSelected ? "2px solid var(--accent, #5a8dee)" : "1px solid var(--border, rgba(127,127,127,.35))",
                borderRadius: 8,
                background: isToday ? "var(--card-highlight, rgba(90,141,238,.12))" : "var(--card, transparent)",
                color: "inherit",
                cursor: "pointer",
                textAlign: "center",
                overflow: "hidden",
              }}
            >
              <span style={{ fontSize: 10, fontWeight: 800, lineHeight: 1.1 }}>{weekday}</span>
              <span style={{ fontSize: 15, fontWeight: 900, lineHeight: 1.1 }}>{dayNumber}</span>
              <span style={{ minHeight: 12, fontSize: 9, fontWeight: 800, lineHeight: 1.1 }}>{isToday ? "Today" : isSelected ? "Selected" : " "}</span>
              <span title={summary} style={{ width: "100%", fontSize: 9, lineHeight: 1.15, overflow: "hidden", display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflowWrap: "anywhere" }}>{resolution ? shortDayStatus(resolution) : "Loading"}</span>
            </button>
          </div>;
        })}
      </div>

      <div data-testid="selected-calendar-day-detail" aria-live="polite" style={{ marginTop: 10, minWidth: 0 }}>
        {!selectedResolution ? <div className="muted">Resolving selected date…</div> : selectedDate === todayDate ? <>
          <div style={{ fontWeight: 850 }}>{formatLocalDate(selectedDate, { weekday: "long", month: "long", day: "numeric", year: "numeric" })} · Today</div>
          <div className="muted" style={{ marginTop: 3 }}>Today's schedule and workout actions are shown below.</div>
        </> : <>
          <div style={{ fontWeight: 850 }}>{formatLocalDate(selectedDate, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}{selectedDate === todayDate ? " · Today" : ""}</div>
          {selectedResolution.mesocycle ? <div className="muted" style={{ marginTop: 2 }}>{selectedResolution.mesocycle.name} · Week {selectedResolution.mesocycle.weekNumber ?? "—"} of {selectedResolution.mesocycle.totalWeeks}</div> : null}
          {selectedResolution.source === "ambiguous" ? <div role="status" style={{ marginTop: 4 }}>Ambiguous schedule: multiple active mesocycles cover this date. No plan was selected.</div> : null}
          {selectedResolution.state === "recovery" ? <div style={{ marginTop: 4 }}><strong>Recovery day</strong> · Explicitly designated by the {selectedResolution.source === "mesocycle" ? "mesocycle" : "weekly schedule"}.</div> : null}
          {selectedResolution.occurrences.length ? <ul style={{ margin: "5px 0 0", paddingLeft: 20, overflowWrap: "anywhere" }}>
            {selectedResolution.occurrences.map(row => <li key={row.occurrenceId} style={{ marginTop: 3 }}>
              <strong>{row.workoutName}</strong> — {lifecycleLabel(row.lifecycle)}; week {row.weekNumber}; revision {row.revisionNumber ?? "unavailable"}
              {row.associatedSessionId ? <span className="muted"> · explicitly linked session</span> : null}
            </li>)}
          </ul> : selectedResolution.source === "mesocycle" && selectedResolution.state !== "recovery" ? <div style={{ marginTop: 4 }}>No workout scheduled in the active mesocycle on this date. The weekly schedule does not apply.</div> : selectedResolution.source === "weekly_schedule" && selectedResolution.weeklyEntry?.dayType === "training" ? <div style={{ marginTop: 4 }}><strong>{selectedResolution.weeklyEntry.sessionName}</strong>{selectedResolution.weeklyEntry.focus ? ` · ${selectedResolution.weeklyEntry.focus}` : ""} <span className="muted">— Scheduled weekly assignment</span></div> : selectedResolution.source === "none" ? <div style={{ marginTop: 4 }}>No scheduled workout. This is not classified as a rest day.</div> : null}
          {selectedResolution.unlinkedCompletedSessions.length ? <div style={{ marginTop: 6 }}><strong>Completed separately, not linked to a planned workout</strong>
            <ul style={{ margin: "3px 0 0", paddingLeft: 20 }}>{selectedResolution.unlinkedCompletedSessions.map(row => <li key={row.sessionId}>{row.workoutName}</li>)}</ul>
          </div> : null}
          {selectedResolution.limitations.map((text, index) => <div key={index} role="status" className="muted" style={{ marginTop: 3 }}>{text}</div>)}
        </>}
      </div>
      <style>{`
        @media (max-width: 430px) {
          .calendar-nav-word { display: none; }
          .calendar-day-button { min-height: 84px !important; }
        }
      `}</style>
    </div>
  );
}

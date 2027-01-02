import { useEffect, useState } from "react";
import { localCalendarDateKey } from "../domain/schedule/trainingScheduleResolver";

/** Keeps a mounted view aligned with the user's local calendar date. */
export function useLocalTodayDate(): string {
  const [today, setToday] = useState(() => localCalendarDateKey(new Date()));

  useEffect(() => {
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 50);
    const timer = window.setTimeout(() => setToday(localCalendarDateKey(new Date())), Math.max(50, nextMidnight.getTime() - now.getTime()));
    return () => window.clearTimeout(timer);
  }, [today]);

  return today;
}

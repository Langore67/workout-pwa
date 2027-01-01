import { localCalendarDateKey } from "./trainingScheduleResolver";

/** Parse a local calendar date at noon to avoid DST transitions near midnight. */
export function localDateFromKey(dateKey: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

export function addLocalCalendarDays(dateKey: string, amount: number): string | null {
  const date = localDateFromKey(dateKey);
  if (!date || !Number.isInteger(amount)) return null;
  date.setDate(date.getDate() + amount);
  return localCalendarDateKey(date);
}

/** Return the Monday of the selected date's Monday-start week. */
export function mondayStartDateKey(dateKey: string): string | null {
  const date = localDateFromKey(dateKey);
  if (!date) return null;
  const mondayOffset = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - mondayOffset);
  return localCalendarDateKey(date);
}

export function localWeekDateKeys(dateKey: string): string[] {
  const monday = mondayStartDateKey(dateKey);
  if (!monday) return [];
  return Array.from({ length: 7 }, (_, index) => addLocalCalendarDays(monday, index)!).filter(Boolean);
}

export function formatLocalDate(dateKey: string, options: Intl.DateTimeFormatOptions = {}): string {
  const date = localDateFromKey(dateKey);
  if (!date) return dateKey;
  return new Intl.DateTimeFormat(undefined, options).format(date);
}

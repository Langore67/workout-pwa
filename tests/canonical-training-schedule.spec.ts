import { expect, test } from "@playwright/test";
import { resetDexieDb } from "./helpers/dbSeed";

test("canonical resolver gives an active mesocycle precedence and keeps lifecycle evidence explicit", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const { resolveTrainingScheduleForDate } = await import("/src/domain/schedule/trainingScheduleResolver.ts");
    const date = "2032-01-07";
    const plan: any = { id: "plan-a", sourceId: "source-a", name: "M1 Synthetic", objective: "Muscle acquisition", startDate: "2032-01-05", endDate: "2032-01-11", status: "active", currentRevisionId: "rev-2", createdAt: 1, updatedAt: 1, weeks: [{ number: 1, startDate: "2032-01-05", endDate: "2032-01-11", type: "training" }] };
    const revisions: any[] = [{ id: "rev-1", mesocycleId: "plan-a", revisionNumber: 1 }, { id: "rev-2", mesocycleId: "plan-a", revisionNumber: 2 }];
    const definitions: any[] = [
      { id: "def-old", revisionId: "rev-1", name: "Old scheduled", sourceId: "old", selectionMode: "all", exerciseOccurrences: [] },
      { id: "def-started", revisionId: "rev-1", name: "Started before revision", sourceId: "started", selectionMode: "all", exerciseOccurrences: [] },
      { id: "def-current", revisionId: "rev-2", name: "Current workout", sourceId: "current", selectionMode: "all", exerciseOccurrences: [] },
    ];
    const occurrences: any[] = [
      { id: "old-scheduled", mesocycleId: "plan-a", revisionId: "rev-1", workoutDefinitionId: "def-old", date, weekNumber: 1, orderIndex: 0, status: "scheduled" },
      { id: "old-started", mesocycleId: "plan-a", revisionId: "rev-1", workoutDefinitionId: "def-started", date, weekNumber: 1, orderIndex: 1, status: "started", sessionId: "session-started" },
      { id: "new-current", mesocycleId: "plan-a", revisionId: "rev-2", workoutDefinitionId: "def-current", date, weekNumber: 1, orderIndex: 2, status: "scheduled" },
    ];
    const weeklySchedule: any = { id: "weekly", active: true, entries: [{ dayOfWeek: 1, dayType: "training", sessionName: "Legacy conflicting workout" }], createdAt: 1, updatedAt: 1 };
    return resolveTrainingScheduleForDate({ selectedLocalDate: date, weeklySchedule, plans: [plan], revisions, definitions, occurrences, sessions: [] });
  });
  expect(result.source).toBe("mesocycle");
  expect(result.occurrences.map(row => [row.occurrenceId, row.lifecycle])).toEqual([["old-started", "started"], ["new-current", "scheduled"]]);
  expect(result.occurrences[0].associatedSessionId).toBe("session-started");
  expect(result.weeklyEntry).toBeUndefined();
  expect(result.limitations.some(item => item.includes("non-current revision"))).toBe(true);
});

test("resolver uses weekly fallback only without an active governing mesocycle and reports ambiguity", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const { resolveTrainingScheduleForDate } = await import("/src/domain/schedule/trainingScheduleResolver.ts");
    const date = "2032-01-07";
    const schedule: any = { id: "weekly", active: true, entries: Array.from({ length: 7 }, (_, i) => ({ dayOfWeek: i + 1, dayType: i === 3 ? "recovery" : "training", sessionName: `Day ${i + 1}` })), createdAt: 1, updatedAt: 1 };
    const makePlan = (id: string): any => ({ id, sourceId: id, name: id, startDate: "2032-01-05", endDate: "2032-01-11", status: "active", currentRevisionId: `${id}-rev`, createdAt: 1, updatedAt: 1, weeks: [{ number: 1, startDate: "2032-01-05", endDate: "2032-01-11", type: "training" }] });
    const fallback = resolveTrainingScheduleForDate({ selectedLocalDate: date, weeklySchedule: schedule, plans: [] });
    const ambiguous = resolveTrainingScheduleForDate({ selectedLocalDate: date, weeklySchedule: schedule, plans: [makePlan("a"), makePlan("b")] });
    const governedEmpty = resolveTrainingScheduleForDate({ selectedLocalDate: date, weeklySchedule: schedule, plans: [makePlan("empty")] });
    const recovery = resolveTrainingScheduleForDate({ selectedLocalDate: "2032-01-08", weeklySchedule: schedule, plans: [] });
    const sessionDate = new Date(2032, 0, 7, 23, 59, 0).getTime();
    const unlinked = resolveTrainingScheduleForDate({ selectedLocalDate: date, plans: [], sessions: [{ id: "completed-unlinked", templateName: "Different completed workout", startedAt: sessionDate - 3600000, endedAt: sessionDate }] as any });
    return { fallback, ambiguous, governedEmpty, recovery, unlinked };
  });
  expect(result.fallback.source).toBe("weekly_schedule");
  expect(result.fallback.weeklyEntry?.sessionName).toBe("Day 3");
  expect(result.ambiguous.source).toBe("ambiguous");
  expect(result.ambiguous.state).toBe("ambiguous");
  expect(result.ambiguous.weeklyEntry).toBeUndefined();
  expect(result.governedEmpty.source).toBe("mesocycle");
  expect(result.governedEmpty.state).toBe("no_scheduled_occurrence");
  expect(result.governedEmpty.weeklyEntry).toBeUndefined();
  expect(result.recovery.state).toBe("recovery");
  expect(result.unlinked.unlinkedCompletedSessions.map(row => row.sessionId)).toEqual(["completed-unlinked"]);
  expect(result.unlinked.occurrences).toHaveLength(0);
});

test("Today's Actions is the first Start section and retains existing shortcuts", async ({ page }) => {
  await resetDexieDb(page);
  await page.goto("/");
  await expect(page.getByText("Today's Actions", { exact: true })).toHaveCount(1);
  const order = await page.evaluate(() => {
    const main = document.querySelector(".page-body");
    return main ? [...main.querySelectorAll(".section")].map(section => section.textContent?.trim().slice(0, 60)) : [];
  });
  expect(order[0]).toContain("Today's Actions");
  expect(order.findIndex(text => text?.includes("Coach Dashboard"))).toBeGreaterThan(0);
  await expect(page.getByTestId("start-today-actions").getByRole("button", { name: /Start Empty Workout/ })).toBeVisible();
  await expect(page.getByTestId("start-today-actions").getByRole("button", { name: /Import Activity/ })).toBeVisible();
});

import { expect, test, type Page } from "@playwright/test";
import { resetDexieDb } from "./helpers/dbSeed";

test.use({ timezoneId: "America/New_York" });

async function localDates(page: Page) {
  return page.evaluate(async () => {
    const schedule = await import("/src/domain/schedule/trainingScheduleResolver.ts");
    const calendar = await import("/src/domain/schedule/trainingCalendarDates.ts");
    const today = schedule.localCalendarDateKey(new Date());
    return { today, prior: calendar.addLocalCalendarDays(today, -1)!, future: calendar.addLocalCalendarDays(today, 2)! };
  });
}

async function seedPlan(page: Page, status: "active" | "completed" = "active") {
  const dates = await localDates(page);
  await page.evaluate(async ({ dates, status }) => {
    const db = (window as any).__db;
    const add = async (name: string, value: any) => db[name].put(value);
    const calendar = await import("/src/domain/schedule/trainingCalendarDates.ts");
    const start = calendar.addLocalCalendarDays(dates.today, -7)!;
    const end = calendar.addLocalCalendarDays(dates.today, 49)!;
    const plan = { id: "calendar-plan", sourceId: "plan-source", name: status === "active" ? "Eight Week Strength Plan" : "Historical Muscle Plan", objective: "Muscle acquisition", startDate: start, endDate: end, status, currentRevisionId: "calendar-revision", createdAt: 1, updatedAt: 1,
      weeks: Array.from({ length: 8 }, (_, index) => ({ number: index + 1, startDate: calendar.addLocalCalendarDays(start, index * 7)!, endDate: calendar.addLocalCalendarDays(start, index * 7 + 6)!, type: "training" })) };
    await add("app_meta", { key: "training.schedule.v1", valueJson: JSON.stringify({ id: "weekly-conflict", active: true, createdAt: 1, updatedAt: 1, entries: Array.from({ length: 7 }, (_, index) => ({ dayOfWeek: index + 1, dayType: "training", sessionName: `Conflicting weekly plan ${index + 1}` })) }), updatedAt: 1 });
    await add("mesocycles", plan);
    await add("mesocycleRevisions", { id: "calendar-revision", mesocycleId: plan.id, revisionNumber: 2, sourceRevisionId: "rev-2", contentFingerprint: "synthetic", importedAt: 1, formatVersion: 1 });
    await add("exercises", { id: "exercise-private-id", name: "Barbell Back Squat", equipmentTags: ["barbell"], createdAt: 1 });
    await add("tracks", { id: "track-private-id", exerciseId: "exercise-private-id", trackType: "strength", displayName: "Strength", trackingMode: "weightedReps", warmupSetsDefault: 0, workingSetsDefault: 3, repMin: 5, repMax: 8, restSecondsDefault: 180, weightJumpDefault: 5, createdAt: 1 });
    await add("mesocycleWorkoutDefinitions", { id: "calendar-workout-definition", revisionId: "calendar-revision", sourceId: "source-workout", name: "Lower Strength A — Long Display Name", selectionMode: "all", exerciseOccurrences: [] });
    await db.mesocycleOccurrences.bulkPut([
      { id: "occ-completed", mesocycleId: plan.id, revisionId: "calendar-revision", workoutDefinitionId: "calendar-workout-definition", sourceOccurrenceId: "source-completed", weekNumber: 2, date: dates.today, status: "completed", sessionId: "session-associated", orderIndex: 0, exercisePrescriptions: [{ sourceExerciseOccurrenceId: "source-exercise", exerciseId: "exercise-private-id", trackId: "track-private-id", orderIndex: 0, selection: "required", prescription: { workingSets: { status: "specified", value: 3, source: "program" }, repMin: { status: "specified", value: 5, source: "program" }, repMax: { status: "specified", value: 8, source: "program" } } }] },
      { id: "occ-skipped", mesocycleId: plan.id, revisionId: "calendar-revision", workoutDefinitionId: "calendar-workout-definition", sourceOccurrenceId: "source-skipped", weekNumber: 2, date: dates.today, status: "skipped", orderIndex: 1, exercisePrescriptions: [] },
      { id: "occ-started", mesocycleId: plan.id, revisionId: "calendar-revision", workoutDefinitionId: "calendar-workout-definition", sourceOccurrenceId: "source-started", weekNumber: 2, date: dates.today, status: "started", sessionId: "session-in-progress", orderIndex: 2, exercisePrescriptions: [] },
      { id: "occ-future", mesocycleId: plan.id, revisionId: "calendar-revision", workoutDefinitionId: "calendar-workout-definition", sourceOccurrenceId: "source-future", weekNumber: 2, date: dates.future, status: "scheduled", orderIndex: 0, exercisePrescriptions: [] },
      { id: "occ-past", mesocycleId: plan.id, revisionId: "calendar-revision", workoutDefinitionId: "calendar-workout-definition", sourceOccurrenceId: "source-past", weekNumber: 1, date: dates.prior, status: "scheduled", orderIndex: 0, exercisePrescriptions: [] },
    ]);
    const todayStamp = new Date(`${dates.today}T15:00:00`).getTime();
    await db.sessions.bulkPut([
      { id: "session-associated", templateName: "Performed Lower Strength A", plannedOccurrenceId: "occ-completed", mesocycleRevisionId: "calendar-revision", plannedAssociationMode: "frozen_at_start", startedAt: todayStamp - 3600000, endedAt: todayStamp },
      { id: "session-in-progress", templateName: "Lower Strength A in progress", plannedOccurrenceId: "occ-started", mesocycleRevisionId: "calendar-revision", plannedAssociationMode: "frozen_at_start", startedAt: todayStamp - 1800000 },
      { id: "session-unassociated", templateName: "Performed Upper B", startedAt: todayStamp - 7200000, endedAt: todayStamp + 60000 },
      { id: "session-unassociated-second", templateName: "Performed Core Work", startedAt: todayStamp - 9000000, endedAt: todayStamp + 120000 },
    ]);
  }, { dates, status });
  return dates;
}

async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const db = (window as any).__db;
    return JSON.stringify(Object.fromEntries(await Promise.all(db.tables.map(async (table: any) => [table.name, await table.toArray()]))));
  });
}

test("Start and Templates both reach the dedicated calendar without a new primary tab", async ({ page }) => {
  await resetDexieDb(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: "View Training Calendar" }).click();
  await expect(page).toHaveURL(/\/training-calendar$/);
  await expect(page.getByRole("heading", { name: "Training Calendar" })).toBeVisible();
  await page.goto("/templates");
  await page.getByRole("button", { name: "Training Calendar" }).click();
  await expect(page).toHaveURL(/\/training-calendar$/);
  await page.goto("/training-calendar");
  await expect(page.getByRole("heading", { name: "Training Calendar" })).toBeVisible();
});

test("active plan shows explicit planned/completed states, revision, prescriptions and defined progress counts read-only", async ({ page }) => {
  await resetDexieDb(page);
  await page.goto("/training-calendar");
  const dates = await seedPlan(page);
  await page.reload();
  await expect(page.getByText("Eight Week Strength Plan", { exact: true })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Conflicting weekly plan");
  await expect(page.getByTestId("training-calendar-occurrence-occ-completed")).toContainText("Completed and associated");
  await expect(page.getByTestId("training-calendar-occurrence-occ-completed")).toContainText("Performed Lower Strength A");
  await expect(page.getByTestId("training-calendar-occurrence-occ-skipped")).toContainText("Skipped");
  await expect(page.getByTestId("training-calendar-occurrence-occ-started")).toContainText("In progress");
  await expect(page.getByTestId("training-calendar-occurrence-occ-started")).toContainText("Lower Strength A in progress");
  await expect(page.getByLabel("Mesocycle progress counts")).toContainText("Planned occurrences: 5");
  await expect(page.getByLabel("Mesocycle progress counts")).toContainText("Explicitly associated completed occurrences: 1");
  await expect(page.getByLabel("Mesocycle progress counts")).toContainText("Skipped occurrences: 1");
  await expect(page.getByLabel("Mesocycle progress counts")).toContainText("Future scheduled occurrences: 1");
  await expect(page.getByLabel("Mesocycle progress counts")).toContainText("Past scheduled occurrences without a recorded lifecycle update: 1");
  await expect(page.getByLabel("Mesocycle progress counts")).toContainText("Completed sessions in the mesocycle date range without an explicit planned occurrence link: 2");
  await expect(page.getByText("Completed but unassociated: Performed Upper B")).toBeVisible();
  await expect(page.getByText("Completed but unassociated: Performed Core Work")).toBeVisible();
  const details = page.getByTestId("training-calendar-occurrence-occ-completed").getByText(/Review planned exercise prescriptions/);
  await details.click();
  await expect(page.getByTestId("training-calendar-occurrence-occ-completed")).toContainText("Barbell Back Squat");
  await expect(page.getByTestId("training-calendar-occurrence-occ-completed")).toContainText("Strength");
  const historyLink = page.getByRole("link", { name: "Open completed workout in History" }).first();
  await expect(historyLink).toHaveAttribute("href", "/session/session-associated");
  const before = await snapshot(page);
  await page.getByRole("button", { name: "Previous week" }).click();
  await page.getByRole("button", { name: "Next week" }).click();
  await page.getByRole("button", { name: "Return to current week" }).click();
  expect(await snapshot(page)).toBe(before);
  expect(dates.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test("historical mesocycle can be reviewed without activating it or changing stored status", async ({ page }) => {
  await resetDexieDb(page);
  await page.goto("/training-calendar");
  const dates = await seedPlan(page, "completed");
  await page.reload();
  await page.getByLabel("Review a mesocycle").selectOption("calendar-plan");
  await expect(page.getByText("Historical Muscle Plan", { exact: true })).toBeVisible();
  await expect(page.getByTestId("training-calendar-occurrence-occ-completed")).toBeVisible();
  expect(await page.evaluate(() => (window as any).__db.mesocycles.get("calendar-plan").then((row: any) => row.status))).toBe("completed");
  expect(await page.locator("body").evaluate(element => element.scrollWidth <= window.innerWidth)).toBeTruthy();
  expect(dates.today).toBeTruthy();
});

test("mobile calendar keeps long plan and workout names readable without UUIDs or horizontal overflow", async ({ page }) => {
  await resetDexieDb(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/training-calendar");
  await seedPlan(page);
  await page.reload();
  await expect(page.getByTestId("training-calendar-occurrence-occ-completed").getByText("Lower Strength A — Long Display Name")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("exercise-private-id");
  await expect(page.locator("body")).not.toContainText("track-private-id");
  expect(await page.locator("body").evaluate(element => element.scrollWidth <= window.innerWidth)).toBeTruthy();
});

test("empty active-plan dates do not fall back to a conflicting weekly workout; overlapping plans stay ambiguous", async ({ page }) => {
  await resetDexieDb(page);
  await page.goto("/training-calendar", { waitUntil: "domcontentloaded" });
  const dates = await seedPlan(page);
  await page.reload();
  const emptyDate = await page.evaluate(async (today: string) => (await import("/src/domain/schedule/trainingCalendarDates.ts")).addLocalCalendarDays(today, 1), dates.today);
  const emptyDay = page.getByTestId(`training-calendar-day-${emptyDate}`);
  await emptyDay.locator("summary").click();
  await expect(emptyDay).toContainText("No scheduled occurrence in the active mesocycle on this date.");
  await expect(emptyDay).not.toContainText("Conflicting weekly plan");
  await page.evaluate(async () => {
    const db = (window as any).__db;
    const source = await db.mesocycles.get("calendar-plan");
    await db.mesocycles.put({ ...source, id: "overlap-plan", sourceId: "overlap-source", name: "Overlapping active plan", createdAt: 2 });
  });
  await page.reload();
  await expect(page.getByTestId(`training-calendar-day-${dates.today}`).getByText("Ambiguous schedule: multiple active mesocycles govern this date. No plan was selected.")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Conflicting weekly plan");
});

test("without an active mesocycle, the existing weekly schedule remains authoritative", async ({ page }) => {
  await resetDexieDb(page);
  const { today } = await localDates(page);
  await page.evaluate(async (today: string) => {
    const db = (window as any).__db;
    const day = new Date(`${today}T12:00:00`).getDay() || 7;
    const entries = Array.from({ length: 7 }, (_, index) => ({ dayOfWeek: index + 1, dayType: "recovery", sessionName: `Weekly recovery ${index + 1}` }));
    entries[day - 1] = { dayOfWeek: day, dayType: "training", sessionName: "Weekly fallback workout" };
    await db.app_meta.put({ key: "training.schedule.v1", valueJson: JSON.stringify({ id: "fallback-schedule", active: true, createdAt: 1, updatedAt: 1, entries }), updatedAt: 1 });
  }, today);
  await page.goto("/training-calendar", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId(`training-calendar-day-${today}`)).toContainText("Weekly fallback workout");
  await expect(page.getByTestId(`training-calendar-day-${today}`)).not.toContainText("No active mesocycle or weekly schedule governs this date.");
});

test("explicit recovery and an empty training date remain different states", async ({ page }) => {
  await resetDexieDb(page);
  await page.goto("/training-calendar", { waitUntil: "domcontentloaded" });
  const dates = await seedPlan(page);
  await page.evaluate(async () => {
    const db = (window as any).__db;
    const plan = await db.mesocycles.get("calendar-plan");
    const weeks = plan.weeks.map((week: any, index: number) => index === 2 ? { ...week, type: "recovery" } : week);
    await db.mesocycles.put({ ...plan, weeks });
  });
  await page.reload();
  const emptyTrainingDate = await page.evaluate(async (today: string) => (await import("/src/domain/schedule/trainingCalendarDates.ts")).addLocalCalendarDays(today, 1), dates.today);
  const emptyRecoveryDate = await page.evaluate(async (today: string) => (await import("/src/domain/schedule/trainingCalendarDates.ts")).addLocalCalendarDays(today, 7), dates.today);
  const emptyTrainingDay = page.getByTestId(`training-calendar-day-${emptyTrainingDate}`);
  await emptyTrainingDay.locator("summary").click();
  await expect(emptyTrainingDay).toContainText("No scheduled occurrence in the active mesocycle on this date.");
  await page.getByRole("button", { name: "Next week" }).click();
  const emptyRecoveryDay = page.getByTestId(`training-calendar-day-${emptyRecoveryDate}`);
  await emptyRecoveryDay.locator("summary").click();
  await expect(emptyRecoveryDay).toContainText("Explicit recovery week; no workout occurrence is scheduled for this date.");
});

test("an open full calendar rolls selected Today from Sunday to Monday at local midnight", async ({ page }) => {
  await page.clock.install({ time: new Date("2027-01-03T23:50:00-05:00") });
  await resetDexieDb(page);
  await page.goto("/training-calendar", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("training-calendar-day-2027-01-03")).toContainText("Today");
  await page.clock.pauseAt(new Date("2027-01-03T23:59:59.500-05:00"));
  await page.clock.fastForward(2_000);
  await page.clock.runFor(1_000);
  await page.clock.resume();
  await expect(page.getByTestId("training-calendar-day-2027-01-04")).toContainText("Today");
  await expect(page.getByTestId("training-calendar-day-2027-01-04")).toHaveAttribute("open", "");
});

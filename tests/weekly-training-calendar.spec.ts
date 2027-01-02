import { expect, test, type Page } from "@playwright/test";
import { resetDexieDb } from "./helpers/dbSeed";

test.use({ timezoneId: "America/New_York" });

async function dateKeys(page: Page) {
  return page.evaluate(async () => {
    const { localCalendarDateKey } = await import("/src/domain/schedule/trainingScheduleResolver.ts");
    const { localWeekDateKeys } = await import("/src/domain/schedule/trainingCalendarDates.ts");
    const today = localCalendarDateKey(new Date());
    return { today, week: localWeekDateKeys(today) };
  });
}

async function seedCurrentWeekAuthority(page: Page) {
  return page.evaluate(async () => {
    const { localCalendarDateKey } = await import("/src/domain/schedule/trainingScheduleResolver.ts");
    const { localWeekDateKeys } = await import("/src/domain/schedule/trainingCalendarDates.ts");
    const db = (window as any).__db;
    const today = localCalendarDateKey(new Date());
    const week = localWeekDateKeys(today);
    const weekday = new Date(`${today}T12:00:00`).getDay() || 7;
    const detailDate = (await import("/src/domain/schedule/trainingCalendarDates.ts")).addLocalCalendarDays(today, weekday <= 5 ? 1 : -1)!;
    const emptyDate = (await import("/src/domain/schedule/trainingCalendarDates.ts")).addLocalCalendarDays(today, weekday <= 5 ? 2 : -2)!;
    const schedule = { id: "synthetic-weekly", active: true, createdAt: 1, updatedAt: 1,
      entries: Array.from({ length: 7 }, (_, index) => ({ dayOfWeek: index + 1, dayType: "training", sessionName: `Legacy ${index + 1}` })) };
    await db.app_meta.put({ key: "training.schedule.v1", valueJson: JSON.stringify(schedule), updatedAt: 1 });
    await db.mesocycles.put({ id: "calendar-plan", sourceId: "calendar-plan-source", name: "Synthetic Muscle Plan", objective: "Muscle acquisition", startDate: week[0], endDate: week[6], status: "active", currentRevisionId: "calendar-rev", createdAt: 1, updatedAt: 1,
      weeks: [{ number: 3, startDate: week[0], endDate: week[6], type: "training" }] });
    await db.mesocycleRevisions.put({ id: "calendar-rev", mesocycleId: "calendar-plan", revisionNumber: 2, createdAt: 1 });
    for (const [id, name] of [["calendar-def-scheduled", "Mesocycle Long Upper Name for Wrapping"], ["calendar-def-started", "Started session"], ["calendar-def-completed", "Completed session"], ["calendar-def-skipped", "Skipped session"], ["calendar-def-other-a", "Other planned workout A"], ["calendar-def-other-b", "Other planned workout B"]]) {
      await db.mesocycleWorkoutDefinitions.put({ id, mesocycleId: "calendar-plan", revisionId: "calendar-rev", name, sourceId: id, selectionMode: "all", exerciseOccurrences: [] });
    }
    const occurrenceRows = [
      { id: "calendar-occ-scheduled", workoutDefinitionId: "calendar-def-scheduled", status: "scheduled", orderIndex: 0 },
      { id: "calendar-occ-started", workoutDefinitionId: "calendar-def-started", status: "started", sessionId: "calendar-session-started", orderIndex: 1 },
      { id: "calendar-occ-completed", workoutDefinitionId: "calendar-def-completed", status: "completed", sessionId: "calendar-session-completed", orderIndex: 2 },
      { id: "calendar-occ-skipped", workoutDefinitionId: "calendar-def-skipped", status: "skipped", orderIndex: 3 },
    ];
    for (const row of occurrenceRows) await db.mesocycleOccurrences.put({ ...row, mesocycleId: "calendar-plan", revisionId: "calendar-rev", weekNumber: 3, date: today, exercisePrescriptions: [] });
    await db.mesocycleOccurrences.bulkPut([
      { id: "calendar-occ-other-a", mesocycleId: "calendar-plan", workoutDefinitionId: "calendar-def-other-a", revisionId: "calendar-rev", weekNumber: 3, date: detailDate, status: "scheduled", orderIndex: 0, exercisePrescriptions: [] },
      { id: "calendar-occ-other-b", mesocycleId: "calendar-plan", workoutDefinitionId: "calendar-def-other-b", revisionId: "calendar-rev", weekNumber: 3, date: detailDate, status: "scheduled", orderIndex: 1, exercisePrescriptions: [] },
    ]);
    const timestamp = new Date(`${today}T15:00:00`).getTime();
    await db.sessions.put({ id: "calendar-unlinked-import", templateName: "Imported, not associated", startedAt: timestamp - 3600000, endedAt: timestamp });
    return { today, week, weekday, detailDate, emptyDate };
  });
}

test("week starts Monday across month/year and DST boundaries using local calendar arithmetic", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const dates = await import("/src/domain/schedule/trainingCalendarDates.ts");
    return {
      yearBoundary: dates.localWeekDateKeys("2027-01-01"),
      dstBefore: dates.addLocalCalendarDays("2027-03-13", 1),
      dstAfter: dates.addLocalCalendarDays("2027-03-14", 1),
      monthBoundary: dates.localWeekDateKeys("2027-05-01"),
    };
  });
  expect(result.yearBoundary).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  expect(result.dstBefore).toBe("2027-03-14");
  expect(result.dstAfter).toBe("2027-03-15");
  expect(result.monthBoundary).toEqual(["2027-04-26", "2027-04-27", "2027-04-28", "2027-04-29", "2027-04-30", "2027-05-01", "2027-05-02"]);
});

test("defaults to today, navigates weeks and returns to today without changing database state", async ({ page }) => {
  await resetDexieDb(page);
  await page.goto("/");
  await expect(page.getByTestId("weekly-calendar-grid").getByRole("gridcell")).toHaveCount(7);
  const { today, week } = await dateKeys(page);
  await expect(page.getByTestId(`calendar-day-${today}`)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("weekly-calendar-grid").getByTestId(`calendar-day-${week[0]}`)).toBeVisible();
  await expect(page.getByTestId("selected-calendar-day-detail")).not.toContainText("Resolving selected date");
  await page.waitForTimeout(400);
  const before = await page.evaluate(async () => {
    const db = (window as any).__db, rows: Record<string, unknown[]> = {};
    for (const table of db.tables) rows[table.name] = await table.toArray();
    // Start's independent Coach comparison snapshot may finish during initial load;
    // exclude that existing non-calendar writer from the navigation invariance check.
    rows.app_meta = (rows.app_meta as any[]).filter(row => row.key !== "coach.comparisonSnapshot.v1");
    return JSON.stringify(rows);
  });
  const todayAction = await page.getByTestId("today-scheduled-workout").innerText();
  await page.getByRole("button", { name: "Previous week" }).click();
  const previous = await page.locator("[data-testid^='calendar-day-'][aria-pressed='true']").getAttribute("data-testid");
  expect(previous).toBe(`calendar-day-${await page.evaluate(async (key: string) => (await import("/src/domain/schedule/trainingCalendarDates.ts")).addLocalCalendarDays(key, -7), today)}`);
  await page.getByRole("button", { name: "Next week" }).click();
  await expect(page.getByTestId(`calendar-day-${today}`)).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Return to today" }).click();
  await expect(page.getByTestId(`calendar-day-${today}`)).toHaveAttribute("aria-pressed", "true");
  const after = await page.evaluate(async () => {
    const db = (window as any).__db, rows: Record<string, unknown[]> = {};
    for (const table of db.tables) rows[table.name] = await table.toArray();
    rows.app_meta = (rows.app_meta as any[]).filter(row => row.key !== "coach.comparisonSnapshot.v1");
    return JSON.stringify(rows);
  });
  expect(after).toBe(before);
  await expect(page.getByTestId("today-scheduled-workout")).toBeVisible();
  const actionAfter = await page.getByTestId("today-scheduled-workout").innerText();
  expect(actionAfter.replace(/\s+/g, " ").trim()).toBe(todayAction.replace(/\s+/g, " ").trim());
});

test("open Start page rolls local Today and workout actions across Sunday midnight", async ({ page }) => {
  const initialTime = new Date("2027-01-03T23:50:00-05:00");
  const beforeMidnight = new Date("2027-01-03T23:59:59.500-05:00");
  await page.clock.install({ time: initialTime });
  await resetDexieDb(page);
  await page.goto("/");
  await page.evaluate(async () => {
    const db = (window as any).__db;
    const entries = Array.from({ length: 7 }, (_, index) => ({
      dayOfWeek: index + 1,
      dayType: "training",
      sessionName: index === 6 ? "Sunday Workout" : index === 0 ? "Monday Workout" : `Workout ${index + 1}`,
    }));
    await db.app_meta.put({
      key: "training.schedule.v1",
      valueJson: JSON.stringify({ id: "midnight-rollover", active: true, entries, createdAt: 1, updatedAt: 1 }),
      updatedAt: 1,
    });
  });
  await page.reload();

  const sunday = page.getByTestId("today-scheduled-workout");
  await expect(sunday).toContainText("2027-01-03");
  await expect(sunday).toContainText("Sunday Workout");
  await expect(page.getByTestId("calendar-day-2027-01-03")).toContainText("Today");
  await page.clock.pauseAt(beforeMidnight);

  const before = await page.evaluate(async () => {
    const db = (window as any).__db, rows: Record<string, unknown[]> = {};
    for (const table of db.tables) rows[table.name] = await table.toArray();
    rows.app_meta = (rows.app_meta as any[]).filter(row => row.key !== "coach.comparisonSnapshot.v1");
    return JSON.stringify(rows);
  });

  await page.clock.fastForward(2_000);
  await page.clock.runFor(1_000);
  await page.clock.resume();

  await expect(page.getByTestId("calendar-day-2027-01-04")).toContainText("Today");
  await expect(page.getByTestId("calendar-day-2027-01-04")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("selected-calendar-day-detail")).toContainText("Monday, January 4, 2027 · Today");
  await expect(page.getByTestId("today-scheduled-workout")).toContainText("2027-01-04");
  await expect(page.getByTestId("today-scheduled-workout")).toContainText("Monday Workout");
  await expect(page.getByTestId("today-scheduled-workout")).not.toContainText("Sunday Workout");

  const after = await page.evaluate(async () => {
    const db = (window as any).__db, rows: Record<string, unknown[]> = {};
    for (const table of db.tables) rows[table.name] = await table.toArray();
    rows.app_meta = (rows.app_meta as any[]).filter(row => row.key !== "coach.comparisonSnapshot.v1");
    return JSON.stringify(rows);
  });
  expect(after).toBe(before);
});

test("calendar resolves every day through mesocycle authority and keeps occurrence/history states separate", async ({ page }) => {
  await resetDexieDb(page);
  await page.goto("/");
  const seeded = await seedCurrentWeekAuthority(page);
  await page.reload();
  const selected = page.getByTestId("selected-calendar-day-detail");
  await expect(selected).toContainText("Today's schedule and workout actions are shown below");
  const todayActions = page.getByTestId("today-scheduled-workout");
  await expect(todayActions).toContainText("Synthetic Muscle Plan");
  await expect(todayActions).toContainText("Week 3 of 1");
  await expect(todayActions).toContainText("Mesocycle Long Upper Name for Wrapping");
  await expect(todayActions).toContainText("started");
  await expect(todayActions).toContainText("completed");
  await expect(todayActions).toContainText("skipped");
  await expect(todayActions).toContainText("Imported, not associated");
  await expect(todayActions).toContainText("not linked to a planned occurrence");
  await expect(page.getByText("Mesocycle Long Upper Name for Wrapping", { exact: true })).toHaveCount(1);
  await expect(selected).not.toContainText(`Legacy ${seeded.weekday}`);

  await page.getByTestId(`calendar-day-${seeded.detailDate}`).click();
  await expect(selected).toContainText("Other planned workout A");
  await expect(selected).toContainText("Other planned workout B");
  await expect(selected).toContainText("revision 2");
  await expect(selected.getByRole("listitem")).toHaveCount(2);
  await page.getByTestId(`calendar-day-${seeded.emptyDate}`).click();
  await expect(selected).toContainText("No workout scheduled in the active mesocycle");
  await expect(selected).not.toContainText("Legacy");
  await expect(selected.getByRole("button")).toHaveCount(0);
  await expect(page.getByTestId("today-scheduled-workout")).toContainText("Mesocycle Long Upper Name for Wrapping");
});

test("weekly fallback outside active mesocycle coverage and explicit recovery remain distinct", async ({ page }) => {
  await resetDexieDb(page);
  await page.goto("/");
  const seeded = await page.evaluate(async () => {
    const { localCalendarDateKey } = await import("/src/domain/schedule/trainingScheduleResolver.ts");
    const { addLocalCalendarDays, localWeekDateKeys } = await import("/src/domain/schedule/trainingCalendarDates.ts");
    const db = (window as any).__db, today = localCalendarDateKey(new Date()), week = localWeekDateKeys(today);
    const todayDow = new Date(`${today}T12:00:00`).getDay() || 7;
    const recoveryDow = todayDow === 7 ? 6 : 7;
    const previousWeek = localWeekDateKeys(addLocalCalendarDays(today, -7)!);
    await db.mesocycles.put({ id: "out-of-range-active-plan", sourceId: "out-of-range-source", name: "Previous active plan", startDate: previousWeek[0], endDate: previousWeek[6], status: "active", currentRevisionId: "out-of-range-revision", createdAt: 1, updatedAt: 1, weeks: [{ number: 1, startDate: previousWeek[0], endDate: previousWeek[6], type: "training" }] });
    const entries = Array.from({ length: 7 }, (_, i) => ({ dayOfWeek: i + 1, dayType: i + 1 === recoveryDow ? "recovery" : "training", sessionName: `Weekly ${i + 1}` }));
    await db.app_meta.put({ key: "training.schedule.v1", valueJson: JSON.stringify({ id: "weekly-only", active: true, entries, createdAt: 1, updatedAt: 1 }), updatedAt: 1 });
    return { today, week, todayDow, recoveryDow };
  });
  await page.reload();
  await expect(page.getByTestId("today-scheduled-workout")).toContainText(`Weekly ${seeded.todayDow}`);
  const recovery = seeded.week[seeded.recoveryDow - 1];
  await page.getByTestId(`calendar-day-${recovery}`).click();
  await expect(page.getByTestId("selected-calendar-day-detail")).toContainText("Explicitly designated by the weekly schedule");
});

test("iPhone-sized calendar remains within viewport and exposes full names accessibly", async ({ page }) => {
  await resetDexieDb(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await seedCurrentWeekAuthority(page);
  await page.reload();
  const day = await dateKeys(page);
  const button = page.getByTestId(`calendar-day-${day.today}`);
  await expect(button).toContainText("Today");
  await expect(button).toHaveAttribute("aria-label", /Mesocycle Long Upper Name for Wrapping/);
  const widths = await page.evaluate(() => ({ viewport: window.innerWidth, page: document.documentElement.scrollWidth, calendar: document.querySelector('[data-testid="weekly-training-calendar"]')?.getBoundingClientRect().width }));
  expect(widths.page).toBeLessThanOrEqual(widths.viewport);
  expect(widths.calendar).toBeLessThanOrEqual(widths.viewport);
});

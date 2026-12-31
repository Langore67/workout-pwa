import { expect, test, type Page } from "@playwright/test";
import { resetDexieDb } from "./helpers/dbSeed";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:5173/";
const AS_OF = Date.parse("2026-12-30T18:00:00.000Z");
const SESSION_ID = "ifb043-session-detail-synthetic";

async function goto(page: Page, path: string) {
  await page.goto(new URL(path, BASE_URL).toString(), { waitUntil: "domcontentloaded" });
}

async function seedReconciliationSession(page: Page, sessionId = SESSION_ID) {
  return page.evaluate(async ({ sessionId, asOf }) => {
    const db = (window as any).__db;
    const exerciseNames = [
      ["ifb043-lat", "Lat Pulldown"], ["ifb043-curl", "DB Biceps Curl"],
      ["ifb043-left", "Cable Lateral Raise Left"], ["ifb043-right", "Cable Lateral Raise Right"],
      ["ifb043-straight", "Straight Arm Cable Pulldown"], ["ifb043-other", "Structured Accessory"],
      ["ifb043-legacy", "Legacy Row"],
    ];
    const tracks = exerciseNames.map(([id, name]) => ({
      id: `track-${id}`, exerciseId: id, displayName: name, trackType: "strength", trackingMode: "weightedReps",
      warmupSetsDefault: 0, workingSetsDefault: 3, repMin: 6, repMax: 12, restSecondsDefault: 90, createdAt: 1,
    }));
    await db.exercises.bulkAdd(exerciseNames.map(([id, name]) => ({ id, name, normalizedName: name.toLowerCase(), equipmentTags: [], metricMode: "reps", createdAt: 1 })));
    await db.tracks.bulkAdd(tracks);
    await db.sessions.add({ id: sessionId, startedAt: asOf - 7_200_000, endedAt: asOf - 3_600_000, templateName: "Synthetic evidence review" });
    const items: any[] = [];
    const sets: any[] = [];
    const productive = { objective: "ordinary", exposure: "productive", executionStandard: { kind: "unknown" } };
    const addSet = (key: string, trackId: string, setType = "working", structured = false) => {
      const set: any = { id: key, sessionId, trackId, setType, weight: 80, reps: 8, createdAt: asOf - 4_000_000 + sets.length, completedAt: asOf - 3_900_000 + sets.length };
      if (structured) {
        const itemId = `item-${key}`;
        items.push({ id: itemId, sessionId, trackId, orderIndex: items.length, createdAt: set.createdAt, trainingIntent: { contractVersion: "1.0.0", exerciseId: tracks.find((track) => track.id === trackId)?.exerciseId, designation: productive } });
        set.sessionItemId = itemId;
        set.trainingIntent = { contractVersion: "1.0.0", occurrenceId: itemId, snapshot: { capturedAt: asOf - 3_800_000, operation: "completion", context: { exerciseId: tracks.find((track) => track.id === trackId)?.exerciseId, set: { setType }, track: { trackType: "strength" }, performedExercise: productive } } };
      }
      sets.push(set);
    };
    for (let i = 0; i < 3; i++) addSet(`lat-${i + 1}`, "track-ifb043-lat", "working", true);
    for (let i = 0; i < 2; i++) addSet(`curl-${i + 1}`, "track-ifb043-curl", "working", true);
    addSet("left-set", "track-ifb043-left", "working", true);
    addSet("right-set", "track-ifb043-right", "working", true);
    for (let i = 0; i < 12; i++) addSet(`structured-${i + 1}`, i % 2 ? "track-ifb043-straight" : "track-ifb043-other", "working", true);
    for (let i = 0; i < 5; i++) addSet(`legacy-${i + 1}`, "track-ifb043-legacy");
    sets.push({ id: "unresolved-structured-warmup", sessionId, trackId: "track-ifb043-straight", setType: "warmup", weight: 30, reps: 12, createdAt: asOf - 3_700_000, completedAt: asOf - 3_600_000, trainingIntent: { contractVersion: "1.0.0", occurrenceId: "missing-occurrence" } });
    addSet("legacy-warmup", "track-ifb043-legacy", "warmup");
    await db.sessionItems.bulkAdd(items);
    await db.sets.bulkAdd(sets);
    return { setCount: sets.length, itemCount: items.length };
  }, { sessionId, asOf: AS_OF });
}

test("Session Detail generates and copies selected-session evidence without database writes", async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__ifb043Clipboard = "";
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { (window as any).__ifb043Clipboard = text; } } });
  });
  await goto(page, "/");
  await resetDexieDb(page);
  const seeded = await seedReconciliationSession(page);
  expect(seeded).toEqual({ setCount: 26, itemCount: 19 });
  await goto(page, `/session/${SESSION_ID}`);
  const details = page.getByTestId("session-evidence-diagnostics");
  await expect(details).toBeVisible();
  await expect(details).not.toHaveAttribute("open", "");
  await details.locator("summary").click();

  const before = await page.evaluate(async () => JSON.stringify(await Promise.all((window as any).__db.tables.map(async (table: any) => [table.name, (await table.toArray()).slice().sort((a: any, b: any) => JSON.stringify(a).localeCompare(JSON.stringify(b)))]))));
  await page.getByRole("button", { name: "Generate Evidence Report" }).click();
  const summary = page.getByTestId("evidence-reconciliation-summary");
  await expect(summary).toContainText("Total persisted sets: 26");
  await expect(summary).toContainText("Warmup sets: 2");
  await expect(summary).toContainText("Working sets: 24");
  await expect(summary).toContainText("Training Exposure qualifying sets: 24");
  await expect(summary).toContainText("Structured working-set rows: 19");
  await expect(summary).toContainText("Other structured evidence rows: 1");
  await expect(summary).toContainText("Legacy or unspecified-intent rows: 6");
  await expect(summary).toContainText("Unresolved or ambiguous context: 1");
  await page.getByRole("button", { name: "Copy Evidence Reconciliation" }).click();

  const copied = await page.evaluate(() => (window as any).__ifb043Clipboard as string);
  expect(JSON.stringify(JSON.parse(copied), null, 2)).toBe(copied);
  const report = JSON.parse(copied);
  expect(report.scope).toMatchObject({ sessionId: SESSION_ID, population: "all persisted set rows for selected session" });
  expect(report.rows.find((row: any) => row.setId === "left-set")).toMatchObject({ exerciseName: "Cable Lateral Raise Left", trackName: "Cable Lateral Raise Left", side: "left" });
  expect(report.rows.find((row: any) => row.setId === "right-set")).toMatchObject({ exerciseName: "Cable Lateral Raise Right", trackName: "Cable Lateral Raise Right", side: "right" });
  expect(report.rows.find((row: any) => row.setId === "unresolved-structured-warmup")).toMatchObject({ setType: "warmup", intent: { source: "invalid_structured" }, timestamp: { provenance: "unknown" } });
  expect(report.rows.find((row: any) => row.setId === "legacy-1").timestamp.provenance).toBe("unknown");

  const after = await page.evaluate(async () => JSON.stringify(await Promise.all((window as any).__db.tables.map(async (table: any) => [table.name, (await table.toArray()).slice().sort((a: any, b: any) => JSON.stringify(a).localeCompare(JSON.stringify(b)))]))));
  expect(after).toBe(before);
});

test("changing sessions clears prior reconciliation before another report is generated", async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__ifb043Clipboard = "";
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { (window as any).__ifb043Clipboard = text; } } });
  });
  await goto(page, "/");
  await resetDexieDb(page);
  const seeded = await page.evaluate(async () => {
    const db = (window as any).__db;
    for (const [suffix, name] of [["one", "Session One Exercise"], ["two", "Session Two Exercise"]]) {
      const exerciseId = `switch-ex-${suffix}`;
      const trackId = `switch-track-${suffix}`;
      const sessionId = `switch-session-${suffix}`;
      await db.exercises.add({ id: exerciseId, name, normalizedName: name.toLowerCase(), metricMode: "reps", equipmentTags: [], createdAt: 1 });
      await db.tracks.add({ id: trackId, exerciseId, displayName: name, trackType: "strength", trackingMode: "weightedReps", createdAt: 1 });
      await db.sessions.add({ id: sessionId, templateName: name, startedAt: 10, endedAt: 20 });
      await db.sets.add({ id: `set-${suffix}`, sessionId, trackId, createdAt: 11, completedAt: 20, setType: "working", weight: 20, reps: 8 });
    }
    return { first: "switch-session-one", second: "switch-session-two" };
  });
  await goto(page, `/session/${seeded.first}`);
  let details = page.getByTestId("session-evidence-diagnostics");
  await details.locator("summary").click();
  await page.getByRole("button", { name: "Generate Evidence Report" }).click();
  await expect(page.getByTestId("evidence-reconciliation-summary")).toContainText("Total persisted sets: 1");

  await goto(page, `/session/${seeded.second}`);
  details = page.getByTestId("session-evidence-diagnostics");
  await expect(details).not.toHaveAttribute("open", "");
  await expect(page.getByTestId("evidence-reconciliation-summary")).toHaveCount(0);
  await details.locator("summary").click();
  await page.getByRole("button", { name: "Generate Evidence Report" }).click();
  await expect(page.getByTestId("evidence-reconciliation-summary")).toContainText("Total persisted sets: 1");
  await page.getByRole("button", { name: "Copy Evidence Reconciliation" }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse((window as any).__ifb043Clipboard).scope.sessionId)).toBe(seeded.second);
  expect(await page.evaluate(() => (window as any).__ifb043Clipboard.includes("Session One Exercise"))).toBe(false);
});

if (process.env.IRONFORGE_PRODUCTION_BUILD_TESTS === "1") {
  test("deployed production build redirects /dev and does not expose developer diagnostics", async ({ page }) => {
    await goto(page, "/dev");
    await expect(page).toHaveURL(new URL("/", BASE_URL).toString());
    await expect(page.getByRole("heading", { name: "DEV Diagnostics" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  });
}

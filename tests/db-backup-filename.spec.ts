import { expect, test } from "@playwright/test";
test("full database backup filename uses local date and time", async ({ page }) => {
  await page.goto("/");
  const filename = await page.evaluate(async () => {
    const { buildFullBackupFilename } = await import("/src/dbBackup.ts");
    return buildFullBackupFilename(new Date(2026, 11, 18, 5, 3, 27));
  });
  expect(filename).toBe("2026-12-18_050327_workoutapp.json");
});

test("legacy backup filenames remain acceptable because restore consumes backup JSON contents", async ({ page }) => {
  await page.goto("/export");
  page.on("dialog", (dialog) => dialog.accept());
  const payload = {
    meta: { app: "WorkOut App", backupVersion: 3, exportedAt: "2026-12-17T19:58:26.545Z", dbName: "workout_mvp_db", tableNames: ["exercises", "tracks", "sessions", "sets"] },
    tables: {
      exercises: [{ id: "legacy-backup-exercise", name: "Legacy Backup Import Check", normalizedName: "legacy backup import check", equipmentTags: [], createdAt: 1 }],
      tracks: [], sessions: [], sets: [],
    },
  };
  await page.locator('input[type="file"][accept="application/json"]').setInputFiles({
    name: "workoutapp_backup_2026-12-17_195826.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(payload)),
  });
  await page.waitForFunction(async () => {
    const db = (window as any).__db;
    return !!db && !!(await db.exercises.get("legacy-backup-exercise"));
  });
  await expect(page.getByRole("heading", { name: "Export", exact: true })).toBeVisible();
});

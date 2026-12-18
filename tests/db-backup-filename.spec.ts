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
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const { restoreDbFromJsonText } = await import("/src/dbBackup.ts");
    const payload = {
      meta: { app: "WorkOut App", backupVersion: 3, exportedAt: "2026-12-17T19:58:26.545Z", dbName: "workout_mvp_db", tableNames: ["exercises", "tracks", "sessions", "sets"] },
      tables: { exercises: [], tracks: [], sessions: [], sets: [] },
    };
    const legacyNamedFile = new File([JSON.stringify(payload)], "workoutapp_backup_2026-12-17_195826.json", { type: "application/json" });
    await restoreDbFromJsonText(await legacyNamedFile.text());
    return legacyNamedFile.name;
  });
  expect(result).toBe("workoutapp_backup_2026-12-17_195826.json");
});

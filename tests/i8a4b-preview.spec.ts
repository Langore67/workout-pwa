import { expect, test, type Page } from "@playwright/test";

const run = `IF 4b ${Date.now().toString(36)}`;

async function createTemplateThroughUi(page: Page, name: string, exercise: string) {
  await page.getByRole("link", { name: "Templates", exact: true }).click();
  page.once("dialog", dialog => dialog.accept(name));
  await page.getByRole("button", { name: "New Template", exact: true }).click();
  const editor = page.getByRole("dialog");
  await expect(editor.getByText(`Edit: ${name}`)).toBeVisible();
  await editor.getByPlaceholder(/Search exercises/i).fill(exercise);
  await editor.getByRole("button", { name: "Add", exact: true }).first().click();
  await expect(editor.getByText(exercise, { exact: true }).first()).toBeVisible();
  await editor.getByRole("button", { name: "Add another occurrence" }).click();

  const itemDetails = editor.getByText("Structured prescription");
  await itemDetails.first().click();
  await itemDetails.nth(1).click();
  for (const [index, sets] of [2, 4].entries()) {
    await editor.getByLabel("Working sets source").nth(index).selectOption("value");
    await editor.getByRole("spinbutton", { name: "Working sets" }).nth(index).fill(String(sets));
    await editor.getByRole("button", { name: "Save prescription" }).nth(index).click();
  }
  await editor.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
}

async function readSessionRows(page: Page, sessionId: string) {
  return page.evaluate(async (id: string) => {
    const request = indexedDB.open("workout_mvp_db");
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const read = (table: string) => new Promise<any[]>((resolve, reject) => {
      const tx = database.transaction(table, "readonly");
      const rows = tx.objectStore(table).getAll();
      rows.onsuccess = () => resolve(rows.result as any[]);
      rows.onerror = () => reject(rows.error);
    });
    const [items, sets, sessions, prs] = await Promise.all([
      read("sessionItems"), read("sets"), read("sessions"), read("trackPrs"),
    ]);
    database.close();
    return {
      items: items.filter(row => row.sessionId === id).sort((a, b) => a.orderIndex - b.orderIndex),
      sets: sets.filter(row => row.sessionId === id),
      session: sessions.find(row => row.id === id),
      prCount: prs.length,
    };
  }, sessionId);
}

test("Preview UI freezes repeated prescriptions, isolates adjustments and keeps plans out of completed evidence", async ({ page }) => {
  const template = `${run} M1`;
  const exercise = `${run} Press`;
  await page.goto("/");
  await expect(page.getByTestId("gym-coach-handoff")).toBeVisible();
  await createTemplateThroughUi(page, template, exercise);

  await page.getByRole("link", { name: "Start", exact: true }).click();
  await page.locator('[data-testid^="start-template-"]').filter({ hasText: template }).click();
  await page.getByRole("button", { name: "Start Workout", exact: true }).click();
  await expect(page).toHaveURL(/\/gym\//);
  await expect(page.getByText("Gym Mode")).toBeVisible();
  const sessionId = new URL(page.url()).pathname.split("/").pop()!;
  let rows = await readSessionRows(page, sessionId);
  expect(rows.items).toHaveLength(2);
  expect(new Set(rows.items.map(item => item.id)).size).toBe(2);
  expect(rows.items.map(item => item.prescriptionSnapshot.prescription.workingSets.value)).toEqual([2, 4]);
  expect(rows.items.every(item => item.prescriptionSnapshot.templateId && item.templateItemId)).toBe(true);
  expect(rows.sets.filter(set => set.setType === "warmup")).toHaveLength(4);
  expect(rows.sets.filter(set => set.setType === "working")).toHaveLength(6);
  expect(rows.sets.every(set => !set.completedAt && rows.items.some(item => item.id === set.sessionItemId))).toBe(true);
  expect(rows.session.endedAt).toBeUndefined();
  expect(rows.prCount).toBe(0);

  const adjustments = page.locator('[data-testid^="session-prescription-adjustment:"]');
  const firstAdjustment = adjustments.first();
  await firstAdjustment.locator("summary").click();
  await firstAdjustment.getByLabel("Working sets adjustment").selectOption("value");
  await firstAdjustment.getByLabel("Working sets adjustment value").fill("1");
  await firstAdjustment.getByRole("button", { name: "Save session targets" }).click();
  await expect.poll(async () => (await readSessionRows(page, sessionId)).items[0].prescriptionAdjustments.length).toBe(1);
  rows = await readSessionRows(page, sessionId);
  expect(rows.sets.filter(set => set.setType === "working")).toHaveLength(5);
  expect(rows.sets.filter(set => set.setType === "warmup")).toHaveLength(4);

  // Edit the template through its normal editor after the workout has started.
  await page.getByRole("link", { name: "Templates", exact: true }).click();
  await page.getByRole("button", { name: template, exact: true }).click();
  const editor = page.getByRole("dialog");
  await editor.getByText("Structured prescription").first().click();
  await editor.getByLabel("Working sets source").first().selectOption("value");
  await editor.getByRole("spinbutton", { name: "Working sets" }).first().fill("0");
  await editor.getByRole("button", { name: "Save prescription" }).first().click();
  await editor.getByRole("button", { name: "Done", exact: true }).click();

  await page.getByRole("link", { name: "Start", exact: true }).click();
  await page.getByRole("button", { name: /Continue Session/ }).click();
  await expect(page.getByText("Gym Mode")).toBeVisible();
  const resumedAdjustments = page.locator('[data-testid^="session-prescription-adjustment:"]');
  const resumedFirstAdjustment = resumedAdjustments.first();
  await resumedFirstAdjustment.locator("summary").click();
  await resumedFirstAdjustment.getByLabel("Working sets adjustment").selectOption("original");
  await resumedFirstAdjustment.getByRole("button", { name: "Save session targets" }).click();
  await expect.poll(async () => (await readSessionRows(page, sessionId)).items[0].prescriptionAdjustments.length).toBe(2);

  await page.reload();
  await expect(page.getByText("Gym Mode")).toBeVisible();
  rows = await readSessionRows(page, sessionId);
  expect(rows.items.map(item => item.prescriptionSnapshot.prescription.workingSets.value)).toEqual([2, 4]);
  expect(rows.items[0].prescriptionAdjustments).toHaveLength(2);
  expect(rows.sets.filter(set => set.setType === "warmup")).toHaveLength(4);
  expect(rows.sets.filter(set => set.setType === "working")).toHaveLength(6);
  expect(rows.sets.every(set => !set.completedAt)).toBe(true);

  await page.getByRole("link", { name: "Start", exact: true }).click();
  const handoff = page.getByTestId("gym-coach-handoff");
  await expect(handoff).toBeVisible();
  await expect(handoff).toContainText("Coach context current", { timeout: 45_000 });
  await handoff.getByRole("button", { name: "Advanced / Preview" }).click();
  const exportText = await handoff.getByLabel("Gym Coach Handoff preview").inputValue();
  expect(exportText).toContain("IF WORKOUT VERSION 2 RETURN CONTRACT");
  expect(exportText).toContain("Planned Workout Templates");
  expect(exportText).toContain(template);
  expect(exportText).toContain('"workingSets":{"status":"value","value":0,"source":"template_override"}');
});

import { expect, test } from "@playwright/test";

const shortName = "Upper A";
const longName = "2027 M1 Tuesday Lower A Strength and Accessory Session";

async function seedTemplates(page: import("@playwright/test").Page) {
  await page.goto("/templates", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!(window as any).__db);
  await page.evaluate(async ({ shortName, longName }) => {
    const db = (window as any).__db;
    const now = Date.now();
    await db.folders.add({ id: "layout-folder", name: "Programmed Sessions Folder", orderIndex: 0, createdAt: now });
    await db.templates.bulkAdd([
      { id: "layout-short", name: shortName, folderId: "layout-folder", createdAt: now },
      { id: "layout-long", name: longName, folderId: "layout-folder", createdAt: now + 1 },
    ]);
  }, { shortName, longName });
  await page.reload();
  await expect(page.getByText("Manage Templates")).toBeVisible();
}

test("mobile template names, folder selector, rename and actions fit without overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedTemplates(page);

  for (const name of [shortName, longName]) {
    const row = page.locator(".template-management-row").filter({ has: page.getByRole("button", { name, exact: true }) });
    const nameControl = row.getByRole("button", { name, exact: true });
    await expect(nameControl).toBeVisible();
    await expect(row.getByRole("button", { name: "Rename template" })).toBeVisible();
    await expect(row.getByRole("button", { name: "Actions" })).toBeVisible();
    const geometry = await row.evaluate((element) => {
      const title = element.firstElementChild!.getBoundingClientRect();
      const folder = element.querySelector(".template-folder-select")!.getBoundingClientRect();
      const name = element.querySelector("[role=button]")!;
      return {
        titleBottom: title.bottom,
        folderTop: folder.top,
        folderWidth: folder.width,
        viewport: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
        wordBreak: getComputedStyle(name).wordBreak,
      };
    });
    expect(geometry.folderTop).toBeGreaterThanOrEqual(geometry.titleBottom - 1);
    expect(geometry.folderWidth).toBeGreaterThan(300);
    expect(geometry.wordBreak).toBe("normal");
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.viewport);
  }
});

test("desktop keeps the folder selector beside the template name", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedTemplates(page);
  const row = page.locator(".template-management-row").filter({ has: page.getByRole("button", { name: longName, exact: true }) });
  const positions = await row.evaluate((element) => {
    const title = element.firstElementChild!.getBoundingClientRect();
    const folder = element.querySelector(".template-folder-select")!.getBoundingClientRect();
    return { titleRight: title.right, folderLeft: folder.left, folderTop: folder.top, titleTop: title.top };
  });
  expect(positions.folderLeft).toBeGreaterThanOrEqual(positions.titleRight - 1);
  expect(Math.abs(positions.folderTop - positions.titleTop)).toBeLessThan(24);
});

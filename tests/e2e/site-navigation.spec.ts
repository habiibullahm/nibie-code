import { expect, test } from "@playwright/test";

// The shared @nibie/ui header: an inline "Primary" menu from 1024px up, and below that a "Menu" button that opens
// the same links in a native popover sheet (#nibie-menu). Escape closes the sheet and keeps focus on the button.
for (const width of [320, 390]) {
  for (const route of ["/", "/docs", "/privacy"]) {
    test(`mobile navigation on ${route} at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(route);
      const header = page.getByRole("banner");
      const toggle = header.getByRole("button", { name: "Menu", exact: true });
      const sheet = page.locator("#nibie-menu");
      await expect(page.getByRole("link", { name: "Workbench", exact: true })).toHaveCount(0);
      await expect(header.getByRole("link", { name: "Docs", exact: true })).toBeHidden();
      await page.screenshot({ path: testInfo.outputPath("mobile-header.png"), animations: "disabled" });
      await toggle.click();
      await expect(sheet).toBeVisible();
      await expect(sheet.getByRole("link", { name: "Try the demo", exact: true })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath("mobile-menu.png"), animations: "disabled" });
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      await expect(toggle).toBeFocused();
      await toggle.press("Enter");
      await expect(sheet).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(sheet.getByRole("link", { name: "Features", exact: true })).toBeFocused();
      await sheet.getByRole("link", { name: "Docs", exact: true }).click();
      await expect(page).toHaveURL(/\/docs$/);
      await expect(sheet).toBeHidden();
      await page.setViewportSize({ width: 1024, height: 900 });
      await expect(toggle).toBeHidden();
      await expect(header.getByRole("navigation", { name: "Primary", exact: true }).getByRole("link", { name: "Docs", exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "Workbench", exact: true })).toHaveCount(0);
    });
  }
}

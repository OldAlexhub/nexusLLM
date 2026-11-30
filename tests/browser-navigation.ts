import type { Page } from "@playwright/test";
export async function openWorkspaceTools(page: Page) {
  const details = page.locator(".advanced-navigation");
  await details.waitFor({ state: "visible" });
  if ((await details.getAttribute("open")) === null)
    await details.locator("summary").click();
}

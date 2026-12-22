// Pictures of every block card and ready-made design, for reviewers. CI attaches them to each run.
import { test } from "@playwright/test";

test("block and design previews", async ({ page }) => {
  await page.goto("/");
  await page.waitForSelector("#cards .card");
  const out = "test-results/previews";
  for (const look of ["light", "dark"]) {
    await page.click(`#look-${look}`);
    const cards = page.locator("#cards .card");
    for (let i = 0; i < (await cards.count()); i++) {
      const name = (await cards.nth(i).locator("small").evaluate((el) => el.previousSibling?.textContent ?? "")).trim();
      await cards.nth(i).screenshot({ path: `${out}/blocks-${look}/${String(i).padStart(2, "0")}-${name.replace(/\W+/g, "-")}.png` });
    }
  }
  await page.click("#look-light");
  await page.click("#tab-Designs");
  const designs = page.locator("#cards .card");
  for (let i = 0; i < (await designs.count()); i++) await designs.nth(i).screenshot({ path: `${out}/designs/${String(i).padStart(2, "0")}.png` });
  await page.screenshot({ path: `${out}/designer.png` });
});

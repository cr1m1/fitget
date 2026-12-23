// Pictures of every block card and ready-made design, for reviewers. CI attaches them to each run.
import { expect, test } from "@playwright/test";

test("block and design previews", async ({ page }) => {
  await page.goto("/");
  await page.waitForSelector("#cards .card");
  const out = "test-results/previews";
  for (const look of ["light", "dark"]) {
    await page.click(`#look-${look}`);
    for (const tab of ["Blocks", "Designs"]) {
      await page.click(`#tab-${tab}`);
      const cards = page.locator("#cards .card");
      // One-line text is never cut off, in any block or ready-made design.
      const cut = await cards.locator(".widget p").evaluateAll((all) => all.filter((p) => p.scrollHeight > p.clientHeight + 2 || (getComputedStyle(p).whiteSpace === "nowrap" && p.scrollWidth > p.clientWidth + 1))
        .map((p) => `${p.closest<HTMLElement>(".card")?.dataset.name ?? ""}: ${p.textContent}`));
      expect(cut).toEqual([]);
      for (let i = 0; i < (await cards.count()); i++) {
        const name = ((await cards.nth(i).getAttribute("data-name")) ?? "").replace(/\W+/g, "-");
        await cards.nth(i).screenshot({ path: `${out}/${tab.toLowerCase()}-${look}/${String(i).padStart(2, "0")}-${name}.png` });
      }
    }
  }
  for (const mode of ["edit", "iphone", "mac"]) {
    await page.click(`#mode-${mode}`);
    await page.screenshot({ path: `${out}/designer-${mode}.png` });
  }
});

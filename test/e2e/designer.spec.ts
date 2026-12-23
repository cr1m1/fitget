import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { E2E_HOME } from "../../playwright.config";

const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  // Failed requests the test makes on purpose show as console errors too; page errors are what matter.
  page.on("console", (message) => { if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) errors.push(message.text()); });
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); });
  await page.goto("/");
  await expect(page.locator("#stage .widget")).toBeVisible();
});
test.afterEach(() => { expect(errors).toEqual([]); });

const widgetText = (page: Page) => page.locator("#stage .widget").innerText();
const emptyDesign = async (page: Page) => {
  await page.click("#tab-Designs");
  await page.click("#empty-large"); // opens the blocks too
  await expect(page.locator("#stage .hit")).toHaveCount(0);
};
const card = (page: Page, name: string) => page.locator(`#cards .card[data-name="${name}"]`);

test("opens with a ready-made design drawn from sample data", async ({ page }) => {
  await expect(page.locator("#name")).toHaveValue("Morning check");
  expect(await widgetText(page)).toMatch(/Recovery/);
  expect(await widgetText(page)).not.toMatch(/NaN|undefined|null|Infinity/);
  // Everything lies inside the widget, laid out as rows and columns.
  const spill = await page.locator("#stage .widget").evaluate((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]);
  expect(Math.max(...spill)).toBeLessThanOrEqual(1);
});

test("adds a block in a picked cell, then undoes and redoes it", async ({ page }) => {
  await emptyDesign(page);
  await page.click("#cell-2-0");
  await expect(page.locator("#hint")).toHaveText("Now pick a block from the library");
  await card(page, "Number").click();
  await expect(page.locator("#block-0")).toHaveAttribute("aria-label", /Number, column 3, row 1/);
  await page.click("#undo");
  await expect(page.locator("#stage .hit")).toHaveCount(0);
  await page.click("#redo");
  await expect(page.locator("#stage .hit")).toHaveCount(1);
});

test("moves blocks with the keyboard and by dragging, and deletes with the keyboard", async ({ page }) => {
  await emptyDesign(page);
  await card(page, "Number").click();
  await page.focus("#block-0");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#block-0")).toHaveAttribute("aria-label", /column 2, row 1/);
  const box = await page.locator("#block-0").boundingBox();
  if (!box) throw new Error("no block");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 2.6, box.y + box.height * 1.6, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator("#block-0")).toHaveAttribute("aria-label", /column 4, row 2/);
  await page.focus("#block-0");
  await page.keyboard.press("Delete");
  await expect(page.locator("#stage .hit")).toHaveCount(0);
});

test("block options come from the catalog and change what the widget draws", async ({ page }) => {
  await emptyDesign(page);
  await card(page, "Number").click();
  // A new block is selected, so its settings are showing.
  await expect(page.locator("#inspector h2")).toHaveText("Number");
  await page.selectOption("#o-metric", "steps");
  expect(await widgetText(page)).toMatch(/Steps/);
  await page.click("#size-2x1");
  await expect(page.locator("#block-0")).toHaveAttribute("aria-label", /Number/);
});

test("search finds blocks by metric name, so vo2 finds VO₂ max", async ({ page }) => {
  await page.click("#tab-Blocks");
  await page.fill("#search", "vo2");
  await expect(page.locator("#cards .card").first()).toBeVisible();
  await page.fill("#search", "zzzz");
  await expect(page.getByText("Nothing matches")).toBeVisible();
});

test("a block that needs more room makes the widget bigger, and undo brings it back", async ({ page }) => {
  await page.click("#empty-small");
  await page.click("#topic-Overview");
  await card(page, "Long view").click();
  await expect(page.locator("#notice")).toContainText("your widget is now");
  await expect(page.locator("#widget-small")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#stage .hit")).toHaveCount(1);
  await page.locator("#notice").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#widget-small")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#stage .hit")).toHaveCount(0);
});

test("an edit that can't happen shows a red message that stays", async ({ page }) => {
  await emptyDesign(page);
  for (let i = 0; i < 17; i++) await card(page, "Number").click();
  await expect(page.getByRole("alert")).toHaveText(/This widget is full/);
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("designs filter by size and open with one click", async ({ page }) => {
  await page.click("#filter-small");
  await expect(page.getByRole("heading", { name: "Medium", exact: true })).toHaveCount(0);
  const cards = page.locator("#cards .card");
  expect(await cards.count()).toBeGreaterThanOrEqual(10);
  await cards.first().click();
  await expect(cards.first()).toHaveAttribute("aria-current", "true");
  await expect(page.locator("#widget-small")).toHaveAttribute("aria-pressed", "true");
});

test("the scenes show the widget at each device's size, in every appearance", async ({ page }) => {
  await page.click("#mode-iphone");
  await expect(page.getByRole("img", { name: "The widget on an iPhone's Home Screen" })).toBeVisible();
  await expect(page.locator("#stage .widget")).toHaveCSS("width", "338px");
  await page.click("#mode-mac");
  await expect(page.getByRole("img", { name: "The widget on a Mac's desktop" })).toBeVisible();
  await expect(page.locator("#stage .widget")).toHaveCSS("width", "344px");
  for (const look of ["dark", "tinted", "light"]) {
    await page.click(`#look-${look}`);
    await expect(page.locator("#stage")).toHaveAttribute("data-look", look);
  }
  await page.click("#widget-small");
  await expect(page.locator("#stage .widget")).toHaveCSS("width", "164px");
});

test("Send to iPhone writes the design into Scriptable's iCloud folder", async ({ page }) => {
  await page.click("#send");
  await expect(page.getByRole("heading", { name: /is on its way to your iPhone/ })).toBeVisible();
  await expect(page.locator("#parameter")).toHaveText("Morning check");
  const designs = JSON.parse(readFileSync(join(E2E_HOME, "icloud/fitget/designs.json"), "utf8")) as { name: string }[];
  expect(designs.map((d) => d.name)).toContain("Morning check");
  expect(existsSync(join(E2E_HOME, "icloud/fitget.js"))).toBe(true);
});

test("without the server's iCloud, Send shows a QR code and a design link", async ({ page }) => {
  await page.route("/design", (route) => route.fulfill({ status: 409, body: "{}" }));
  await page.click("#send");
  await expect(page.locator("#qr")).toBeVisible();
  await expect(page.locator("#parameter")).toHaveText("Morning check");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.click("#copyLink");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^scriptable:\/\/\/run\/fitget\?design=[\w-]+$/);
});

test("a failed send says so and offers another try", async ({ page }) => {
  await page.route("/design", (route) => route.fulfill({ status: 500, body: "{}" }));
  await page.click("#send");
  await expect(page.getByRole("alert")).toBeVisible();
  await page.unroute("/design");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: /is on its way to your iPhone/ })).toBeVisible();
});

test("saved designs show under Designs, and a delete can be undone", async ({ page }) => {
  await page.click("#save");
  await page.click("#tab-Designs");
  await expect(page.getByRole("heading", { name: "My designs" })).toBeVisible();
  await page.locator("#cards").getByRole("button", { name: "Delete Morning check" }).click();
  await expect(page.getByRole("heading", { name: "My designs" })).toHaveCount(0);
  await page.locator("#notice").getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("heading", { name: "My designs" })).toBeVisible();
});

test("pasting the phone's data previews with it, and bad data says what to do", async ({ page }) => {
  await page.click("#data");
  await page.fill("#paste", "not data");
  await page.click("#useData");
  await expect(page.getByRole("alert")).toHaveText(/isn't fitget data/);
  await page.fill("#paste", JSON.stringify({ fitgetHistory: 1, history: {} }));
  await page.click("#useData");
  await expect(page.locator("#dataNote")).toHaveText(/Your data/);
  expect(await widgetText(page)).toMatch(/No data yet|No sleep yet/);
});

test("Google setup checks the client file at once, then sign-in goes to Google with PKCE", async ({ page }) => {
  await page.click("#setUp");
  await page.setInputFiles("#clientFile", { name: "client_secret.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ web: { client_id: "x" } })) });
  await expect(page.getByRole("alert")).toHaveText(/Web application client/);
  const client = { installed: { client_id: "123-e2e.apps.googleusercontent.com", client_secret: "GOCSPX-e2e", project_id: "fitget-e2e" } };
  await page.setInputFiles("#clientFile", { name: "client_secret.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(client)) });
  await expect(page.locator("#goSignIn")).toBeVisible();
  expect(existsSync(join(E2E_HOME, "home/client_secret_fitget.json"))).toBe(true);
  const response = await page.request.get("/sign-in", { maxRedirects: 0 });
  const location = new URL(response.headers().location ?? "");
  expect(location.host).toBe("accounts.google.com");
  expect(location.searchParams.get("client_id")).toBe(client.installed.client_id);
  expect(location.searchParams.get("code_challenge_method")).toBe("S256");
  await page.keyboard.press("Escape");
  await expect(page.locator("#signIn")).toBeVisible();
});

test("the server refuses designs and client files from other websites", async ({ request }) => {
  expect((await request.post("/design", { headers: { origin: "https://evil.example" }, data: {} })).status()).toBe(403);
  expect((await request.post("/client", { headers: { origin: "https://evil.example" }, data: {} })).status()).toBe(403);
  expect((await request.get("/../setup.mjs")).status()).toBe(404);
});

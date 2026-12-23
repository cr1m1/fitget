// The Mac app's bridge (mac/FitgetKit/Sources/FitgetKit/Resources/bridge.js), run in Node against a stand-in
// for the native host. Engine.swift calls exactly these functions with exactly these JSON shapes, so this
// checks the JavaScript half on every platform; the Swift half is tested on macOS.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { engine, sampleHistory } from "./run.mjs";

const source = readFileSync(new URL("../mac/FitgetKit/Sources/FitgetKit/Resources/bridge.js", import.meta.url), "utf8");
const NOW = 1_797_000_000_000;

/** A native host that answers like the Swift one: callbacks for fetch, null for missing values. */
function nativeHost(respond = () => [500, "{}"]) {
  const files = new Map(), secrets = new Map(), requests = [];
  return {
    files, secrets, requests,
    fetch(json, resolve, reject) {
      const request = JSON.parse(json);
      requests.push(request);
      const answer = respond(request);
      queueMicrotask(() => (answer instanceof Error ? reject(answer.message) : resolve(...answer)));
    },
    read: (name) => files.get(name) ?? null,
    write: (name, text) => { files.set(name, text); },
    secret: (key) => secrets.get(key) ?? null,
    setSecret: (key, value) => { secrets.set(key, value); },
    now: () => NOW,
  };
}

async function bridge(native = nativeHost()) {
  const api = await engine();
  const made = new Function(`return (\n${source}\n)`)()(api, sampleHistory);
  made.useHost(native);
  return { made, native, api };
}

const design = { name: "Test", size: "medium", theme: "auto", items: [{ block: "number", x: 0, y: 0, w: 1, h: 1, options: { metric: "steps" } }] };

describe("Mac bridge", () => {
  test("the catalog decodes into Swift's Catalog: every field it needs is there", async () => {
    const { made } = await bridge();
    const catalog = JSON.parse(made.catalog());
    for (const key of ["blocks", "order", "metrics", "themes", "themeOrder", "hues", "presets", "defaults", "topics", "scopes", "ranges"]) expect(catalog).toHaveProperty(key);
    for (const block of Object.values(catalog.blocks)) {
      expect(typeof block.name).toBe("string");
      expect(Array.isArray(block.sizes)).toBe(true);
    }
    for (const metric of Object.values(catalog.metrics)) expect(typeof metric.unit).toBe("string");
    expect(catalog.order[0]).toBe("number");
    expect(catalog.scopes).toHaveLength(4);
  });

  test("draws a design at the frame WidgetKit gives", async () => {
    const { made } = await bridge();
    const tree = JSON.parse(made.draw(JSON.stringify(design), null, 344, 164));
    expect(tree.type).toBe("widget");
    expect(JSON.stringify(tree)).toContain("text");
  });

  test("draws one block for the library", async () => {
    const { made } = await bridge();
    const box = JSON.parse(made.drawBlock(JSON.stringify(design.items[0]), null));
    expect(box.size.width).toBeGreaterThan(0);
    expect(box.children.length).toBeGreaterThan(0);
  });

  test("check gives a sentence for a broken design and null for a good one", async () => {
    const { made } = await bridge();
    expect(made.check(JSON.stringify(design))).toBeNull();
    expect(made.check(JSON.stringify({ ...design, items: [{ ...design.items[0], x: 9 }] }))).toMatch(/\w+ /);
  });

  test("runs the shared editing rules", async () => {
    const { made } = await bridge();
    const added = JSON.parse(made.edit("addBlock", JSON.stringify([design, "number", null])));
    expect(added.design.items).toHaveLength(2);
    const full = JSON.parse(made.edit("addBlock", JSON.stringify([{ ...design, size: "small", items: [0, 1].flatMap((y) => [0, 1].map((x) => ({ block: "number", x, y, w: 1, h: 1 }))) }, "number", null])));
    expect(full.design.size).toBe("medium");
    expect(full.message).toMatch(/more room/);
    const set = JSON.parse(made.edit("setOption", JSON.stringify([design, 0, "metric", "hrv", "steps"])));
    expect(set.design.items[0].options).toEqual({ metric: "hrv" });
    const back = JSON.parse(made.edit("setOption", JSON.stringify([set.design, 0, "metric", null, "steps"])));
    expect(back.design.items[0]).not.toHaveProperty("options");
  });

  test("finds blocks for the library, with the widget size each one needs", async () => {
    const { made } = await bridge();
    const found = JSON.parse(made.find(JSON.stringify({ ...design, size: "small" }), "Sleep", ""));
    expect(found[0]).toMatchObject({ item: { block: "sleep", w: 2, h: 2 }, name: "Last night", needs: "medium" });
    expect(typeof found[0].about).toBe("string");
    expect(JSON.parse(made.find(JSON.stringify(design), "All", "zzzz"))).toEqual([]);
  });

  test("new history replaces the kept one", async () => {
    const { made } = await bridge();
    const empty = made.draw(JSON.stringify(design), "{}", 344, 164);
    expect(made.draw(JSON.stringify(design), null, 344, 164)).not.toBe(empty);
    expect(made.draw(JSON.stringify(design), "{}", 344, 164)).toBe(empty);
  });

  test("geometry matches where the engine puts blocks", async () => {
    const { made, api } = await bridge();
    const g = JSON.parse(made.geometry("medium", 344, 164));
    expect(g).toMatchObject({ cols: 4, rows: 2, gap: api.GAP, padding: api.PADDING });
    // Two cells and the gap between them make a 2-wide area, as Geometry.rect in Swift assumes.
    expect(2 * g.cell.width + g.gap).toBeCloseTo(api.areaSize("medium", { w: 2, h: 1 }, [344, 164]).width, 5);
    expect(2 * g.cell.height + g.gap).toBeCloseTo(api.areaSize("medium", { w: 1, h: 2 }, [344, 164]).height, 5);
  });

  test("inspects a block: its fields, the sizes that fit and its colour", async () => {
    const { made } = await bridge();
    const two = { ...design, items: [...design.items, { block: "number", x: 1, y: 0, w: 1, h: 1 }] };
    const info = JSON.parse(made.inspect(JSON.stringify(two), 0));
    expect(info.name).toBe("Number");
    expect(info.fields[0]).toMatchObject({ key: "metric", label: "Shows", kind: "metric", text: "steps" });
    expect(info.fields[0].entries.length).toBeGreaterThan(5);
    expect(info.colorable).toBe(true);
    expect(typeof info.hue).toBe("string");
    const goal = JSON.parse(made.inspect(JSON.stringify({ ...design, items: [{ block: "goal", x: 0, y: 0, w: 2, h: 2 }] }), 0)).fields.find((f) => f.key === "goal");
    if (goal) expect(goal.kind).toBe("number");
  });

  test("packs a design for the phone's link the way the web designer does", async () => {
    const { made, api } = await bridge();
    expect(JSON.parse(made.pack(JSON.stringify(design)))).toEqual(api.packDesign(design));
  });

  test("checks client files the way the web setup does", async () => {
    const { made } = await bridge();
    expect(JSON.parse(made.checkClient('{"web":{}}')).error).toMatch(/Desktop app/);
    const ok = JSON.parse(made.checkClient(JSON.stringify({ installed: { client_id: "1-a.apps.googleusercontent.com", client_secret: "s", project_id: "p" } })));
    expect(ok).toEqual({ client_id: "1-a.apps.googleusercontent.com", client_secret: "s", project_id: "p" });
  });

  test("signs in through the native host and keeps the login in its secrets", async () => {
    const native = nativeHost((request) => request.url.includes("oauth2") ? [200, JSON.stringify({ access_token: "a", refresh_token: "r", expires_in: 3600, scope: "" })] : [500, "{}"]);
    const { made } = await bridge(native);
    expect(made.signedIn()).toBe(false);
    await made.signIn(JSON.stringify({ code: "c", verifier: "v", redirect: "http://127.0.0.1:1/", id: "id", secret: "s" }));
    expect(native.requests[0].method).toBe("POST");
    expect(made.signedIn()).toBe(true);
    expect(JSON.parse(made.login())).toMatchObject({ clientId: "id" });
  });

  test("a failed request rejects with the native host's message", async () => {
    const native = nativeHost(() => new Error("The Internet connection appears to be offline."));
    native.secrets.set("fitget.login", JSON.stringify({ clientId: "id", clientSecret: "s", refreshToken: "r" }));
    const { made } = await bridge(native);
    await expect(made.load(JSON.stringify(design), 0, true)).rejects.toThrow(/offline/);
  });

  test("bad JSON from the network still settles", async () => {
    const native = nativeHost(() => [502, "<html>Bad gateway</html>"]);
    native.secrets.set("fitget.login", JSON.stringify({ clientId: "id", clientSecret: "s", refreshToken: "r" }));
    const { made } = await bridge(native);
    await expect(made.load(JSON.stringify(design), 0, true)).rejects.toThrow();
  });
});

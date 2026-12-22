// Glue between Engine.swift and fitget.js's api (src/engine/api.ts). Everything crosses as JSON text,
// so Swift's Codable types are the only schema. Edit this with Engine.swift.
(function (api, sampleHistory) {
  const parse = (text) => (text === null || text === undefined ? null : JSON.parse(text));
  const data = (history) => new api.HealthData(parse(history) ?? sampleHistory(api.today()));
  const metrics = Object.fromEntries(Object.entries(api.METRICS).map(([id, m]) => [id, { name: m.name, short: m.short, unit: m.unit, icon: m.icon, hue: m.hue, goal: m.goal }]));
  var host;
  return {
    catalog() {
      const ranges = Object.fromEntries([7, 14, 30, 90, 365].map((n) => [String(n), api.rangeName(n)]));
      return JSON.stringify({ blocks: api.BLOCKS, order: Object.keys(api.BLOCKS), metrics, themes: api.THEMES, themeOrder: Object.keys(api.THEMES), hues: api.HUES, presets: api.PRESETS, scopes: api.SCOPES, ranges });
    },
    draw(design, history, width, height) {
      return JSON.stringify(api.drawDesign(api.checkDesign(JSON.parse(design)), data(history), [width, height]));
    },
    drawBlock(item, history) {
      const it = JSON.parse(item);
      const d = data(history);
      const size = api.areaSize("large", it, [338, 354]);
      const widget = api.drawDesign({ name: "", size: "large", theme: "auto", items: [] }, d, [338, 354]);
      const box = widget.addStack();
      box.size = size;
      api.drawBlock(box, it, d);
      return JSON.stringify(box);
    },
    check(design) {
      try { api.checkDesign(JSON.parse(design)); return null; } catch (error) { return error.message; }
    },
    edit(rule, args) {
      // JSON has no undefined: a missing option value or default arrives as null, which setOption reads as "remove".
      const values = JSON.parse(args).map((value, i) => (rule === "setOption" && i >= 3 && value === null ? undefined : value));
      const result = api.editor[rule](...values);
      return JSON.stringify(result);
    },
    // Everything the Mac inspector shows for one block, worked out as the web inspector does.
    inspect(design, index) {
      const d = JSON.parse(design);
      const it = d.items[index];
      const block = api.BLOCKS[it.block];
      const o = api.optionsOf(it);
      const metric = typeof o.metric === "string" ? api.METRICS[o.metric] : undefined;
      const fields = Object.entries(block.options ?? {}).map(([key, option]) => {
        const label = api.editor.OPTION_NAMES[key] ?? key;
        if (option.kind === "number" || option.kind === "goal") {
          const standard = option.value ?? metric?.goal ?? null;
          const unit = option.kind === "number" ? option.unit : metric?.unit === "duration" ? "minutes" : metric?.unit ?? "";
          return { key, label, kind: "number", number: o[key] ?? standard, standard, unit, entries: [] };
        }
        const entries = option.kind === "metric" ? option.list.map((id) => [String(id), api.METRICS[id]?.name ?? id])
          : option.kind === "range" ? option.list.map((n) => [String(n), api.rangeName(n)]) : option.list.map((v) => [String(v), String(v)]);
        return { key, label, kind: option.kind, text: String(o[key]), standard: option.value, unit: "", entries };
      });
      const sizes = block.sizes.map(([w, h]) => ({ w, h, fits: api.editor.room(d, w, h, it, index) !== null }));
      const standardHue = api.hueOf({ ...it, options: { ...it.options, color: undefined } });
      return JSON.stringify({ name: block.name, about: block.about, sizes, fields, colorable: !api.editor.NO_COLOR.has(it.block), hue: api.hueOf(it), standardHue });
    },
    // Where each grid cell sits inside a widget of this frame, for the Mac designer's hit areas.
    geometry(size, width, height) {
      const cell = api.areaSize(size, { w: 1, h: 1 }, [width, height]);
      return JSON.stringify({ cell, gap: api.GAP, padding: api.PADDING, ...api.SIZES[size] });
    },
    pack(design) { return JSON.stringify(api.packDesign(api.checkDesign(JSON.parse(design)))); },
    checkClient(text) {
      try { return JSON.stringify(api.checkClient(text)); } catch (error) { return JSON.stringify({ error: error.message }); }
    },
    // The widget fetches only what's new; the app fetches the whole year.
    load(design, maxAge, inWidget) {
      return api.loadHistory(api.typesFor(JSON.parse(design)), { maxAge, inWidget }).then((result) => JSON.stringify(result.history));
    },
    signIn(fields) {
      return api.signIn(JSON.parse(fields)).then(() => "");
    },
    signedIn() { return api.signedIn(); },
    login() { return host.secrets.get("fitget.login"); },
    useHost(native) {
      host = {
        fetch: (request) => new Promise((resolve, reject) => {
          native.fetch(JSON.stringify(request), (status, body) => {
            try { resolve({ status, json: body ? JSON.parse(body) : null }); } catch { resolve({ status, json: { error: body } }); }
          }, (message) => reject(new Error(message)));
        }),
        storage: { read: (name) => native.read(name) ?? null, write: (name, text) => native.write(name, text) },
        // The Mac sends to the phone; nothing arrives here, so the inbox stays empty.
        inbox: { read: () => Promise.resolve(null), remove() {} },
        secrets: { get: (key) => native.secret(key) ?? null, set: (key, value) => native.setSecret(key, value) },
        now: () => native.now(),
      };
      api.setHost(host);
    },
  };
})

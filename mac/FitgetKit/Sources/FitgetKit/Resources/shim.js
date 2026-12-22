// A stand-in for Scriptable, built from its docs (scriptable.app/docs, 1.8.5). Tests and the web designer
// run fitget.js on it. Widgets become plain objects that a renderer can draw.
// Objects are sealed, so using something Scriptable doesn't document throws.

function createScriptable({ family = null, parameter = null, query = {}, action = null, store = {}, files = {}, clipboard = "", answers = [], screen = [402, 874], icloud = true, respond } = {}) {
  const out = { widget: null, presented: null, alerts: [], requests: [], store, files, clipboard };

  class Color {
    constructor(hex, alpha = 1) {
      if (!/^#[0-9a-f]{6}$/i.test(hex) || !(alpha >= 0 && alpha <= 1)) throw new Error(`Bad color ${hex} ${alpha}`);
      this.light = this.dark = { hex, alpha };
    }
    static dynamic(light, dark) { const c = new Color("#000000"); c.light = light.light; c.dark = dark.dark; return c; }
    static white() { return new Color("#ffffff"); }
  }
  const finite = (name, ...values) => { if (!values.every(Number.isFinite)) throw new Error(`${name} needs numbers, got ${values}`); };
  class Size { constructor(width, height) { finite("Size", width, height); this.width = width; this.height = height; } }
  class Point { constructor(x, y) { finite("Point", x, y); this.x = x; this.y = y; } }
  class Rect { constructor(x, y, width, height) { finite("Rect", x, y, width, height); Object.assign(this, { x, y, width, height }); } }
  class LinearGradient { constructor() { return Object.seal({ colors: [], locations: [], startPoint: null, endPoint: null }); } }

  const Font = new Proxy({}, {
    get: (_, name) => (size) => {
      const m = /^(ultraLight|thin|light|regular|medium|semibold|bold|heavy|black)?(Rounded|Monospaced)?[sS]ystemFont$/.exec(name);
      if (!m) throw new Error(`Font.${name} is not in Scriptable`);
      finite("Font", size);
      return { size, weight: m[1] ?? "regular", rounded: m[2] === "Rounded" };
    },
  });

  function element(props, methods = {}) {
    const node = { ...props };
    for (const [name, fn] of Object.entries(methods)) Object.defineProperty(node, name, { value: fn });
    return Object.seal(node);
  }
  const aligned = (kind) => Object.fromEntries(["left", "center", "right"].map((a) => [`${a}Align${kind}`, () => {}]));

  function container(props, extra) {
    const children = [];
    const add = (node) => { children.push(node); return node; };
    return element({ ...props, children, spacing: 0, padding: null, backgroundColor: null, backgroundGradient: null, url: null }, {
      addText: (value) => {
        if (typeof value !== "string") throw new Error(`addText needs a string, got ${value}`);
        return add(element({ type: "text", value, font: null, textColor: null, textOpacity: 1, lineLimit: 0, minimumScaleFactor: 1, url: null }, aligned("Text")));
      },
      addImage: (image) => add(element({ type: "image", ...image, imageSize: null, tintColor: null, imageOpacity: 1, resizable: true, cornerRadius: 0, url: null }, aligned("Image"))),
      addSpacer: (length = null) => { if (length !== null) finite("addSpacer", length); return add(element({ type: "spacer", length })); },
      addStack: () => add(stack()),
      addProgress: (value, { style = "circular", progressColor, trackColor, thickness }) => {
        finite("addProgress", value, thickness);
        const node = stack();
        node.progress = { value, style, progressColor, trackColor, thickness };
        node.size = new Size(40, 40);
        return add(node);
      },
      setPadding(...padding) { finite("setPadding", ...padding); this.padding = padding; },
      ...extra,
    });
  }
  const stack = () => container({ type: "stack", axis: "h", align: "top", size: null, cornerRadius: 0, borderWidth: 0, borderColor: null, action: null, progress: null }, {
    layoutVertically() { this.axis = "v"; },
    layoutHorizontally() { this.axis = "h"; },
    topAlignContent() { this.align = "top"; },
    centerAlignContent() { this.align = "center"; },
    bottomAlignContent() { this.align = "bottom"; },
    setAction(title, options) { this.action = options.id; },
  });

  class ListWidget {
    constructor() {
      const present = Object.fromEntries(["Small", "Medium", "Large"].map((s) => [`present${s}`, async function () { out.widget = this; out.presented = s.toLowerCase(); }]));
      return container({ type: "widget", addAccessoryWidgetBackground: false, refreshAfterDate: null, backgroundStyle: "default" }, present);
    }
  }

  class Path {
    constructor() { this.steps = []; }
    move(p) { this.steps.push(["M", p.x, p.y]); }
    addLine(p) { this.steps.push(["L", p.x, p.y]); }
    addRoundedRect(r, w, h) {
      finite("addRoundedRect", w, h);
      if (w < 0 || h < 0 || 2 * w > r.width + 1e-6 || 2 * h > r.height + 1e-6) throw new Error("Corner radius too large: iOS would crash");
      this.steps.push(["R", r.x, r.y, r.width, r.height, w]);
    }
  }
  class DrawContext {
    constructor() {
      const ops = [];
      const now = { path: [], fill: null, stroke: null, width: 1 };
      return element({ size: null, opaque: true, respectScreenScale: false }, {
        addPath: (path) => { now.path = path.steps; },
        setFillColor: (c) => { now.fill = c; },
        setStrokeColor: (c) => { now.stroke = c; },
        setLineWidth: (w) => { now.width = w; },
        fillPath: () => ops.push({ kind: "fill", steps: now.path, alpha: now.fill.light.alpha }),
        strokePath: () => ops.push({ kind: "stroke", steps: now.path, alpha: now.stroke.light.alpha, width: now.width }),
        fillEllipse: (r) => ops.push({ kind: "fill", steps: [["E", r.x, r.y, r.width, r.height]], alpha: now.fill.light.alpha }),
        getImage() { if (this.opaque) throw new Error("Opaque drawings turn solid white on tinted Home Screens"); return { drawing: { width: this.size.width, height: this.size.height, ops } }; },
      });
    }
  }

  class Alert {
    constructor() {
      const actions = [];
      return element({ title: null, message: null }, {
        addAction: (a) => actions.push(a),
        addCancelAction: () => {},
        async presentAlert() {
          out.alerts.push({ title: this.title, message: this.message, actions });
          const answer = actions.length ? answers.shift() : undefined;
          return answer === undefined ? -1 : typeof answer === "string" ? actions.indexOf(answer) : answer;
        },
      });
    }
  }
  class Request {
    constructor(url) {
      return element({ url, method: "GET", headers: {}, body: null, timeoutInterval: 60, response: null }, {
        async loadJSON() {
          out.requests.push({ url, method: this.method, headers: this.headers, body: this.body });
          const [statusCode, json] = await respond(url, this);
          this.response = { statusCode };
          return structuredClone(json);
        },
      });
    }
  }

  // Both managers share `files`: the local one under /docs, the iCloud one under /cloud.
  const fileManager = (root) => ({
    documentsDirectory: () => root,
    joinPath: (a, b) => `${a}/${b}`,
    fileExists: (path) => path in files || path === `${root}/fitget`,
    createDirectory: () => {},
    readString: (path) => { if (!(path in files)) throw new Error(`No file ${path}`); return files[path]; },
    writeString: (path, value) => { if (typeof value !== "string") throw new Error("writeString needs a string"); files[path] = value; },
    remove: (path) => { if (!(path in files)) throw new Error(`No file ${path}`); delete files[path]; },
    downloadFileFromiCloud: async (path) => { if (!(path in files)) throw new Error(`No file ${path}`); },
  });
  const manager = fileManager("/docs");
  const cloud = fileManager("/cloud");

  const globals = {
    Color, Size, Point, Rect, LinearGradient, Font, ListWidget, Path, DrawContext, Alert, Request,
    Data: { fromBase64String: (s) => ({ toRawString: () => new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))) }) },
    FileManager: { local: () => manager, iCloud: () => { if (!icloud) throw new Error("iCloud is off"); return cloud; } },
    SFSymbol: { named: (symbol) => { const s = { image: { symbol, size: 17 } }; s.applyFont = (f) => { s.image.size = f.size; }; return s; } },
    Keychain: {
      contains: (k) => k in store,
      get: (k) => { if (!(k in store)) throw new Error("missing key"); return store[k]; },
      set: (k, v) => { if (typeof v !== "string") throw new Error("Keychain stores strings"); store[k] = v; },
    },
    Pasteboard: { paste: () => out.clipboard, copy: (s) => { out.clipboard = s; } },
    Device: { screenSize: () => new Size(...screen) },
    URLScheme: { forRunningScript: () => "scriptable:///run/fitget" },
    Script: { setWidget: (w) => { out.widget = w; }, complete() { out.completed = true; } },
    config: { runsInWidget: family !== null, runsInAccessoryWidget: !!family?.startsWith("accessory"), widgetFamily: family },
    args: { queryParameters: query, widgetParameter: parameter, widgetAction: action && { id: action } },
  };
  return { globals, out };
}

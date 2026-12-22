// fitget's own lint rules. Each message says what to do instead, because the reader is often new to the code.
import { dirname, relative, resolve } from "node:path";

const HOST_GLOBALS = new Map([
  ["Request", "the network"], ["fetch", "the network"], ["XMLHttpRequest", "the network"],
  ["FileManager", "storage"], ["localStorage", "storage"],
  ["Keychain", "secrets"],
]);
const APP_GLOBALS = new Set(["Alert", "Pasteboard", "Script", "URLScheme", "config", "args", "Data", "Device"]);
// Web APIs that Scriptable and JavaScriptCore lack, though browsers and Node have them.
const MISSING = new Map([["structuredClone", "clone() from src/engine/editor.ts"], ["atob", "a helper that works on every host"], ["btoa", "a helper that works on every host"], ["TextEncoder", "a helper that works on every host"], ["setTimeout", "the host contract"]]);
// Device.screenSize is how the engine learns widget sizes; it belongs to drawing, like ListWidget.
const DRAWING_OK = new Set(["Device"]);

/** @type {import("eslint").Rule.RuleModule} */
const hostOnly = {
  meta: { type: "problem", schema: [], messages: {
    clock: "The engine reads the clock only through the host contract, so tests and the Mac widget can control time. Use now() from src/engine/host.ts, or today() from src/engine/dates.ts.",
    host: "{{name}} is {{what}}, which the engine reaches only through the host contract. Use host().{{field}} from src/engine/host.ts, and add what you need to the Host interface and every adapter.",
    missing: "{{name}} works in browsers and Node but not in Scriptable or the Mac widget's JavaScriptCore. Use {{instead}}.",
    app: "{{name}} belongs to running inside Scriptable, not to the engine. Put this code in src/scriptable/, which may use Scriptable's whole API.",
  } },
  create(context) {
    const field = { "the network": "fetch", storage: "storage", secrets: "secrets" };
    const isGlobal = (node) => {
      let scope = context.sourceCode.getScope(node);
      while (scope) {
        const v = scope.set.get(node.name);
        if (v && v.defs.length) return false;
        scope = scope.upper;
      }
      return true;
    };
    return {
      "CallExpression[callee.object.name='Date'][callee.property.name='now']"(node) { context.report({ node, messageId: "clock" }); },
      "NewExpression[callee.name='Date'][arguments.length=0]"(node) { context.report({ node, messageId: "clock" }); },
      Identifier(node) {
        const parent = node.parent;
        if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) return;
        if ((parent.type === "Property" || parent.type === "PropertyDefinition" || parent.type === "MethodDefinition") && parent.key === node) return;
        if (parent.type.startsWith("TS")) return;
        if (!isGlobal(node)) return;
        const what = HOST_GLOBALS.get(node.name);
        if (what) context.report({ node, messageId: "host", data: { name: node.name, what, field: field[what] } });
        else if (MISSING.has(node.name)) context.report({ node, messageId: "missing", data: { name: node.name, instead: MISSING.get(node.name) } });
        else if (APP_GLOBALS.has(node.name) && !DRAWING_OK.has(node.name)) context.report({ node, messageId: "app", data: { name: node.name } });
      },
    };
  },
};

/**
 * src/engine imports only src/engine. src/scriptable imports src/engine and itself. Nothing in src imports
 * a package, because Scriptable runs one file and the widget extension has little memory.
 */
/** @type {import("eslint").Rule.RuleModule} */
const boundaries = {
  meta: { type: "problem", schema: [], messages: {
    package: "src/ has no runtime dependencies: Scriptable runs one pasted file and widget extensions have tight memory limits. Write the code in src/engine/, or keep the package to tests and tools.",
    engine: "src/engine/ must not import {{target}}. The engine runs on every host, so host code depends on the engine and never the other way. Add what you need to the Host interface in src/engine/host.ts.",
    up: "src/{{from}}/ must not import {{target}}. Only src/main.ts wires the engine and the hosts together.",
  } },
  create(context) {
    const src = resolve(context.cwd, "src");
    const file = context.filename;
    const area = (path) => relative(src, path).split("/")[0];
    const from = area(file);
    const check = (node) => {
      const spec = node.source?.value;
      if (typeof spec !== "string") return;
      if (!spec.startsWith(".")) return context.report({ node, messageId: "package" });
      const target = resolve(dirname(file), spec);
      const to = relative(src, target).startsWith("..") ? "outside" : area(target);
      const shown = relative(context.cwd, target);
      if (from === "engine" && to !== "engine") return context.report({ node, messageId: "engine", data: { target: shown } });
      if (from === "scriptable" && to !== "engine" && to !== "scriptable") context.report({ node, messageId: "up", data: { from, target: shown } });
    };
    return { ImportDeclaration: check, ExportNamedDeclaration: check, ExportAllDeclaration: check, ImportExpression: check };
  },
};

/** web/ draws with the engine, never with Scriptable's host code, so the designer can't drift from the phone. */
/** @type {import("eslint").Rule.RuleModule} */
const webBoundaries = {
  meta: { type: "problem", schema: [], messages: {
    host: "The web designer must not import {{target}}. It uses src/engine/ with its own host in web/src/engine.ts. If you need something from the phone's code, move it into src/engine/.",
  } },
  create(context) {
    const root = context.cwd;
    const check = (node) => {
      const spec = node.source?.value;
      if (typeof spec !== "string" || !spec.startsWith(".")) return;
      const target = relative(root, resolve(dirname(context.filename), spec.replace(/\?raw$/, "")));
      const allowed = target.startsWith("web/") || target.startsWith("src/engine/") || ["designer/shim.js", "designer/sample.js", "fitget.min.js"].includes(target);
      if (!allowed) context.report({ node, messageId: "host", data: { target } });
    };
    return { ImportDeclaration: check, ExportNamedDeclaration: check, ExportAllDeclaration: check };
  },
};

/** @type {import("eslint").Rule.RuleModule} */
const noExportLet = {
  meta: { type: "problem", schema: [], messages: {
    let: "Other modules can read an exported let but can't assign it, so the value drifts out of sync. Keep it private and export a function that sets it, like setMode() in src/engine/look.ts.",
  } },
  create(context) {
    return { "ExportNamedDeclaration > VariableDeclaration[kind='let']"(node) { context.report({ node, messageId: "let" }); } };
  },
};

export default { meta: { name: "eslint-plugin-fitget" }, rules: { "host-only": hostOnly, boundaries, "web-boundaries": webBoundaries, "no-export-let": noExportLet } };

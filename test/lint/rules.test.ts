// The custom lint rules fire where they should, and their messages say what to do instead.
import { RuleTester } from "eslint";
import tseslint from "typescript-eslint";
import { describe, it } from "vitest";
import plugin from "../../eslint/plugin.js";

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;
const tester = new RuleTester({ languageOptions: { parser: tseslint.parser, ecmaVersion: 2024, sourceType: "module" } });
const engine = `${process.cwd()}/src/engine/metrics.ts`;
const scriptable = `${process.cwd()}/src/scriptable/app.ts`;

tester.run("host-only", plugin.rules["host-only"], {
  valid: [
    { code: "const d = new Date(0); Date.parse('2026-01-01');", filename: engine },
    { code: "import { now } from './host'; now();", filename: engine },
    { code: "const o = { Keychain: 1 }; o.Keychain; function f(Request: number) { return Request; }", filename: engine },
    { code: "Device.screenSize();", filename: engine },
  ],
  invalid: [
    { code: "Date.now();", filename: engine, errors: [{ messageId: "clock" }] },
    { code: "new Date();", filename: engine, errors: [{ messageId: "clock" }] },
    { code: "new Request('https://x');", filename: engine, errors: [{ messageId: "host" }] },
    { code: "Keychain.get('k');", filename: engine, errors: [{ messageId: "host" }] },
    { code: "FileManager.local();", filename: engine, errors: [{ messageId: "host" }] },
    { code: "fetch('https://x');", filename: engine, errors: [{ messageId: "host" }] },
    { code: "new Alert();", filename: engine, errors: [{ messageId: "app" }] },
    { code: "config.runsInWidget;", filename: engine, errors: [{ messageId: "app" }] },
    { code: "structuredClone({});", filename: engine, errors: [{ messageId: "missing" }] },
  ],
});

tester.run("boundaries", plugin.rules.boundaries, {
  valid: [
    { code: "import { x } from './dates';", filename: engine },
    { code: "import { x } from '../engine/dates';", filename: scriptable },
    { code: "import { x } from './host';", filename: scriptable },
  ],
  invalid: [
    { code: "import { x } from '../scriptable/host';", filename: engine, errors: [{ messageId: "engine" }] },
    { code: "import { x } from '../main';", filename: scriptable, errors: [{ messageId: "up" }] },
    { code: "import lodash from 'lodash';", filename: engine, errors: [{ messageId: "package" }] },
    { code: "export * from '../scriptable/app';", filename: engine, errors: [{ messageId: "engine" }] },
  ],
});

tester.run("no-export-let", plugin.rules["no-export-let"], {
  valid: [{ code: "let mode = 1; export const setMode = (m) => { mode = m; };", filename: engine }],
  invalid: [{ code: "export let mode = 1;", filename: engine, errors: [{ messageId: "let" }] }],
});

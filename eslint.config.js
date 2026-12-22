import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import fitget from "./eslint/plugin.js";

export default tseslint.config(
  { ignores: ["fitget.js", "fitget.min.js", "node_modules/", "spike/", "playwright-report/", "test-results/", "test/previews/", "mac/build/", "web/dist/", "mac/FitgetKit/Sources/FitgetKit/Resources/{fitget,fitget.min,shim,sample}.js", "mac/FitgetKit/.build/"] },
  js.configs.recommended,
  {
    files: ["src/**/*.ts", "test/**/*.ts", "web/**/*.{ts,tsx}", "vitest.config.ts", "playwright.config.ts"],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    plugins: { fitget },
    rules: {
      "fitget/boundaries": "error",
      "fitget/no-export-let": "error",
      "@typescript-eslint/no-import-type-side-effects": "error",
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      // `||` on strings is deliberate: an empty display name falls back like a missing one.
      "@typescript-eslint/prefer-nullish-coalescing": ["error", { ignorePrimitives: { string: true } }],
      eqeqeq: "error",
      "no-console": "error",
    },
  },
  // Declarations describe Scriptable's classes as they are, static-only ones included.
  { files: ["src/**/*.d.ts"], rules: { "@typescript-eslint/no-extraneous-class": "off" } },
  { files: ["src/engine/**/*.ts"], ignores: ["src/engine/host.ts"], rules: { "fitget/host-only": "error" } },
  { files: ["test/**/*.ts", "web/**/*.{ts,tsx}", "*.config.ts"], rules: { "fitget/boundaries": "off" } },
  { files: ["web/**/*.{ts,tsx}"], plugins: { "react-hooks": reactHooks, fitget }, rules: { ...reactHooks.configs.recommended.rules, "fitget/web-boundaries": "error" } },
  {
    files: ["**/*.{js,mjs}"],
    languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: { ...globals.node } },
    rules: { eqeqeq: "error", "no-unused-vars": ["error", { argsIgnorePattern: "^_", caughtErrors: "none" }] },
  },
  {
    // The Scriptable stand-in and sample data are classic scripts: tests, the web designer and the Mac widget
    // all load them as they are, and use the one function each defines.
    files: ["designer/shim.js", "designer/sample.js"],
    languageOptions: {
      sourceType: "script",
      globals: { ...globals.browser },
    },
    rules: { "no-unused-vars": ["error", { vars: "local", caughtErrors: "none" }], "no-redeclare": "off" },
  },
);

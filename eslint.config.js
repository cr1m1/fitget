import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import fitget from "./eslint/plugin.js";

export default tseslint.config(
  { ignores: ["fitget.js", "fitget.min.js", "designer/engine.js", "designer/qrcode.js", "node_modules/", "spike/", "test/previews/", "mac/build/", "web/dist/"] },
  js.configs.recommended,
  {
    files: ["src/**/*.ts"],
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
  {
    files: ["**/*.{js,mjs}"],
    languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: { ...globals.node } },
    rules: { eqeqeq: "error", "no-unused-vars": ["error", { argsIgnorePattern: "^_", caughtErrors: "none" }] },
  },
  {
    // The designer's files are plain scripts that index.html loads in order, sharing top-level names.
    files: ["designer/**/*.js"],
    languageOptions: {
      sourceType: "script",
      globals: { ...globals.browser, fitgetEngine: "readonly", createScriptable: "readonly", sampleHistory: "readonly", PRESETS: "readonly", ICONS: "readonly", renderWidget: "readonly", fitText: "readonly", qrcode: "readonly" },
    },
    rules: { "no-unused-vars": ["error", { vars: "local", caughtErrors: "none" }], "no-redeclare": "off" },
  },
);

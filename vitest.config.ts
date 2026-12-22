import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.{mjs,ts}"],
    // FITGET=min runs the black-box tests again on the one-line script; the others don't depend on it.
    ...(process.env.FITGET === "min" && { include: ["test/fitget.test.mjs"] }),
  },
});

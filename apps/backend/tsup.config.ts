import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/main.ts", "src/seed.ts"],
  format: ["cjs"],
  outDir: "dist",
  target: "node22",
  noExternal: ["@kb/shared-types", "@kb/validations"],
  clean: true,
});

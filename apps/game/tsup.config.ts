import { defineConfig } from "tsup";

export default defineConfig({
    entry: ["src/server.ts"],
    format: ["esm"],
    target: "node22",
    clean: true,
    // packages/shared ships TypeScript source, so it is bundled in rather than resolved at runtime.
    noExternal: ["@chesshouse/shared"],
});

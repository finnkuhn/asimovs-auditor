// Bundles the server into dist/server/index.cjs. Devvit runs this before every upload.
import { build } from "esbuild";

await build({
    entryPoints: ["src/server.ts"], outfile: "dist/server/index.cjs",
    bundle: true, format: "cjs", platform: "node", target: "node22", sourcemap: "linked", logLevel: "info",
});

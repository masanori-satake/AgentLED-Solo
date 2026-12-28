const esbuild = require("esbuild");
esbuild.buildSync({ entryPoints: ["test/state.test.ts", "test/hooks.test.ts"], bundle: true, format: "cjs", platform: "node", outdir: "dist-test" });

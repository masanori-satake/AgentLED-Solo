const esbuild = require("esbuild");
esbuild.buildSync({ entryPoints: ["test/state.test.ts"], bundle: true, format: "cjs", platform: "node", outfile: "dist-test/state.test.js" });

import { build } from "esbuild"

const common = {
  bundle: true,
  platform: "node",
  target: "node24",
  external: ["electron"],
  define: { "process.env.NODE_ENV": '"production"' },
}
await build({
  ...common,
  entryPoints: ["electron/main.ts"],
  outfile: "build/main.mjs",
  format: "esm",
  banner: {
    js: 'import {createRequire} from "node:module"; const require = createRequire(import.meta.url);',
  },
})
await build({
  ...common,
  entryPoints: ["electron/preload.ts", "electron/media.ts"],
  outdir: "build",
  outExtension: { ".js": ".cjs" },
  format: "cjs",
})

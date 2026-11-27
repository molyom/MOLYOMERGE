// Molyom Merge - by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
// Bundles the Fluent UI 9 front end into dist/index.html + dist/app.js.
// These two files are embedded in Molyom.Merge.dll (see RelatedRecordsAnalyzer.csproj) and served to WebView2.

import * as esbuild from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";

const watch = process.argv.includes("--watch");

mkdirSync("dist", { recursive: true });
writeFileSync(
  "dist/index.html",
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Molyom Merge</title>
<style>html,body,#root{margin:0;height:100%;font-family:"Segoe UI Variable","Segoe UI",sans-serif}</style>
</head>
<body>
<div id="root"></div>
<script src="app.js"></script>
</body>
</html>
`
);

const options = {
  entryPoints: ["src/main.tsx"],
  bundle: true,
  minify: !watch,
  sourcemap: watch ? "inline" : false,
  target: ["chrome100"],
  format: "iife",
  outfile: "dist/app.js",
  define: { "process.env.NODE_ENV": watch ? '"development"' : '"production"' },
  logLevel: "info",
};

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
}

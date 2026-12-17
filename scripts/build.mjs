// dist/ に拡張機能を組み立てる。外部への通信をするコードは含めない
import { build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });

await build({
  entryPoints: { content: "src/content/main.ts", popup: "src/popup/main.ts" },
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome120",
  legalComments: "none",
});

const manifest = JSON.parse(readFileSync("src/manifest.json", "utf8"));
manifest.version = pkg.version;
writeFileSync("dist/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
cpSync("src/popup/popup.html", "dist/popup.html");
cpSync("src/popup/popup.css", "dist/popup.css");
cpSync("src/icons", "dist/icons", { recursive: true });
console.log(`built dist/ (v${pkg.version})`);

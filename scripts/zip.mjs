// dist/ を、Chrome に入れるための zip にする（gcal-groups-<version>.zip）
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
if (!existsSync("dist/manifest.json")) throw new Error("dist/ がありません。先に npm run build してください");
const out = resolve(`gcal-groups-${version}.zip`);
rmSync(out, { force: true });
execFileSync("zip", ["-r", "-X", out, "."], { cwd: "dist", stdio: "inherit" });
console.log(`created ${out}`);

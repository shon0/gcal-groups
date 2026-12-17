// assets/icon.svg から、拡張機能のアイコン（16・32・48・128 px の PNG）を src/icons/ に作る
import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

export const ICON_SIZES = [16, 32, 48, 128];
const svg = readFileSync("assets/icon.svg", "utf8");
mkdirSync("src/icons", { recursive: true });
for (const size of ICON_SIZES) {
  const png = new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
  writeFileSync(`src/icons/icon-${size}.png`, png);
  console.log(`src/icons/icon-${size}.png`);
}

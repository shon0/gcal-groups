/**
 * Google の画面を読むコードは src/content/sidebar.ts だけに置く、という境界を守らせるテスト。
 * 画面が変わったときに、sidebar.ts と tests/fixtures/sidebar.ts を直せば済む状態を保つ。
 *
 * 調べる範囲と除外:
 * - src/content/sidebar.ts: 除外。Google の画面を読む唯一の場所
 * - src/content, src/core のほかのファイル: Google の画面と同じ文書の中で動くので、DOM を読む API を一切使わない
 * - src/popup: 拡張機能のポップアップという別の文書で動き、自分の画面を作るために DOM の API を使う
 *   （Google の画面には届かない。届かせるには scripting 権限が要り、それは store-and-manifest.test.ts で禁じている）。
 *   そのため DOM の API は許し、Google の画面の作りを指す印（data-id、aria-*、role、#gb など）だけを禁じる
 * - tests/: 調べない。tests/fixtures/sidebar.ts は Google の画面を模して作る側で、テストはそれを読んで確かめる側なので、
 *   Google の画面の作りを知っているのが正しい
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SIDEBAR = "src/content/sidebar.ts";

/** DOM を読む・たどる API */
const DOM_READ: [string, RegExp][] = [
  ["querySelector", /\bquerySelector(All)?\b/],
  ["closest", /\.closest\s*\(/],
  ["getElementById / getElementsBy*", /\bgetElement(s?)By\w*/],
  ["getAttribute / hasAttribute / attributes", /\b(get|has)Attribute(Names|Node)?\b|\.attributes\b/],
  ["dataset", /\.dataset\b/],
  ["matches", /\.matches\s*\(/],
  ["親子・兄弟をたどる", /\.(parentElement|parentNode|children|childNodes|firstElementChild|lastElementChild|nextElementSibling|previousElementSibling)\b/],
  ["文字を読む", /\.(textContent|innerText|innerHTML|outerHTML)\b/],
  ["XPath / TreeWalker", /\bevaluate\s*\(|createTreeWalker|createNodeIterator/],
  ["document のメンバー", /\bdocument\s*\./],
];

/** Google の画面の作りを指す印 */
const GOOGLE_MARKERS: [string, RegExp][] = [
  ["data-id", /data-id/],
  ["aria 属性", /aria-[a-z]/],
  ["aria のプロパティ", /\.aria[A-Z]/],
  ["role の選択子", /\[role=|role="list|listitem/],
  ["Google のバー・左の欄の id", /#gb\b|drawerMiniMonthNavigator/],
  ["メニューのボタンの名前", /メインメニュー|main menu/i],
  ["ページにスクリプトを入れる", /executeScript|scripting\./],
];

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? listFiles(p) : /\.(ts|html)$/.test(name) ? [p] : [];
  });
}

/** コメントの中の説明で誤って落ちないよう、コメントを除く（URL の // は残す） */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/(?<![:"'])\/\/.*$/gm, "");
}

export function findViolations(path: string, src: string): string[] {
  const rel = relative(".", path).split("\\").join("/");
  if (rel === SIDEBAR) return [];
  const rules = rel.startsWith("src/popup/") ? GOOGLE_MARKERS : [...DOM_READ, ...GOOGLE_MARKERS];
  const code = stripComments(src);
  return rules.flatMap(([name, re]) => {
    const line = code.split("\n").findIndex((l) => re.test(l));
    return line >= 0 ? [`${rel}:${line + 1} ${name}`] : [];
  });
}

describe("Google の画面を読むのは src/content/sidebar.ts だけ", () => {
  const files = listFiles("src");

  it("src のほかのファイルに、Google の画面を読むコードがない", () => {
    const violations = files.flatMap((f) => findViolations(f, readFileSync(f, "utf8")));
    expect(violations).toEqual([]);
  });

  it("調べる範囲が空ではない（content・core・popup のファイルを調べている）", () => {
    const rels = files.map((f) => relative(".", f).split("\\").join("/"));
    for (const f of ["src/content/handler.ts", "src/content/main.ts", "src/core/plan.ts", "src/popup/app.ts", "src/popup/popup.html"]) {
      expect(rels).toContain(f);
    }
  });

  it("sidebar.ts は実際に画面を読んでいる（除外が意味を持っている）", () => {
    const src = readFileSync(SIDEBAR, "utf8");
    expect(src).toMatch(/querySelector/);
    expect(src).toMatch(/data-id/);
  });

  describe("外に書いたら落ちる", () => {
    it.each([
      ["src/content/handler.ts", 'const x = doc.querySelector("li");'],
      ["src/core/plan.ts", "const el = node.closest('[role=list]');"],
      ["src/content/main.ts", 'document.getElementById("gb");'],
      ["src/content/handler.ts", 'const id = el.getAttribute("data-id");'],
      ["src/core/plan.ts", "const label = el.dataset.id;"],
      ["src/popup/app.ts", "const label = el.ariaLabel;"],
      ["src/content/handler.ts", "const name = li.textContent;"],
      ["src/popup/app.ts", 'tab.querySelector("[aria-label=\\"Main menu\\"]");'],
      ["src/popup/bridge.ts", "chrome.scripting.executeScript({ target: { tabId }, func });"],
    ])("%s: %s", (path, line) => {
      expect(findViolations(path, `export {};\n${line}\n`)).not.toEqual([]);
    });

    it("ポップアップが自分の画面を読むのは許す", () => {
      const src = 'const root = document.getElementById("app");\nopts.querySelectorAll("input").forEach((b) => b.dataset.name);';
      expect(findViolations("src/popup/main.ts", src)).toEqual([]);
    });

    it("コメントの中の説明では落ちない", () => {
      expect(findViolations("src/core/types.ts", "// data-id を querySelector で読む話\nexport type A = 1;")).toEqual([]);
    });
  });
});

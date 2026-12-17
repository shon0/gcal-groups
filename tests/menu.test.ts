import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { placeMenu } from "../src/popup/menu";

describe("placeMenu（⋯ のメニューの向き）", () => {
  it("下に収まれば下に出す", () => {
    expect(placeMenu({ rowTop: 46, rowBottom: 99, menuHeight: 100, viewportHeight: 360 })).toEqual({ direction: "down", extra: 0 });
  });

  it("下端ちょうどでも下に出す（行と 4px 重ねる）", () => {
    expect(placeMenu({ rowTop: 200, rowBottom: 264, menuHeight: 100, viewportHeight: 360 })).toEqual({ direction: "down", extra: 0 });
  });

  it("最後の行などで下に収まらなければ、上に出す", () => {
    expect(placeMenu({ rowTop: 220, rowBottom: 270, menuHeight: 100, viewportHeight: 300 })).toEqual({ direction: "up", extra: 0 });
  });

  it("上にも下にも収まらなければ、下に出してポップアップを足りない分だけ伸ばす", () => {
    expect(placeMenu({ rowTop: 40, rowBottom: 90, menuHeight: 100, viewportHeight: 150 })).toEqual({ direction: "down", extra: 36 });
  });

  it("重なりの幅を変えられる", () => {
    expect(placeMenu({ rowTop: 0, rowBottom: 50, menuHeight: 100, viewportHeight: 150, overlap: 0 })).toEqual({ direction: "down", extra: 0 });
    expect(placeMenu({ rowTop: 0, rowBottom: 50, menuHeight: 100, viewportHeight: 149.5, overlap: 0 })).toEqual({ direction: "down", extra: 1 });
  });
});

describe("⋯ のメニューの見た目（popup.css）", () => {
  const css = readFileSync("src/popup/popup.css", "utf8");
  const rule = (selector: string) => {
    const m = css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`));
    if (!m) throw new Error(`no rule: ${selector}`);
    return m[1];
  };

  it("メニューは一覧の上に重ねて出す（流れに入らないので、下の行は動かない）", () => {
    expect(rule(".menu")).toMatch(/position:\s*absolute/);
    expect(rule(".menu")).toMatch(/z-index:\s*\d+/);
    expect(rule(".menu")).not.toMatch(/margin/);
    expect(rule(".groups li.group")).toMatch(/position:\s*relative/);
  });

  it("下に出すときは行の下、上に出すときは行の上に置く", () => {
    expect(rule(".menu")).toMatch(/top:\s*calc\(100% - 4px\)/);
    expect(rule(".menu.up")).toMatch(/top:\s*auto/);
    expect(rule(".menu.up")).toMatch(/bottom:\s*calc\(100% - 4px\)/);
  });

  it("main の min-height に枠と余白を含める（伸ばす量がずれない）", () => {
    expect(rule("main")).toMatch(/box-sizing:\s*border-box/);
  });
});

describe("版の番号", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const manifest = JSON.parse(readFileSync("src/manifest.json", "utf8"));

  it("0.2.0 で、package-lock.json と src/manifest.json もそろっている", () => {
    expect(pkg.version).toBe("0.2.0");
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[""].version).toBe(pkg.version);
    expect(manifest.version).toBe(pkg.version);
  });

  it("組み立てるときは package.json の版を manifest.json に入れる", () => {
    expect(readFileSync("scripts/build.mjs", "utf8")).toMatch(/manifest\.version\s*=\s*pkg\.version/);
  });
});

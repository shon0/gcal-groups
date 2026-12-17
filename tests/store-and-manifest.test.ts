import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { describe, expect, it } from "vitest";
import { isCalendarUrl, msgMissing } from "../src/core/messages";
import { createChromeStore } from "../src/popup/store";

function fakeArea(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  return {
    data,
    async get(key: string) {
      return key in data ? { [key]: data[key] } : {};
    },
    async set(items: Record<string, unknown>) {
      Object.assign(data, items);
    },
  } as unknown as chrome.storage.StorageArea & { data: Record<string, unknown> };
}

describe("createChromeStore", () => {
  it("保存して読み戻せる", async () => {
    const area = fakeArea();
    const store = createChromeStore(area);
    expect(await store.load()).toEqual([]);
    const groups = [{ id: "g1", name: "開発", members: [{ id: "a@example.com", name: "A" }] }];
    await store.save(groups);
    expect(await store.load()).toEqual(groups);
  });

  it("壊れたデータは読み飛ばす", async () => {
    const store = createChromeStore(
      fakeArea({ groups: [{ id: "g1", name: "ok", members: [] }, { id: 1 }, null, { id: "g2", name: "x", members: [{ id: 2 }] }] }),
    );
    expect(await store.load()).toEqual([{ id: "g1", name: "ok", members: [] }]);
    expect(await createChromeStore(fakeArea({ groups: "oops" })).load()).toEqual([]);
  });
});

describe("選択の保存", () => {
  it("選んだグループの ID を保存して読み戻せる。グループとは別のキーに置く", async () => {
    const area = fakeArea();
    const store = createChromeStore(area);
    expect(await store.loadSelected()).toEqual([]);
    await store.save([{ id: "g1", name: "開発", members: [] }]);
    await store.saveSelected(["g1", "g2"]);
    expect(await store.loadSelected()).toEqual(["g1", "g2"]);
    expect(area.data).toEqual({ groups: [{ id: "g1", name: "開発", members: [] }], selected: ["g1", "g2"] });
    await store.saveSelected([]);
    expect(await store.loadSelected()).toEqual([]);
    expect(await store.load()).toHaveLength(1);
  });

  it("壊れた選択は読み飛ばす", async () => {
    expect(await createChromeStore(fakeArea({ selected: ["g1", 2, null, "g2"] })).loadSelected()).toEqual(["g1", "g2"]);
    expect(await createChromeStore(fakeArea({ selected: "g1" })).loadSelected()).toEqual([]);
  });

  it("v0.1 の保存データ（選択なし）からそのまま読める", async () => {
    const store = createChromeStore(fakeArea({ groups: [{ id: "g1", name: "開発", members: [] }] }));
    expect(await store.load()).toHaveLength(1);
    expect(await store.loadSelected()).toEqual([]);
  });
});

describe("messages", () => {
  it("カレンダーの URL だけを受け付ける", () => {
    expect(isCalendarUrl("https://calendar.google.com/calendar/u/0/r/week")).toBe(true);
    expect(isCalendarUrl("https://mail.google.com/")).toBe(false);
    expect(isCalendarUrl("https://calendar.google.com.evil.example/")).toBe(false);
    expect(isCalendarUrl("http://calendar.google.com/")).toBe(false);
    expect(isCalendarUrl(undefined)).toBe(false);
    expect(isCalendarUrl("not a url")).toBe(false);
  });

  it("見つからなかった人の文言", () => {
    expect(msgMissing([{ id: "a@x.com", name: "A" }, { id: "b@x.com", name: "" }])).toBe("見つからなかった人: A、b@x.com");
  });
});

describe("manifest と権限", () => {
  const manifest = JSON.parse(readFileSync("src/manifest.json", "utf8"));

  it("Manifest V3 で、読めるのは calendar.google.com だけ", () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.host_permissions).toEqual(["https://calendar.google.com/*"]);
    expect(manifest.permissions).toEqual(["storage"]);
    expect(manifest.content_scripts.map((c: { matches: string[] }) => c.matches)).toEqual([["https://calendar.google.com/*"]]);
    expect(manifest.optional_permissions).toBeUndefined();
    expect(manifest.optional_host_permissions).toBeUndefined();
  });

  it("拡張機能の画面は外部へ通信できない", () => {
    expect(manifest.content_security_policy.extension_pages).toContain("connect-src 'none'");
  });

  it("ソースに外部への通信や同期する保存先を使うコードがない", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|html)$/.test(name)) files.push(p);
      }
    };
    walk("src");
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|storage\.sync|https?:\/\/(?!calendar\.google\.com)/);
    }
  });
});

describe("アイコン", () => {
  const manifest = JSON.parse(readFileSync("src/manifest.json", "utf8"));
  const expected = { "16": "icons/icon-16.png", "32": "icons/icon-32.png", "48": "icons/icon-48.png", "128": "icons/icon-128.png" };

  it("icons と action.default_icon の両方に、16・32・48・128 px を設定している", () => {
    expect(manifest.icons).toEqual(expected);
    expect(manifest.action.default_icon).toEqual(expected);
  });

  it.each(Object.entries(expected))("%s px のファイルがあり、その大きさの PNG になっている", (size, path) => {
    const file = join("src", path);
    expect(existsSync(file)).toBe(true);
    const png = readFileSync(file);
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    // IHDR の幅と高さ
    expect(png.readUInt32BE(16)).toBe(Number(size));
    expect(png.readUInt32BE(20)).toBe(Number(size));
  });

  it.each(Object.entries(expected))("%s px の PNG が assets/icon.svg から作り直したものと同じ（npm run icons を忘れていない）", (size, path) => {
    const svg = readFileSync("assets/icon.svg", "utf8");
    const rendered = new Resvg(svg, { fitTo: { mode: "width", value: Number(size) } }).render().asPng();
    expect(Buffer.compare(rendered, readFileSync(join("src", path)))).toBe(0);
  });
});

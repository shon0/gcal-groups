import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/content/handler";
import { applyPlan, decodeCalendarId, ensureSidebarOpen, isSidebarOpen, readSidebar, SidebarUnreadableError } from "../src/content/sidebar";
import { ALICE, BOB, buildFakeSidebar, CAROL, HOLIDAYS, ME, standardSidebar, TASKS } from "./fixtures/sidebar";

describe("decodeCalendarId", () => {
  it("base64 の data-id を ID に戻す", () => {
    expect(decodeCalendarId(btoa("alice@example.com"))).toBe("alice@example.com");
    expect(decodeCalendarId(btoa("ja.japanese#holiday@group.v.calendar.google.com"))).toBe(
      "ja.japanese#holiday@group.v.calendar.google.com",
    );
  });

  it("末尾の = が省かれていても戻せる", () => {
    expect(decodeCalendarId(btoa("bob@example.com").replace(/=+$/, ""))).toBe("bob@example.com");
  });

  it("base64 でなくメールアドレスそのものなら、そのまま使う", () => {
    expect(decodeCalendarId("alice@example.com")).toBe("alice@example.com");
  });

  it("空や読めない値は null", () => {
    expect(decodeCalendarId("")).toBeNull();
    expect(decodeCalendarId("   ")).toBeNull();
    expect(decodeCalendarId("!!!")).toBeNull();
  });
});

describe("readSidebar", () => {
  it("名前・チェック・見出し（日本語の aria-label）を読む", () => {
    const { doc } = standardSidebar();
    const cals = readSidebar(doc);
    expect(cals.find((c) => c.id === ME.id)).toEqual({ ...ME, section: "mine", checked: true });
    expect(cals.find((c) => c.id === TASKS.id)?.section).toBe("mine");
    expect(cals.find((c) => c.id === HOLIDAYS.id)).toEqual({ ...HOLIDAYS, section: "other", checked: true });
    expect(cals.find((c) => c.id === CAROL.id)).toEqual({ ...CAROL, section: "other", checked: false });
    expect(cals).toHaveLength(8);
  });

  it("英語の aria-label でも見分ける", () => {
    const { doc } = buildFakeSidebar({
      mine: [{ ...ME, checked: true }],
      other: [{ ...ALICE }],
      labels: { mine: "My calendars", other: "Other calendars" },
    });
    expect(readSidebar(doc).map((c) => c.section)).toEqual(["mine", "other"]);
  });

  it("aria-label がなければ、並び順（1 つ目の一覧がマイカレンダー）で見分ける", () => {
    const { doc } = buildFakeSidebar({
      mine: [{ ...ME, checked: true }],
      other: [{ ...ALICE }, { ...BOB }],
      labels: { mine: null, other: null },
    });
    expect(readSidebar(doc).map((c) => c.section)).toEqual(["mine", "other", "other"]);
  });

  it("予定の中身は読まない（返すのは ID・名前・見出し・チェックだけ）", () => {
    const { doc } = standardSidebar();
    const json = JSON.stringify(readSidebar(doc));
    expect(json).not.toContain("極秘の会議");
    for (const c of readSidebar(doc)) expect(Object.keys(c).sort()).toEqual(["checked", "id", "name", "section"]);
  });

  it("data-id のない項目は飛ばす", () => {
    const { doc } = standardSidebar();
    const li = doc.querySelector('li[role="listitem"]')!;
    li.querySelector("[data-id]")!.removeAttribute("data-id");
    expect(readSidebar(doc).map((c) => c.id)).not.toContain(ME.id);
  });

  it("カレンダーの項目が 1 件も読めなければ SidebarUnreadableError", () => {
    const doc = document.implementation.createHTMLDocument("x");
    doc.body.innerHTML = '<div role="list"><li role="listitem"><div>形が変わった</div></li></div>';
    expect(() => readSidebar(doc)).toThrow(SidebarUnreadableError);
  });
});

describe("applyPlan", () => {
  it("data-id の要素を押して付け外しし、すでに望む状態のものは押さない", async () => {
    const fake = standardSidebar();
    const failed = await applyPlan(fake.doc, { check: [CAROL.id, ME.id], uncheck: [BOB.id], missing: [] });
    expect(failed).toEqual([]);
    expect(fake.clicks).toEqual([CAROL.id, BOB.id]);
    expect(fake.state()[CAROL.id]).toBe(true);
    expect(fake.state()[BOB.id]).toBe(false);
  });

  it("押したあと遅れてチェックが変わっても待つ", async () => {
    const fake = standardSidebar({ delayMs: 30 });
    const failed = await applyPlan(fake.doc, { check: [CAROL.id], uncheck: [ALICE.id], missing: [] }, { pollMs: 5 });
    expect(failed).toEqual([]);
    expect(fake.state()[CAROL.id]).toBe(true);
    expect(fake.state()[ALICE.id]).toBe(false);
  });

  it("押すたびに左の欄が描き直されても、探し直して続ける", async () => {
    const fake = standardSidebar({ rerender: true });
    const failed = await applyPlan(fake.doc, { check: [CAROL.id], uncheck: [ALICE.id, BOB.id], missing: [] });
    expect(failed).toEqual([]);
    expect(fake.state()).toMatchObject({ [CAROL.id]: true, [ALICE.id]: false, [BOB.id]: false });
  });

  it("押してもチェックが変わらなければ failed に入れる", async () => {
    const fake = standardSidebar({ inert: true });
    const failed = await applyPlan(fake.doc, { check: [CAROL.id], uncheck: [], missing: [] }, { timeoutMs: 20, pollMs: 5 });
    expect(failed).toEqual([CAROL.id]);
  });

  it("途中で消えた人は failed に入れ、ほかは続ける", async () => {
    const fake = standardSidebar();
    const failed = await applyPlan(fake.doc, { check: ["ghost@example.com", CAROL.id], uncheck: [], missing: [] });
    expect(failed).toEqual(["ghost@example.com"]);
    expect(fake.state()[CAROL.id]).toBe(true);
  });
});

describe("handleRequest", () => {
  it("左の欄が読めなければ unreadable を返す", async () => {
    const doc = document.implementation.createHTMLDocument("x");
    for (const type of ["list", "showAll"] as const) {
      expect(await handleRequest(doc, { type })).toEqual({ ok: false, error: "unreadable" });
    }
    expect(await handleRequest(doc, { type: "switch", members: [] })).toEqual({ ok: false, error: "unreadable" });
  });

  it("切り替えのあと、新しい状態と見つからなかった人を返す", async () => {
    const fake = standardSidebar();
    const gone = { id: "dave@example.com", name: "Dave" };
    const res = await handleRequest(fake.doc, { type: "switch", members: [{ ...CAROL }, gone] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.missing).toEqual([gone]);
    expect(res.failed).toEqual([]);
    expect(res.calendars.find((c) => c.id === CAROL.id)?.checked).toBe(true);
    expect(res.calendars.find((c) => c.id === ALICE.id)?.checked).toBe(false);
  });
});

describe("handleRequest の peek（開いたときの人数）", () => {
  it("左のメニューが開いていれば、何も押さずに読む", async () => {
    const fake = standardSidebar();
    const res = await handleRequest(fake.doc, { type: "peek" });
    expect(res.ok && res.calendars.map((c) => c.id)).toContain(ALICE.id);
    expect(fake.clicks).toEqual([]);
    expect(fake.menuClicks()).toBe(0);
  });

  it.each(["removed", "hidden"] as const)("左のメニューが閉じていれば（%s）、開かずに unreadable", async (drawer) => {
    const fake = standardSidebar({ drawer });
    expect(await handleRequest(fake.doc, { type: "peek" }, { pollMs: 1, openTimeoutMs: 10 })).toEqual({ ok: false, error: "unreadable" });
    expect(fake.menuClicks()).toBe(0);
    expect(fake.drawerOpen()).toBe(false);
  });
});

describe("左のメニューが閉じているとき", () => {
  it.each(["removed", "hidden"] as const)("閉じていれば（%s）メニューのボタンを押して開く", async (drawer) => {
    const fake = standardSidebar({ drawer });
    expect(isSidebarOpen(fake.doc)).toBe(false);
    expect(await ensureSidebarOpen(fake.doc, { pollMs: 1 })).toBe(true);
    expect(fake.menuClicks()).toBe(1);
    expect(fake.drawerOpen()).toBe(true);
  });

  it("開いていればボタンを押さない（閉じてしまわない）", async () => {
    const fake = standardSidebar();
    expect(await ensureSidebarOpen(fake.doc)).toBe(true);
    expect(fake.menuClicks()).toBe(0);
    expect(fake.drawerOpen()).toBe(true);
  });

  it.each(["en", "gb-svg"] as const)("英語の aria-label や #gb の svg のボタン（%s）でも開ける", async (menuButton) => {
    const fake = standardSidebar({ drawer: "removed", menuButton });
    expect(await ensureSidebarOpen(fake.doc, { pollMs: 1 })).toBe(true);
    expect(fake.drawerOpen()).toBe(true);
  });

  it("押してから遅れて開いても待つ", async () => {
    const fake = standardSidebar({ drawer: "removed", openDelayMs: 30 });
    expect(await ensureSidebarOpen(fake.doc, { pollMs: 5 })).toBe(true);
  });

  it("ボタンがなければ開けない", async () => {
    const fake = standardSidebar({ drawer: "removed", menuButton: "none" });
    expect(await ensureSidebarOpen(fake.doc, { pollMs: 1, openTimeoutMs: 10 })).toBe(false);
  });

  it("押しても開かなければ、1 回だけ押してあきらめる", async () => {
    const fake = standardSidebar({ drawer: "removed", menuButton: "broken" });
    expect(await ensureSidebarOpen(fake.doc, { pollMs: 1, openTimeoutMs: 10 })).toBe(false);
    expect(fake.menuClicks()).toBe(1);
  });

  it("閉じた状態から開いて切り替え、メニューは開いたまま残す", async () => {
    const fake = standardSidebar({ drawer: "hidden" });
    const res = await handleRequest(fake.doc, { type: "switch", members: [{ ...CAROL }] }, { pollMs: 1 });
    expect(res.ok).toBe(true);
    expect(fake.state()).toMatchObject({ [CAROL.id]: true, [ALICE.id]: false, [BOB.id]: false, [ME.id]: true });
    expect(fake.drawerOpen()).toBe(true);
    expect(fake.menuClicks()).toBe(1);
  });

  it("開けなければ unreadable を返し、何も押さない", async () => {
    const fake = standardSidebar({ drawer: "hidden", menuButton: "broken" });
    const res = await handleRequest(fake.doc, { type: "showAll" }, { pollMs: 1, openTimeoutMs: 10 });
    expect(res).toEqual({ ok: false, error: "unreadable" });
    expect(fake.clicks).toEqual([]);
  });
});

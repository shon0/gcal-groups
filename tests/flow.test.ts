/**
 * ポップアップと、左の欄を模したカレンダー画面をつないで、
 * 作成 → 切り替え → すべて表示 の流れを確かめる。
 */
import { beforeEach, describe, expect, it } from "vitest";
import { MSG_OPEN_CALENDAR, MSG_UNREADABLE } from "../src/core/messages";
import { handleRequest } from "../src/content/handler";
import { PopupApp } from "../src/popup/app";
import type { BridgeResult, CalendarBridge } from "../src/popup/bridge";
import { createMemoryStore } from "../src/popup/store";
import { ALICE, BIRTHDAYS, BOB, CAROL, HOLIDAYS, ME, standardSidebar, TASKS, TEAM_CAL, type FakeSidebar } from "./fixtures/sidebar";

function bridgeTo(fake: FakeSidebar | null): CalendarBridge & { calendarOpen: boolean } {
  const b = {
    calendarOpen: fake !== null,
    async send(req: Parameters<CalendarBridge["send"]>[0]): Promise<BridgeResult> {
      if (!b.calendarOpen || !fake) return { ok: false, error: "no-calendar" };
      // メッセージの受け渡しと同じく、JSON にできる値だけが渡るようにする
      return JSON.parse(JSON.stringify(await handleRequest(fake.doc, JSON.parse(JSON.stringify(req)), { pollMs: 1, openTimeoutMs: 20 })));
    },
  };
  return b;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

async function click(root: HTMLElement, selector: string) {
  const el = root.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`not found: ${selector}\n${root.innerHTML}`);
  el.click();
  // 押したあとの非同期の処理（メッセージ・保存・再描画）を待つ
  for (let i = 0; i < 20; i++) await flush();
}

function groupRow(root: HTMLElement, name: string): HTMLElement {
  const row = Array.from(root.querySelectorAll<HTMLElement>("li.group")).find(
    (li) => li.querySelector(".switch")?.textContent === name,
  );
  if (!row) throw new Error(`group not found: ${name}`);
  return row;
}

async function createGroup(root: HTMLElement, name: string, people: string[]) {
  await click(root, "#new-group");
  const input = root.querySelector<HTMLInputElement>("#group-name")!;
  input.value = name;
  for (const box of root.querySelectorAll<HTMLInputElement>('#people input[type="checkbox"]')) {
    box.checked = people.includes(box.value);
  }
  await click(root, "#save");
}

const statusText = (root: HTMLElement) => root.querySelector("#status .status-text")?.textContent ?? "";

describe("作成 → 切り替え → すべて表示", () => {
  let root: HTMLElement;
  let fake: FakeSidebar;
  let store: ReturnType<typeof createMemoryStore>;
  let app: PopupApp;
  let bridge: ReturnType<typeof bridgeTo>;
  let confirmAnswer: boolean;
  let ids: number;

  beforeEach(async () => {
    document.body.innerHTML = '<main id="app"></main>';
    root = document.getElementById("app")!;
    fake = standardSidebar();
    store = createMemoryStore();
    bridge = bridgeTo(fake);
    confirmAnswer = true;
    ids = 0;
    app = new PopupApp({ root, store, bridge, confirm: () => confirmAnswer, newId: () => `g${++ids}` });
    await app.start();
  });

  it("グループを作り、切り替え、すべて表示に戻す", async () => {
    expect(root.textContent).toContain("グループはまだありません");

    // 作成: 選べるのは「他のカレンダー」の人だけ
    await click(root, "#new-group");
    const choices = Array.from(root.querySelectorAll<HTMLInputElement>('#people input[type="checkbox"]')).map((b) => b.value);
    expect(choices).toEqual([ALICE.id, BOB.id, CAROL.id]);
    await click(root, "#cancel");

    await createGroup(root, "開発チーム", [ALICE.id, CAROL.id]);
    expect(store.groups).toEqual([
      { id: "g1", name: "開発チーム", members: [{ ...ALICE }, { ...CAROL }] },
    ]);
    expect(groupRow(root, "開発チーム").textContent).toContain("2人");

    // 切り替え
    await click(groupRow(root, "開発チーム"), ".switch");
    expect(statusText(root)).toBe("「開発チーム」に切り替えました");
    expect(fake.state()).toEqual({
      [ME.id]: true,
      [TASKS.id]: true,
      [BIRTHDAYS.id]: false, // 人以外は触らない
      [HOLIDAYS.id]: true,
      [ALICE.id]: true,
      [BOB.id]: false,
      [CAROL.id]: true,
      [TEAM_CAL.id]: false,
    });

    // すべて表示
    await click(root, "#show-all");
    expect(statusText(root)).toBe("すべて表示しました");
    expect(fake.state()).toMatchObject({ [ME.id]: true, [ALICE.id]: true, [BOB.id]: true, [CAROL.id]: true });
    expect(fake.state()[BIRTHDAYS.id]).toBe(false);
    expect(fake.state()[TEAM_CAL.id]).toBe(false);
  });

  it("2 つのグループを行き来できる", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    await createGroup(root, "PMチーム", [BOB.id, CAROL.id]);

    await click(groupRow(root, "開発チーム"), ".switch");
    expect(fake.state()).toMatchObject({ [ALICE.id]: true, [BOB.id]: false, [CAROL.id]: false, [ME.id]: true });

    await click(groupRow(root, "PMチーム"), ".switch");
    expect(fake.state()).toMatchObject({ [ALICE.id]: false, [BOB.id]: true, [CAROL.id]: true, [ME.id]: true });
  });

  it("編集で人を入れ替え、名前を変えられる", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    await click(groupRow(root, "開発チーム"), ".edit");
    const boxes = root.querySelectorAll<HTMLInputElement>('#people input[type="checkbox"]');
    expect(Array.from(boxes).filter((b) => b.checked).map((b) => b.value)).toEqual([ALICE.id]);

    root.querySelector<HTMLInputElement>("#group-name")!.value = "開発";
    for (const b of boxes) b.checked = b.value === BOB.id;
    await click(root, "#save");

    expect(store.groups).toEqual([{ id: "g1", name: "開発", members: [{ ...BOB }] }]);
  });

  it("グループ名が空なら保存しない", async () => {
    await click(root, "#new-group");
    await click(root, "#save");
    expect(root.querySelector("#form-error")?.textContent).toBe("グループ名を入れてください");
    expect(store.groups).toEqual([]);
  });

  it("削除は確かめてから消す", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    confirmAnswer = false;
    await click(groupRow(root, "開発チーム"), ".delete");
    expect(store.groups).toHaveLength(1);

    confirmAnswer = true;
    await click(groupRow(root, "開発チーム"), ".delete");
    expect(store.groups).toEqual([]);
    expect(root.textContent).toContain("グループはまだありません");
  });

  it("グループの人が「他のカレンダー」から消えていたら、飛ばして名前を出す", async () => {
    await store.save([
      { id: "g9", name: "昔のチーム", members: [{ ...ALICE }, { id: "dave@example.com", name: "Dave" }] },
    ]);
    await app.start();
    await click(groupRow(root, "昔のチーム"), ".switch");
    expect(statusText(root)).toBe("見つからなかった人: Dave");
    expect(fake.state()).toMatchObject({ [ALICE.id]: true, [BOB.id]: false, [CAROL.id]: false });
  });

  it("編集では、消えた人も外せるように出す", async () => {
    await store.save([{ id: "g9", name: "昔のチーム", members: [{ id: "dave@example.com", name: "Dave" }] }]);
    await app.start();
    await click(groupRow(root, "昔のチーム"), ".edit");
    const dave = root.querySelector<HTMLInputElement>('#people input[value="dave@example.com"]')!;
    expect(dave.checked).toBe(true);
    expect(dave.closest("label")?.textContent).toContain("見つかりません");
    dave.checked = false;
    await click(root, "#save");
    expect(store.groups[0].members).toEqual([]);
  });

  it("名前が変わっても、ID で同じ人として切り替える", async () => {
    await store.save([{ id: "g9", name: "チーム", members: [{ id: CAROL.id, name: "旧姓のCarol" }] }]);
    await app.start();
    await click(groupRow(root, "チーム"), ".switch");
    expect(statusText(root)).toBe("「チーム」に切り替えました");
    expect(fake.state()[CAROL.id]).toBe(true);
  });

  it("カレンダーの画面が開いていなければ、そう伝える（切り替え・すべて表示・作成）", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    bridge.calendarOpen = false;

    await click(groupRow(root, "開発チーム"), ".switch");
    expect(statusText(root)).toBe(MSG_OPEN_CALENDAR);
    await click(root, "#show-all");
    expect(statusText(root)).toBe(MSG_OPEN_CALENDAR);
    await click(root, "#new-group");
    expect(statusText(root)).toBe(MSG_OPEN_CALENDAR);
    expect(root.querySelector("#group-name")).toBeNull();
  });

  it("左の欄が読めなければ、そう伝える", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    fake.doc.body.innerHTML = "<div>作り替えられた画面</div>";

    await click(groupRow(root, "開発チーム"), ".switch");
    expect(statusText(root)).toBe(MSG_UNREADABLE);
    await click(root, "#new-group");
    expect(statusText(root)).toBe(MSG_UNREADABLE);
  });

  it("拡張機能を入れる前から開いていた画面では、再読み込みを勧める", async () => {
    app = new PopupApp({
      root,
      store,
      bridge: { send: async () => ({ ok: false, error: "not-ready" }) },
      confirm: () => true,
      newId: () => "x",
    });
    await app.start();
    await click(root, "#show-all");
    expect(statusText(root)).toBe(MSG_UNREADABLE);
    expect(root.querySelector(".status-hint")?.textContent).toContain("再読み込み");
  });

  it("グループ名に HTML を入れても、文字として出す", async () => {
    await createGroup(root, '<img src=x onerror="alert(1)">', [ALICE.id]);
    expect(root.querySelector("img")).toBeNull();
    expect(root.textContent).toContain('<img src=x onerror="alert(1)">');
  });

  it("左のメニューが閉じていても、開いてから作成 → 切り替え → すべて表示する", async () => {
    fake = standardSidebar({ drawer: "removed" });
    bridge = bridgeTo(fake);
    app = new PopupApp({ root, store, bridge, confirm: () => true, newId: () => "g1" });
    await app.start();

    await createGroup(root, "開発チーム", [CAROL.id]);
    expect(fake.menuClicks()).toBe(1);
    expect(store.groups[0].members).toEqual([{ ...CAROL }]);

    await click(groupRow(root, "開発チーム"), ".switch");
    expect(statusText(root)).toBe("「開発チーム」に切り替えました");
    expect(fake.state()).toMatchObject({ [ME.id]: true, [ALICE.id]: false, [BOB.id]: false, [CAROL.id]: true });

    await click(root, "#show-all");
    expect(fake.state()).toMatchObject({ [ALICE.id]: true, [BOB.id]: true, [CAROL.id]: true });
    // 開いたメニューはそのまま。開いたあとは押し直さない
    expect(fake.drawerOpen()).toBe(true);
    expect(fake.menuClicks()).toBe(1);
  });

  it("左のメニューを開けなければ、読めなかった文言と、メニューを開く補足を出す", async () => {
    fake = standardSidebar({ drawer: "hidden", menuButton: "broken" });
    bridge = bridgeTo(fake);
    await store.save([{ id: "g1", name: "開発チーム", members: [{ ...ALICE }] }]);
    app = new PopupApp({ root, store, bridge, confirm: () => true, newId: () => "x" });
    await app.start();

    await click(groupRow(root, "開発チーム"), ".switch");
    expect(statusText(root)).toBe(MSG_UNREADABLE);
    expect(root.querySelector(".status-hint")?.textContent).toBe("左のメニューが閉じていれば開いてから、もう一度押してください");
    expect(fake.clicks).toEqual([]);

    await click(root, "#new-group");
    expect(statusText(root)).toBe(MSG_UNREADABLE);
    expect(root.querySelector("#group-name")).toBeNull();
  });
});

/**
 * ポップアップと、左の欄を模したカレンダー画面をつないで、
 * 作成 → 選ぶ（複数）→ 選択を外して全員を表示 の流れを確かめる。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
    (li) => li.querySelector(".name")?.textContent === name,
  );
  if (!row) throw new Error(`group not found: ${name}\n${root.innerHTML}`);
  return row;
}

/** 行を押す（行のどこを押しても選択が付け外しされる。ここではグループ名を押す） */
async function pick(root: HTMLElement, name: string) {
  await click(groupRow(root, name), ".name");
}

/** 「⋯」を押して、出たメニューの項目を押す */
async function menu(root: HTMLElement, name: string, item: "edit" | "duplicate" | "delete") {
  await click(groupRow(root, name), ".more");
  await click(groupRow(root, name), `.menu .${item}`);
}

const selectedNames = (root: HTMLElement) =>
  Array.from(root.querySelectorAll("li.group.selected .name")).map((n) => n.textContent);
const checkedNames = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>("li.group"))
    .filter((li) => li.querySelector<HTMLInputElement>(".pick-box")!.checked)
    .map((li) => li.querySelector(".name")!.textContent);
const visibleCount = (root: HTMLElement) => root.querySelector("#visible-count")?.textContent ?? null;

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

describe("作成 → 選ぶ → 全員を表示", () => {
  let root: HTMLElement;
  let fake: FakeSidebar;
  let store: ReturnType<typeof createMemoryStore>;
  let app: PopupApp;
  let bridge: ReturnType<typeof bridgeTo>;
  let confirmAnswer: boolean;
  let confirms: string[];
  let ids: number;

  beforeEach(async () => {
    document.body.innerHTML = '<main id="app"></main>';
    root = document.getElementById("app")!;
    fake = standardSidebar();
    store = createMemoryStore();
    bridge = bridgeTo(fake);
    confirmAnswer = true;
    confirms = [];
    ids = 0;
    app = new PopupApp({
      root,
      store,
      bridge,
      confirm: (m) => {
        confirms.push(m);
        return confirmAnswer;
      },
      newId: () => `g${++ids}`,
    });
    await app.start();
  });


  /** ポップアップを閉じて開き直す（同じ保存先・同じカレンダー画面で、新しい画面を作る） */
  async function reopen() {
    app = new PopupApp({ root, store, bridge, confirm: () => confirmAnswer, newId: () => `g${++ids}` });
    await app.start();
    for (let i = 0; i < 20; i++) await flush();
  }

  it("グループを作り、選び、選択を外して全員を表示に戻す", async () => {
    expect(root.textContent).toContain("グループはまだありません");

    // 作成: 選べるのは「他のカレンダー」の人だけ
    await click(root, "#new-group");
    const choices = Array.from(root.querySelectorAll<HTMLInputElement>('#people input[type="checkbox"]')).map((b) => b.value);
    expect(choices).toEqual([ALICE.id, BOB.id, CAROL.id]);
    await click(root, "#cancel");

    await createGroup(root, "開発チーム", [ALICE.id, CAROL.id]);
    expect(store.groups).toEqual([{ id: "g1", name: "開発チーム", members: [{ ...ALICE }, { ...CAROL }] }]);
    // グループ名の下に人数と名前
    expect(groupRow(root, "開発チーム").querySelector(".members")?.textContent).toBe("2人 · Alice、Carol");
    expect(selectedNames(root)).toEqual([]);

    // 行を押すと選ばれ、その場で反映される
    await pick(root, "開発チーム");
    expect(statusText(root)).toBe("「開発チーム」の人を表示しました");
    expect(selectedNames(root)).toEqual(["開発チーム"]);
    expect(checkedNames(root)).toEqual(["開発チーム"]);
    expect(store.selected).toEqual(["g1"]);
    expect(visibleCount(root)).toBe("表示中: 2人");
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

    // 選択を外して全員を表示
    await click(root, "#show-all");
    expect(statusText(root)).toBe("選択を外して全員を表示しました");
    expect(selectedNames(root)).toEqual([]);
    expect(store.selected).toEqual([]);
    expect(visibleCount(root)).toBe("表示中: 3人");
    expect(fake.state()).toMatchObject({ [ME.id]: true, [ALICE.id]: true, [BOB.id]: true, [CAROL.id]: true });
    expect(fake.state()[BIRTHDAYS.id]).toBe(false);
    expect(fake.state()[TEAM_CAL.id]).toBe(false);
  });

  it("2 つのグループを同時に選ぶと、両方の人を合わせて表示し、重なる人は 1 回だけ数える", async () => {
    await createGroup(root, "開発チーム", [ALICE.id, BOB.id]);
    await createGroup(root, "PMチーム", [BOB.id, CAROL.id]);
    await createGroup(root, "デザイン", [CAROL.id]);

    await pick(root, "開発チーム");
    expect(fake.state()).toMatchObject({ [ALICE.id]: true, [BOB.id]: true, [CAROL.id]: false, [ME.id]: true });
    expect(visibleCount(root)).toBe("表示中: 2人");

    await pick(root, "PMチーム");
    expect(selectedNames(root)).toEqual(["開発チーム", "PMチーム"]);
    expect(store.selected).toEqual(["g1", "g2"]);
    expect(fake.state()).toMatchObject({ [ALICE.id]: true, [BOB.id]: true, [CAROL.id]: true, [ME.id]: true });
    expect(visibleCount(root)).toBe("表示中: 3人"); // Bob は 2 つのグループにいるが 1 人
    expect(statusText(root)).toBe("「開発チーム」「PMチーム」の人を表示しました");
    // 重なる Bob は 1 回だけ扱う（2 回押して戻ったりしない）
    expect(fake.clicks.filter((id) => id === BOB.id).length).toBeLessThanOrEqual(1);
  });

  it("もう一度押すと選択が外れ、残りの選択に合わせて表示し直す", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    await createGroup(root, "PMチーム", [BOB.id]);
    await pick(root, "開発チーム");
    await pick(root, "PMチーム");
    expect(fake.state()).toMatchObject({ [ALICE.id]: true, [BOB.id]: true, [CAROL.id]: false });

    await pick(root, "開発チーム");
    expect(selectedNames(root)).toEqual(["PMチーム"]);
    expect(store.selected).toEqual(["g2"]);
    expect(fake.state()).toMatchObject({ [ALICE.id]: false, [BOB.id]: true, [CAROL.id]: false, [ME.id]: true });
    expect(visibleCount(root)).toBe("表示中: 1人");
  });

  it("最後の選択を外すと、全員を表示する", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    await pick(root, "開発チーム");
    expect(fake.state()).toMatchObject({ [ALICE.id]: true, [BOB.id]: false, [CAROL.id]: false });

    await pick(root, "開発チーム");
    expect(selectedNames(root)).toEqual([]);
    expect(store.selected).toEqual([]);
    expect(statusText(root)).toBe("選択を外して全員を表示しました");
    expect(fake.state()).toMatchObject({ [ME.id]: true, [ALICE.id]: true, [BOB.id]: true, [CAROL.id]: true });
  });

  it("チェック欄そのものを押しても選べる", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    await click(groupRow(root, "開発チーム"), ".pick-box");
    expect(selectedNames(root)).toEqual(["開発チーム"]);
    expect(fake.state()).toMatchObject({ [ALICE.id]: true, [BOB.id]: false });
  });

  it("選択は保存され、開き直しても印が残り、表示中の人数も出る", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    await createGroup(root, "PMチーム", [BOB.id, CAROL.id]);
    await pick(root, "PMチーム");

    await reopen();
    expect(selectedNames(root)).toEqual(["PMチーム"]);
    expect(checkedNames(root)).toEqual(["PMチーム"]);
    expect(visibleCount(root)).toBe("表示中: 2人");
    expect(statusText(root)).toBe("");
  });

  it("開き直したとき、左の欄を手で変えていれば、人数は今の左の欄に合わせる", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    await pick(root, "開発チーム");
    fake.doc.querySelector<HTMLElement>(`[data-id="${btoa(BOB.id)}"]`)!.click(); // 手で Bob を付ける
    for (let i = 0; i < 5; i++) await flush();

    await reopen();
    expect(selectedNames(root)).toEqual(["開発チーム"]);
    expect(visibleCount(root)).toBe("表示中: 2人");
  });

  it("開いただけでは、閉じている左のメニューを開かず、人数も出さない", async () => {
    fake = standardSidebar({ drawer: "removed" });
    bridge = bridgeTo(fake);
    await store.save([{ id: "g1", name: "開発チーム", members: [{ ...ALICE }] }]);
    await store.saveSelected(["g1"]);
    await reopen();
    expect(fake.menuClicks()).toBe(0);
    expect(visibleCount(root)).toBeNull();
    expect(selectedNames(root)).toEqual(["開発チーム"]);
    expect(statusText(root)).toBe("");
  });

  it("カレンダーの画面が開いていないところで開いても、印は残し、人数は出さない", async () => {
    await store.save([{ id: "g1", name: "開発チーム", members: [{ ...ALICE }] }]);
    await store.saveSelected(["g1"]);
    bridge.calendarOpen = false;
    await reopen();
    expect(selectedNames(root)).toEqual(["開発チーム"]);
    expect(visibleCount(root)).toBeNull();
    expect(statusText(root)).toBe("");
  });

  it("保存された選択に消えたグループの ID があれば無視する", async () => {
    await store.save([{ id: "g1", name: "開発チーム", members: [{ ...ALICE }] }]);
    await store.saveSelected(["gone", "g1"]);
    await reopen();
    expect(selectedNames(root)).toEqual(["開発チーム"]);
    await pick(root, "開発チーム");
    expect(store.selected).toEqual([]);
  });

  it("カレンダーに反映できなければ、選択を変えない", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    await createGroup(root, "PMチーム", [BOB.id]);
    await pick(root, "開発チーム");
    bridge.calendarOpen = false;

    await pick(root, "PMチーム");
    expect(statusText(root)).toBe(MSG_OPEN_CALENDAR);
    expect(selectedNames(root)).toEqual(["開発チーム"]);
    expect(checkedNames(root)).toEqual(["開発チーム"]);
    expect(store.selected).toEqual(["g1"]);

    await click(root, "#show-all");
    expect(statusText(root)).toBe(MSG_OPEN_CALENDAR);
    expect(store.selected).toEqual(["g1"]);
  });

  it("選択がなくても「選択を外して全員を表示」で全員にチェックを付ける", async () => {
    expect(fake.state()[CAROL.id]).toBe(false);
    await click(root, "#show-all");
    expect(fake.state()).toMatchObject({ [ALICE.id]: true, [BOB.id]: true, [CAROL.id]: true, [ME.id]: true });
    expect(statusText(root)).toBe("選択を外して全員を表示しました");
  });

  describe("⋯ のメニュー", () => {
    beforeEach(async () => {
      await createGroup(root, "開発チーム", [ALICE.id, BOB.id]);
      await createGroup(root, "PMチーム", [CAROL.id]);
    });

    it("押すと編集・複製・削除が出て、もう一度押すと閉じる", async () => {
      expect(root.querySelector(".menu")).toBeNull();
      await click(groupRow(root, "開発チーム"), ".more");
      const items = Array.from(groupRow(root, "開発チーム").querySelectorAll(".menu button")).map((b) => b.textContent);
      expect(items).toEqual(["編集", "複製", "削除"]);
      expect(groupRow(root, "PMチーム").querySelector(".menu")).toBeNull();
      // ⋯ を押しても選択は変わらない
      expect(selectedNames(root)).toEqual([]);
      expect(fake.clicks).toEqual([]);

      await click(groupRow(root, "開発チーム"), ".more");
      expect(root.querySelector(".menu")).toBeNull();
    });

    it("メニューは行の中に重ねて出し、一覧の行の数も並びも変えない", async () => {
      const before = Array.from(root.querySelectorAll("#groups > li")).map((li) => (li as HTMLElement).dataset.groupId);
      await click(groupRow(root, "開発チーム"), ".more");
      expect(Array.from(root.querySelectorAll("#groups > li")).map((li) => (li as HTMLElement).dataset.groupId)).toEqual(before);
      const menuEl = root.querySelector("#group-menu")!;
      expect(menuEl.parentElement).toBe(groupRow(root, "開発チーム"));
      expect(menuEl.classList.contains("down")).toBe(true);
      // 行の箱（.row）の中ではなく、その外に置く（行の枠を広げない）
      expect(groupRow(root, "開発チーム").querySelector(".row #group-menu")).toBeNull();
    });

    describe("ポップアップの下端で切れない", () => {
      /** レイアウトのない jsdom で、行・メニュー・main の位置を決めて測らせる */
      function layout(opts: { rowTop: number; rowBottom: number; menuHeight: number; mainBottom: number; innerHeight: number }) {
        const rect = (top: number, bottom: number) => ({ top, bottom, height: bottom - top, left: 0, right: 320, width: 320, x: 0, y: top, toJSON() {} }) as DOMRect;
        vi.spyOn(window, "innerHeight", "get").mockReturnValue(opts.innerHeight);
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
          if (this.id === "group-menu") return rect(0, opts.menuHeight);
          if (this.classList.contains("row")) return rect(opts.rowTop, opts.rowBottom);
          if (this.id === "app") return rect(0, opts.mainBottom + (parseFloat((this as HTMLElement).style.minHeight) > opts.mainBottom ? parseFloat((this as HTMLElement).style.minHeight) - opts.mainBottom : 0));
          return rect(0, 0);
        });
      }
      afterEach(() => vi.restoreAllMocks());

      it("下に収まれば下に出す", async () => {
        layout({ rowTop: 46, rowBottom: 99, menuHeight: 100, mainBottom: 300, innerHeight: 300 });
        await click(groupRow(root, "開発チーム"), ".more");
        expect(root.querySelector("#group-menu")!.className).toBe("menu down");
        expect(root.style.minHeight).toBe("");
      });

      it("最後の行で下に収まらなければ、上に出す", async () => {
        layout({ rowTop: 109, rowBottom: 162, menuHeight: 100, mainBottom: 230, innerHeight: 230 });
        await click(groupRow(root, "PMチーム"), ".more");
        expect(root.querySelector("#group-menu")!.className).toBe("menu up");
        expect(root.style.minHeight).toBe("");
      });

      it("窓が main より高ければ、窓の下端まで使う", async () => {
        layout({ rowTop: 109, rowBottom: 162, menuHeight: 100, mainBottom: 230, innerHeight: 400 });
        await click(groupRow(root, "PMチーム"), ".more");
        expect(root.querySelector("#group-menu")!.className).toBe("menu down");
      });

      it("上にも下にも収まらなければ、下に出してポップアップを伸ばし、閉じたら戻す", async () => {
        layout({ rowTop: 46, rowBottom: 99, menuHeight: 100, mainBottom: 150, innerHeight: 150 });
        await click(groupRow(root, "開発チーム"), ".more");
        expect(root.querySelector("#group-menu")!.className).toBe("menu down");
        expect(root.style.minHeight).toBe("195px"); // 150 + (99 - 4 + 100 - 150)

        root.querySelector(".menu button")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        expect(root.querySelector(".menu")).toBeNull();
        expect(root.style.minHeight).toBe("");

        await click(groupRow(root, "開発チーム"), ".more");
        expect(root.style.minHeight).toBe("195px");
        await click(root, ".note");
        expect(root.querySelector(".menu")).toBeNull();
        expect(root.style.minHeight).toBe("");

        await click(groupRow(root, "開発チーム"), ".more");
        await click(groupRow(root, "開発チーム"), ".menu .edit");
        expect(root.querySelector("#group-name")).not.toBeNull();
        expect(root.style.minHeight).toBe("");
      });
    });

    it("別の行の ⋯ を押すと、そちらに移る", async () => {
      await click(groupRow(root, "開発チーム"), ".more");
      await click(groupRow(root, "PMチーム"), ".more");
      expect(root.querySelectorAll(".menu")).toHaveLength(1);
      expect(groupRow(root, "PMチーム").querySelector(".menu")).not.toBeNull();
    });

    it("メニューの外を押すか Esc で閉じる", async () => {
      await click(groupRow(root, "開発チーム"), ".more");
      await click(root, "h1");
      expect(root.querySelector(".menu")).toBeNull();

      await click(groupRow(root, "開発チーム"), ".more");
      root.querySelector(".menu button")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(root.querySelector(".menu")).toBeNull();
    });

    it("編集で人を入れ替え、名前を変えられる", async () => {
      await menu(root, "開発チーム", "edit");
      const boxes = root.querySelectorAll<HTMLInputElement>('#people input[type="checkbox"]');
      expect(Array.from(boxes).filter((b) => b.checked).map((b) => b.value)).toEqual([ALICE.id, BOB.id]);

      root.querySelector<HTMLInputElement>("#group-name")!.value = "開発";
      for (const b of boxes) b.checked = b.value === BOB.id;
      await click(root, "#save");

      expect(store.groups[0]).toEqual({ id: "g1", name: "開発", members: [{ ...BOB }] });
      expect(statusText(root)).toBe("「開発」を保存しました");
    });

    it("選んでいるグループを編集したら、カレンダーも合わせ直す", async () => {
      await pick(root, "開発チーム");
      expect(fake.state()).toMatchObject({ [ALICE.id]: true, [BOB.id]: true, [CAROL.id]: false });

      await menu(root, "開発チーム", "edit");
      for (const b of root.querySelectorAll<HTMLInputElement>('#people input[type="checkbox"]')) b.checked = b.value === CAROL.id;
      await click(root, "#save");

      expect(statusText(root)).toBe("「開発チーム」を保存しました");
      expect(selectedNames(root)).toEqual(["開発チーム"]);
      expect(fake.state()).toMatchObject({ [ALICE.id]: false, [BOB.id]: false, [CAROL.id]: true });
      expect(visibleCount(root)).toBe("表示中: 1人");
    });

    it("選んでいないグループを編集しても、カレンダーには触らない", async () => {
      const before = fake.state();
      await menu(root, "PMチーム", "edit");
      for (const b of root.querySelectorAll<HTMLInputElement>('#people input[type="checkbox"]')) b.checked = b.value === ALICE.id;
      await click(root, "#save");
      expect(fake.state()).toEqual(before);
      expect(fake.clicks).toEqual([]);
    });

    it("複製で、同じ人の新しいグループをすぐ下に作る（選択はしない）", async () => {
      await pick(root, "開発チーム");
      await menu(root, "開発チーム", "duplicate");

      expect(store.groups.map((g) => g.name)).toEqual(["開発チーム", "開発チーム のコピー", "PMチーム"]);
      expect(store.groups[1]).toEqual({ id: "g3", name: "開発チーム のコピー", members: [{ ...ALICE }, { ...BOB }] });
      expect(statusText(root)).toBe("「開発チーム のコピー」を作りました");
      expect(selectedNames(root)).toEqual(["開発チーム"]);
      expect(store.selected).toEqual(["g1"]);
      expect(root.querySelector(".menu")).toBeNull();

      // 複製の人を変えても、元のグループは変わらない
      await menu(root, "開発チーム のコピー", "edit");
      for (const b of root.querySelectorAll<HTMLInputElement>('#people input[type="checkbox"]')) b.checked = false;
      await click(root, "#save");
      expect(store.groups[0].members).toEqual([{ ...ALICE }, { ...BOB }]);
      expect(store.groups[1].members).toEqual([]);
    });

    it("もう一度複製すると、名前に番号を付ける", async () => {
      await menu(root, "開発チーム", "duplicate");
      await menu(root, "開発チーム", "duplicate");
      expect(store.groups.map((g) => g.name)).toEqual(["開発チーム", "開発チーム のコピー 2", "開発チーム のコピー", "PMチーム"]);
    });

    it("複製はカレンダーの画面が開いていなくてもできる", async () => {
      bridge.calendarOpen = false;
      await menu(root, "PMチーム", "duplicate");
      expect(store.groups.map((g) => g.name)).toEqual(["開発チーム", "PMチーム", "PMチーム のコピー"]);
    });

    it("削除は確かめてから消す", async () => {
      confirmAnswer = false;
      await menu(root, "開発チーム", "delete");
      expect(confirms).toEqual(["「開発チーム」を削除しますか？"]);
      expect(store.groups).toHaveLength(2);
      expect(root.querySelector(".menu")).toBeNull();

      confirmAnswer = true;
      await menu(root, "開発チーム", "delete");
      expect(store.groups.map((g) => g.name)).toEqual(["PMチーム"]);
      expect(statusText(root)).toBe("「開発チーム」を削除しました");
      expect(fake.clicks).toEqual([]); // 選んでいないグループなら、カレンダーには触らない

      await menu(root, "PMチーム", "delete");
      expect(root.textContent).toContain("グループはまだありません");
    });

    it("選んでいるグループを消すと、選択から外し、残りの選択に合わせて表示し直す", async () => {
      await pick(root, "開発チーム");
      await pick(root, "PMチーム");
      expect(fake.state()).toMatchObject({ [ALICE.id]: true, [BOB.id]: true, [CAROL.id]: true });

      await menu(root, "開発チーム", "delete");
      expect(store.selected).toEqual(["g2"]);
      expect(selectedNames(root)).toEqual(["PMチーム"]);
      expect(fake.state()).toMatchObject({ [ALICE.id]: false, [BOB.id]: false, [CAROL.id]: true });
      expect(statusText(root)).toBe("「開発チーム」を削除しました");
    });

    it("最後に選んでいたグループを消すと、全員を表示する", async () => {
      await pick(root, "開発チーム");
      await menu(root, "開発チーム", "delete");
      expect(store.selected).toEqual([]);
      expect(fake.state()).toMatchObject({ [ALICE.id]: true, [BOB.id]: true, [CAROL.id]: true });
    });

    it("選んでいるグループを、カレンダーの画面がないところで消しても、消えて選択からも外れる", async () => {
      await pick(root, "開発チーム");
      bridge.calendarOpen = false;
      await menu(root, "開発チーム", "delete");
      expect(store.groups.map((g) => g.name)).toEqual(["PMチーム"]);
      expect(store.selected).toEqual([]);
      expect(statusText(root)).toBe(MSG_OPEN_CALENDAR);
    });
  });

  describe("並び替え", () => {
    const order = () => Array.from(root.querySelectorAll("li.group .name")).map((n) => n.textContent);
    const fire = async (name: string, event: Event) => {
      groupRow(root, name).dispatchEvent(event);
      for (let i = 0; i < 20; i++) await flush();
    };
    const drag = async (from: string, to: string) => {
      await fire(from, new Event("dragstart", { bubbles: true }));
      await fire(to, new Event("drop", { bubbles: true, cancelable: true }));
      // 落としたあとの行は作り直されている
    };
    const altArrow = (name: string, key: "ArrowUp" | "ArrowDown") =>
      fire(name, new KeyboardEvent("keydown", { key, altKey: true, bubbles: true }));

    beforeEach(async () => {
      await createGroup(root, "A", [ALICE.id]);
      await createGroup(root, "B", [BOB.id]);
      await createGroup(root, "C", [CAROL.id]);
    });

    it("ドラッグで下にも上にも動かせ、保存される", async () => {
      await drag("A", "C");
      expect(order()).toEqual(["B", "C", "A"]);
      await drag("A", "B");
      expect(order()).toEqual(["A", "B", "C"]);
      await drag("C", "A");
      expect(store.groups.map((g) => g.name)).toEqual(["C", "A", "B"]);
    });

    it("Alt+↑↓ で動かせ、端より先には動かない", async () => {
      await altArrow("A", "ArrowUp");
      expect(order()).toEqual(["A", "B", "C"]);
      await altArrow("A", "ArrowDown");
      expect(order()).toEqual(["B", "A", "C"]);
      expect(document.activeElement).toBe(groupRow(root, "A").querySelector(".pick-box"));
    });

    it("選んでいるグループを動かすと、選択の保存順も合わせ、カレンダーには触らない", async () => {
      await pick(root, "A");
      await pick(root, "B");
      const send = vi.spyOn(bridge, "send");
      await altArrow("B", "ArrowUp");
      expect(send).not.toHaveBeenCalled();
      expect(store.selected).toEqual([store.groups[0].id, store.groups[1].id]);
      expect(selectedNames(root)).toEqual(["B", "A"]);
    });
  });

  it("グループ名が空なら保存しない", async () => {
    await click(root, "#new-group");
    await click(root, "#save");
    expect(root.querySelector("#form-error")?.textContent).toBe("グループ名を入れてください");
    expect(store.groups).toEqual([]);
  });

  it("グループの人が「他のカレンダー」から消えていたら、飛ばして名前を出す", async () => {
    await store.save([{ id: "g9", name: "昔のチーム", members: [{ ...ALICE }, { id: "dave@example.com", name: "Dave" }] }]);
    await reopen();
    await pick(root, "昔のチーム");
    expect(statusText(root)).toBe("見つからなかった人: Dave");
    expect(selectedNames(root)).toEqual(["昔のチーム"]);
    expect(fake.state()).toMatchObject({ [ALICE.id]: true, [BOB.id]: false, [CAROL.id]: false });
  });

  it("人のいないグループだけを選ぶと、他のカレンダーの人は全員外れる", async () => {
    await store.save([{ id: "g9", name: "空", members: [] }]);
    await reopen();
    expect(groupRow(root, "空").querySelector(".members")?.textContent).toBe("0人");
    await pick(root, "空");
    expect(fake.state()).toMatchObject({ [ME.id]: true, [ALICE.id]: false, [BOB.id]: false, [CAROL.id]: false });
    expect(visibleCount(root)).toBe("表示中: 0人");
  });

  it("名前が長いときは、全部の名前を title に持たせる（画面では省略）", async () => {
    await store.save([{ id: "g9", name: "大勢", members: [{ ...ALICE }, { ...BOB }, { ...CAROL }, { id: "x@example.com", name: "" }] }]);
    await reopen();
    const line = groupRow(root, "大勢").querySelector<HTMLElement>(".members")!;
    expect(line.textContent).toBe("4人 · Alice、Bob、Carol、x@example.com");
    expect(line.title).toBe(line.textContent);
  });

  it("編集では、消えた人も外せるように出す", async () => {
    await store.save([{ id: "g9", name: "昔のチーム", members: [{ id: "dave@example.com", name: "Dave" }] }]);
    await reopen();
    await menu(root, "昔のチーム", "edit");
    const dave = root.querySelector<HTMLInputElement>('#people input[value="dave@example.com"]')!;
    expect(dave.checked).toBe(true);
    expect(dave.closest("label")?.textContent).toContain("見つかりません");
    dave.checked = false;
    await click(root, "#save");
    expect(store.groups[0].members).toEqual([]);
  });

  it("名前が変わっても、ID で同じ人として切り替える", async () => {
    await store.save([{ id: "g9", name: "チーム", members: [{ id: CAROL.id, name: "旧姓のCarol" }] }]);
    await reopen();
    await pick(root, "チーム");
    expect(statusText(root)).toBe("「チーム」の人を表示しました");
    expect(fake.state()[CAROL.id]).toBe(true);
  });

  it("カレンダーの画面が開いていなければ、そう伝える（選ぶ・全員を表示・作成・編集）", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    bridge.calendarOpen = false;

    await pick(root, "開発チーム");
    expect(statusText(root)).toBe(MSG_OPEN_CALENDAR);
    await click(root, "#show-all");
    expect(statusText(root)).toBe(MSG_OPEN_CALENDAR);
    await click(root, "#new-group");
    expect(statusText(root)).toBe(MSG_OPEN_CALENDAR);
    expect(root.querySelector("#group-name")).toBeNull();
    await menu(root, "開発チーム", "edit");
    expect(statusText(root)).toBe(MSG_OPEN_CALENDAR);
    expect(root.querySelector("#group-name")).toBeNull();
  });

  it("左の欄が読めなければ、そう伝える", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    fake.doc.body.innerHTML = "<div>作り替えられた画面</div>";

    await pick(root, "開発チーム");
    expect(statusText(root)).toBe(MSG_UNREADABLE);
    expect(selectedNames(root)).toEqual([]);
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
    expect(statusText(root)).toBe(""); // 開いただけでは何も言わない
    await click(root, "#show-all");
    expect(statusText(root)).toBe(MSG_UNREADABLE);
    expect(root.querySelector(".status-hint")?.textContent).toContain("再読み込み");
  });

  it("グループ名や人の名前に HTML を入れても、文字として出す", async () => {
    await store.save([{ id: "g9", name: '<img src=x onerror="alert(1)">', members: [{ id: "a@example.com", name: "<b>x</b>" }] }]);
    await reopen();
    expect(root.querySelector("img, b")).toBeNull();
    expect(root.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(root.textContent).toContain("<b>x</b>");
  });

  it("左のメニューが閉じていても、開いてから作成 → 選ぶ → 全員を表示する", async () => {
    fake = standardSidebar({ drawer: "removed" });
    bridge = bridgeTo(fake);
    app = new PopupApp({ root, store, bridge, confirm: () => true, newId: () => "g1" });
    await app.start();
    expect(fake.menuClicks()).toBe(0);

    await createGroup(root, "開発チーム", [CAROL.id]);
    expect(fake.menuClicks()).toBe(1);
    expect(store.groups[0].members).toEqual([{ ...CAROL }]);

    await pick(root, "開発チーム");
    expect(statusText(root)).toBe("「開発チーム」の人を表示しました");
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

    await pick(root, "開発チーム");
    expect(statusText(root)).toBe(MSG_UNREADABLE);
    expect(root.querySelector(".status-hint")?.textContent).toBe("左のメニューが閉じていれば開いてから、もう一度押してください");
    expect(fake.clicks).toEqual([]);
    expect(selectedNames(root)).toEqual([]);

    await click(root, "#new-group");
    expect(statusText(root)).toBe(MSG_UNREADABLE);
    expect(root.querySelector("#group-name")).toBeNull();
  });

  it("反映の途中に続けて押しても、重ねて送らない", async () => {
    await createGroup(root, "開発チーム", [ALICE.id]);
    await createGroup(root, "PMチーム", [BOB.id]);
    let sent = 0;
    let release!: () => void;
    const slow: CalendarBridge = {
      async send(req) {
        sent++;
        await new Promise<void>((r) => (release = r));
        return bridge.send(req);
      },
    };
    app = new PopupApp({ root, store, bridge: slow, confirm: () => true, newId: () => "x" });
    void app.start();
    for (let i = 0; i < 5; i++) await flush();
    release(); // 開いたときの peek
    for (let i = 0; i < 20; i++) await flush();
    sent = 0;

    groupRow(root, "開発チーム").querySelector<HTMLElement>(".name")!.click();
    for (let i = 0; i < 5; i++) await flush();
    groupRow(root, "PMチーム").querySelector<HTMLElement>(".name")!.click();
    for (let i = 0; i < 5; i++) await flush();
    expect(sent).toBe(1);
    expect(checkedNames(root)).toEqual([]); // 2 つ目は押した見た目を戻している
    release();
    for (let i = 0; i < 20; i++) await flush();
    expect(selectedNames(root)).toEqual(["開発チーム"]);
  });
});

describe("開いたときの読み取りと、ほかの操作が重なったとき", () => {
  it("読み取りが遅れて返っても、作成の画面を閉じず、反映したあとの人数を古い数で上書きしない", async () => {
    document.body.innerHTML = '<main id="app"></main>';
    const root = document.getElementById("app")!;
    const fake = standardSidebar();
    const store = createMemoryStore([{ id: "g1", name: "開発チーム", members: [{ ...ALICE }] }]);
    const direct = bridgeTo(fake);
    let releasePeek!: () => void;
    const bridge: CalendarBridge = {
      async send(req) {
        if (req.type === "peek") {
          const res = await direct.send(req); // 押す前の状態（Alice・Bob の 2 人）
          await new Promise<void>((r) => (releasePeek = r));
          return res;
        }
        return direct.send(req);
      },
    };
    const app = new PopupApp({ root, store, bridge, confirm: () => true, newId: () => "x" });
    void app.start();
    for (let i = 0; i < 10; i++) await flush();

    await pick(root, "開発チーム");
    expect(visibleCount(root)).toBe("表示中: 1人");
    releasePeek();
    for (let i = 0; i < 10; i++) await flush();
    expect(visibleCount(root)).toBe("表示中: 1人");

    // もう一度開き、読み取りが返る前に作成の画面へ
    const app2 = new PopupApp({ root, store, bridge, confirm: () => true, newId: () => "x" });
    void app2.start();
    for (let i = 0; i < 10; i++) await flush();
    await click(root, "#new-group");
    releasePeek();
    for (let i = 0; i < 10; i++) await flush();
    expect(root.querySelector("#group-name")).not.toBeNull();
  });
});

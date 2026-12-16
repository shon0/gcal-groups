/**
 * Googleカレンダーの左の欄を模した画面。
 * 拡張機能が前提にしている作り（div[role=list] > li[role=listitem] > div[data-id=base64(ID)] > input[type=checkbox][aria-label]）
 * を再現し、data-id の要素を押すとチェックが付け外しされる。
 */
export interface FakeCalendar {
  id: string;
  name: string;
  checked?: boolean;
}

export interface FakeSidebarOptions {
  mine: FakeCalendar[];
  other: FakeCalendar[];
  /** 見出しの aria-label。null なら付けない（並び順で見分ける場合） */
  labels?: { mine: string | null; other: string | null };
  /** 押してからチェックが変わるまでの遅れ（ms）。Google の画面が非同期に描き直すのを模す */
  delayMs?: number;
  /** 押すたびに li を作り直す（要素の参照を持ち続けると壊れることを確かめる） */
  rerender?: boolean;
  /** 押しても何も起きない（画面が作り替えられた場合など） */
  inert?: boolean;
  /**
   * 左のメニューの状態。open = 開いている、removed = 閉じていて一覧が DOM にない、
   * hidden = 閉じていて一覧が DOM に残ったまま隠れている
   */
  drawer?: "open" | "removed" | "hidden";
  /**
   * 左上のメニューのボタン。ja / en = aria-label 付き、gb-svg = aria-label がなく #gb の中の svg のボタン、
   * none = ボタンがない、broken = 押しても開かない
   */
  menuButton?: "ja" | "en" | "gb-svg" | "none" | "broken";
  /** メニューのボタンを押してから一覧が出るまでの遅れ（ms） */
  openDelayMs?: number;
}

export interface FakeSidebar {
  doc: Document;
  /** 今のチェックの状態（ID → checked） */
  state(): Record<string, boolean>;
  clicks: string[];
  /** 左のメニューが開いているか */
  drawerOpen(): boolean;
  /** メニューのボタンが押された回数 */
  menuClicks(): number;
}

export function buildFakeSidebar(opts: FakeSidebarOptions): FakeSidebar {
  const doc = document.implementation.createHTMLDocument("Google Calendar");
  const labels = opts.labels ?? { mine: "マイカレンダー", other: "他のカレンダー" };
  const clicks: string[] = [];
  const state = new Map<string, boolean>();

  // 予定の欄（拡張機能が読んではいけないもの）
  const grid = doc.createElement("div");
  grid.setAttribute("role", "main");
  grid.innerHTML = '<div data-eventid="secret">極秘の会議</div>';
  doc.body.append(grid);

  const renderItem = (cal: FakeCalendar): HTMLLIElement => {
    const li = doc.createElement("li");
    li.setAttribute("role", "listitem");
    const div = doc.createElement("div");
    div.setAttribute("data-id", btoa(cal.id));
    const input = doc.createElement("input");
    input.type = "checkbox";
    input.setAttribute("aria-label", cal.name);
    input.checked = state.get(cal.id) ?? false;
    const text = doc.createElement("span");
    text.textContent = cal.name;
    div.append(input, text);
    li.append(div);

    div.addEventListener("click", (e) => {
      if (e.target === input) return; // チェック欄そのものはブラウザが付け外しする
      clicks.push(cal.id);
      if (opts.inert) return;
      const apply = () => {
        state.set(cal.id, !(state.get(cal.id) ?? false));
        if (opts.rerender) {
          li.replaceWith(renderItem(cal));
        } else {
          input.checked = state.get(cal.id)!;
        }
      };
      if (opts.delayMs) setTimeout(apply, opts.delayMs);
      else apply();
    });
    return li;
  };

  const section = (label: string | null, cals: FakeCalendar[]) => {
    const wrap = doc.createElement("div");
    if (label) wrap.setAttribute("aria-label", label);
    const heading = doc.createElement("span");
    heading.textContent = label ?? "";
    const list = doc.createElement("div");
    list.setAttribute("role", "list");
    for (const cal of cals) {
      state.set(cal.id, cal.checked ?? false);
      list.append(renderItem(cal));
    }
    wrap.append(heading, list);
    return wrap;
  };

  // 左上のメニューのボタン（Google のバー #gb の中）
  const gb = doc.createElement("header");
  gb.id = "gb";
  let menuClicks = 0;
  const kind = opts.menuButton ?? "ja";
  if (kind !== "none") {
    const btn = doc.createElement("div");
    btn.setAttribute("role", "button");
    if (kind === "ja" || kind === "broken") btn.setAttribute("aria-label", "メインメニュー");
    if (kind === "en") btn.setAttribute("aria-label", "Main menu");
    btn.append(doc.createElementNS("http://www.w3.org/2000/svg", "svg"));
    btn.addEventListener("click", () => {
      menuClicks++;
      if (kind === "broken") return;
      const toggle = () => setDrawer(!drawerOpen);
      if (opts.openDelayMs) setTimeout(toggle, opts.openDelayMs);
      else toggle();
    });
    gb.append(btn);
  }

  const drawer = doc.createElement("div");
  const nav = doc.createElement("div");
  nav.id = "drawerMiniMonthNavigator";
  const sections = [section(labels.mine, opts.mine), section(labels.other, opts.other)];
  let drawerOpen = (opts.drawer ?? "open") === "open";
  const setDrawer = (open: boolean) => {
    drawerOpen = open;
    if (opts.drawer === "hidden") {
      drawer.style.display = open ? "" : "none";
    } else {
      drawer.replaceChildren(...(open ? [nav, ...sections] : []));
    }
  };
  if (opts.drawer === "hidden") drawer.append(nav, ...sections);
  setDrawer(drawerOpen);
  doc.body.append(gb, drawer);

  return { doc, state: () => Object.fromEntries(state), clicks, drawerOpen: () => drawerOpen, menuClicks: () => menuClicks };
}

/** よく使う左の欄: 自分、タスク、誕生日、祝日、他の人 3 人、共有カレンダー */
export const ME = { id: "me@example.com", name: "自分" };
export const TASKS = { id: "tasks", name: "タスク" };
export const BIRTHDAYS = { id: "addressbook#contacts@group.v.calendar.google.com", name: "誕生日" };
export const HOLIDAYS = { id: "ja.japanese#holiday@group.v.calendar.google.com", name: "日本の祝日" };
export const TEAM_CAL = { id: "c_abc123@group.calendar.google.com", name: "チームの予定" };
export const ALICE = { id: "alice@example.com", name: "Alice" };
export const BOB = { id: "bob@example.com", name: "Bob" };
export const CAROL = { id: "carol@example.com", name: "Carol" };

export function standardSidebar(extra: Partial<FakeSidebarOptions> = {}): FakeSidebar {
  return buildFakeSidebar({
    mine: [
      { ...ME, checked: true },
      { ...TASKS, checked: true },
      { ...BIRTHDAYS, checked: false },
    ],
    other: [
      { ...HOLIDAYS, checked: true },
      { ...ALICE, checked: true },
      { ...BOB, checked: true },
      { ...CAROL, checked: false },
      { ...TEAM_CAL, checked: false },
    ],
    ...extra,
  });
}

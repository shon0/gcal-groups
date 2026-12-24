import { MSG_OPEN_CALENDAR, MSG_UNREADABLE, msgMissing } from "../core/messages";
import {
  normalizeId,
  selectableCalendars,
  selectionRequest,
  toggleSelection,
  validSelection,
  visiblePeopleCount,
} from "../core/plan";
import type { Group, Member } from "../core/types";
import type { BridgeResult, CalendarBridge } from "./bridge";
import { placeMenu } from "./menu";
import type { GroupStore } from "./store";

export interface AppDeps {
  root: HTMLElement;
  store: GroupStore;
  bridge: CalendarBridge;
  confirm: (message: string) => boolean;
  newId: () => string;
}

const MSG_NOT_READY_HINT = "カレンダーの画面を再読み込みしてから、もう一度押してください";
const MSG_UNREADABLE_HINT = "左のメニューが閉じていれば開いてから、もう一度押してください";

/** ポップアップの画面。グループの一覧と、作成・編集の 2 つの画面を切り替える */
export class PopupApp {
  private groups: Group[] = [];
  /** 拡張機能が最後に選んだグループの ID（グループの並び順） */
  private selected: string[] = [];
  /** 「他のカレンダー」で表示している人の数。左の欄を読めていなければ null */
  private visible: number | null = null;
  /** 「⋯」のメニューを開いているグループ */
  private openMenu: string | null = null;
  /** ドラッグしているグループ */
  private dragged: string | null = null;
  /** カレンダーへの依頼の途中（続けて押されても重ねて送らない） */
  private busy = false;
  /** 最後に出したお知らせ（テストと画面の再描画で使う） */
  status: { text: string; hint?: string; kind: "info" | "error" } | null = null;

  constructor(private deps: AppDeps) {}

  private get doc(): Document {
    return this.deps.root.ownerDocument;
  }

  async start(): Promise<void> {
    this.groups = await this.deps.store.load();
    this.selected = validSelection(this.groups, await this.deps.store.loadSelected());
    this.visible = null;
    this.openMenu = null;
    if (!this.listening) {
      this.listening = true;
      const close = (e: Event) => this.closeMenuOn(e);
      this.deps.root.addEventListener("click", close);
      this.deps.root.addEventListener("keydown", close);
    }
    this.renderList();
    await this.refreshCount();
  }

  private listening = false;
  /** 今出している画面 */
  private view: "list" | "editor" = "list";
  /** カレンダーに反映した回数（開いたときの読み取りが、あとから古い数で上書きしないように使う） */
  private applied = 0;

  // ---- 共通 ----

  private el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Partial<HTMLElementTagNameMap[K]> & { dataset?: Record<string, string> } = {},
    ...children: (Node | string)[]
  ): HTMLElementTagNameMap[K] {
    const { dataset, ...rest } = props;
    const node = Object.assign(this.doc.createElement(tag), rest);
    if (dataset) Object.assign(node.dataset, dataset);
    node.append(...children);
    return node;
  }

  /** 失敗の結果なら、仕様の文言を出して true を返す */
  private showFailure(res: BridgeResult): res is Exclude<BridgeResult, { ok: true }> {
    if (res.ok) return false;
    if (res.error === "no-calendar") this.status = { text: MSG_OPEN_CALENDAR, kind: "error" };
    else if (res.error === "not-ready") this.status = { text: MSG_UNREADABLE, hint: MSG_NOT_READY_HINT, kind: "error" };
    else this.status = { text: MSG_UNREADABLE, hint: MSG_UNREADABLE_HINT, kind: "error" };
    return true;
  }

  private statusNode(): Node {
    const box = this.el("div", { className: "status", id: "status" });
    box.setAttribute("role", "status");
    if (this.status) {
      box.classList.add(this.status.kind);
      box.append(this.el("p", { className: "status-text" }, this.status.text));
      if (this.status.hint) box.append(this.el("p", { className: "status-hint" }, this.status.hint));
    }
    return box;
  }

  private async persist(): Promise<void> {
    await this.deps.store.save(this.groups);
  }

  // ---- 一覧 ----

  /** 行を押したときの説明 */
  static readonly NOTE = "行を押すたびに選択が付いたり外れたりし、その場でカレンダーに反映されます。行はドラッグか Alt+↑↓ で並び替えられます。";

  renderList(): void {
    this.view = "list";
    const list = this.el("ul", { className: "groups", id: "groups" });
    if (this.groups.length === 0) {
      list.append(this.el("li", { className: "empty" }, "グループはまだありません"));
    }
    for (const g of this.groups) list.append(this.groupRow(g));

    const head = this.el("div", { className: "head" }, this.el("h1", {}, "カレンダーのグループ"));
    if (this.visible !== null) head.append(this.el("span", { className: "visible-count", id: "visible-count" }, `表示中: ${this.visible}人`));

    this.deps.root.replaceChildren(
      head,
      list,
      this.el(
        "div",
        { className: "foot" },
        this.el("button", { id: "show-all", className: "link", onclick: () => this.clearSelection() }, "選択を外して全員を表示"),
        this.el("button", { id: "new-group", className: "primary", onclick: () => this.openEditor(null) }, "＋ 新しいグループ"),
      ),
      this.el("p", { className: "note" }, PopupApp.NOTE),
      this.statusNode(),
    );
    this.placeOpenMenu();
  }

  private groupRow(g: Group): HTMLLIElement {
    const isSelected = this.selected.includes(g.id);
    const names = g.members.map((m) => m.name || m.id);
    const summary = names.length > 0 ? `${names.length}人 · ${names.join("、")}` : "0人";

    const box = this.el("input", { type: "checkbox", className: "pick-box", checked: isSelected });
    box.addEventListener("change", () => void this.toggle(g.id));
    const pick = this.el(
      "label",
      { className: "pick", title: isSelected ? `「${g.name}」の選択を外す` : `「${g.name}」を選ぶ` },
      box,
      this.el(
        "span",
        { className: "info" },
        this.el("span", { className: "name" }, g.name),
        this.el("span", { className: "members", title: summary }, summary),
      ),
    );
    const more = this.el("button", { className: "more", title: "その他の操作", onclick: () => this.toggleMenu(g.id) }, "⋯");
    // 「⋯」のメニューは行の中に置き、一覧の上に重ねて出す（下の行は動かさない）。向きは placeOpenMenu で決める
    const row = this.el("li", { className: isSelected ? "group selected" : "group", dataset: { groupId: g.id } }, this.el("div", { className: "row" }, pick, more));

    this.makeSortable(row, g.id);

    if (this.openMenu === g.id) {
      row.append(
        this.el(
          "div",
          { className: "menu", id: "group-menu" },
          this.el("button", { className: "edit", onclick: () => this.openEditor(g.id) }, "編集"),
          this.el("button", { className: "duplicate", onclick: () => this.duplicate(g.id) }, "複製"),
          this.el("button", { className: "delete", onclick: () => this.remove(g.id) }, "削除"),
        ),
      );
    }
    return row;
  }

  /** 行をドラッグするか、行の中で Alt+↑↓ を押すと並び替える */
  private makeSortable(row: HTMLLIElement, groupId: string): void {
    row.draggable = true;
    row.addEventListener("dragstart", () => {
      this.dragged = groupId;
    });
    row.addEventListener("dragend", () => {
      this.dragged = null;
      row.parentElement?.querySelector(".over")?.classList.remove("over");
    });
    row.addEventListener("dragover", (e) => {
      // グループの行でないもの（文字列やファイル）は受け付けない
      if (this.dragged === null || this.dragged === groupId) return;
      e.preventDefault();
      row.classList.add("over");
    });
    row.addEventListener("dragleave", (e) => {
      if (!row.contains(e.relatedTarget as Node | null)) row.classList.remove("over");
    });
    row.addEventListener("drop", (e) => {
      e.preventDefault();
      if (this.dragged !== null) void this.move(this.dragged, this.groups.findIndex((g) => g.id === groupId));
    });
    row.addEventListener("keydown", (e) => {
      if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      e.preventDefault();
      const to = this.groups.findIndex((g) => g.id === groupId) + (e.key === "ArrowUp" ? -1 : 1);
      void this.move(groupId, to);
    });
  }

  /** グループを to 番目に動かして保存する。選ばれている人は変わらないので、カレンダーには触らない */
  async move(groupId: string, to: number): Promise<void> {
    const from = this.groups.findIndex((g) => g.id === groupId);
    if (from < 0 || to < 0 || to >= this.groups.length || from === to) return;
    this.groups.splice(to, 0, ...this.groups.splice(from, 1));
    this.selected = validSelection(this.groups, this.selected);
    this.openMenu = null;
    this.renderList();
    // 作り直した行にフォーカスを戻して、続けて動かせるようにする
    this.deps.root.querySelectorAll<HTMLElement>(".pick-box")[to]?.focus();
    await this.persist();
    await this.deps.store.saveSelected(this.selected);
  }

  /**
   * 開いているメニューを、ポップアップの下端で切れない向きに出す。
   * 下に収まらなければ上に、どちらにも収まらなければ下に出してポップアップを伸ばす。
   */
  private placeOpenMenu(): void {
    const root = this.deps.root;
    root.style.minHeight = "";
    const menu = root.querySelector<HTMLElement>("#group-menu");
    const row = menu?.closest("li.group")?.querySelector<HTMLElement>(".row");
    if (!menu || !row) return;
    const rowRect = row.getBoundingClientRect();
    const view = this.doc.defaultView;
    const { direction, extra } = placeMenu({
      rowTop: rowRect.top,
      rowBottom: rowRect.bottom,
      menuHeight: menu.getBoundingClientRect().height,
      // ポップアップは中身の高さに合わせて開くので、今の中身（main）の下端と窓の高さの大きい方まで使える
      viewportHeight: Math.max(view?.innerHeight ?? 0, root.getBoundingClientRect().bottom),
    });
    menu.classList.add(direction);
    if (extra > 0) root.style.minHeight = `${root.getBoundingClientRect().height + extra}px`;
  }

  /** 「⋯」のメニューを開く。同じ行でもう一度押すと閉じる */
  toggleMenu(groupId: string | null): void {
    this.openMenu = this.openMenu === groupId ? null : groupId;
    this.renderList();
  }

  /** メニューの外を押したり Esc を押したりしたら閉じる */
  private closeMenuOn(event: Event): void {
    if (this.openMenu === null) return;
    if (event instanceof KeyboardEvent) {
      if (event.key !== "Escape") return;
    } else {
      const target = event.target;
      if (target instanceof Element && target.closest(".menu, .more")) return;
    }
    this.openMenu = null;
    this.renderList();
  }

  /** 行を押したとき: 選択を付け外しして、その場でカレンダーに反映する */
  async toggle(groupId: string): Promise<void> {
    if (this.busy) {
      this.renderList(); // 押した見た目を戻す
      return;
    }
    await this.applySelection(toggleSelection(this.groups, this.selected, groupId));
  }

  /** 「選択を外して全員を表示」 */
  async clearSelection(): Promise<void> {
    if (this.busy) return;
    await this.applySelection([]);
  }

  /**
   * 選択をカレンダーに反映する。うまくいったときだけ選択を保存する
   * （カレンダーの画面が開いていないときなどは、選択を前のままにして、印と表示がずれないようにする）。
   * okText を渡すと、うまくいったときの文言をそれにする。
   */
  private async applySelection(next: string[], okText?: string): Promise<boolean> {
    this.busy = true;
    this.openMenu = null;
    try {
      const res = await this.deps.bridge.send(selectionRequest(this.groups, next));
      if (this.showFailure(res)) return false;
      this.applied++;
      this.selected = validSelection(this.groups, next);
      await this.deps.store.saveSelected(this.selected);
      this.visible = visiblePeopleCount(res.calendars);

      const lines: string[] = [];
      if (res.missing.length > 0) lines.push(msgMissing(res.missing));
      if (res.failed.length > 0) lines.push(`切り替えられなかったカレンダー: ${this.namesOf(res.failed, res.calendars)}`);
      if (lines.length > 0) {
        this.status = { text: (okText ? [okText, ...lines] : lines).join("\n"), kind: "error" };
      } else {
        this.status = { text: okText ?? this.selectionText(), kind: "info" };
      }
      return true;
    } finally {
      this.busy = false;
      this.renderList();
    }
  }

  private selectionText(): string {
    if (this.selected.length === 0) return "選択を外して全員を表示しました";
    const names = this.groups.filter((g) => this.selected.includes(g.id)).map((g) => `「${g.name}」`);
    return `${names.join("")}の人を表示しました`;
  }

  /**
   * ポップアップを開いたとき、「表示中: N人」のために左の欄を読む。
   * 開いただけで左のメニューを開かないよう peek を使う。読めなくても何も言わない（数を出さないだけ）
   */
  private async refreshCount(): Promise<void> {
    const before = this.applied;
    const res = await this.deps.bridge.send({ type: "peek" });
    if (!res.ok || this.applied !== before) return;
    this.visible = visiblePeopleCount(res.calendars);
    if (this.view === "list") this.renderList();
  }

  private namesOf(ids: string[], calendars: { id: string; name: string }[]): string {
    return ids
      .map((id) => calendars.find((c) => normalizeId(c.id) === normalizeId(id))?.name || id)
      .join("、");
  }

  /** 「複製」: 同じ人で新しいグループを作り、元のグループのすぐ下に置く。選択はしない */
  async duplicate(groupId: string): Promise<void> {
    const index = this.groups.findIndex((g) => g.id === groupId);
    if (index < 0) return;
    const source = this.groups[index];
    const copy: Group = { id: this.deps.newId(), name: copyName(source.name, this.groups), members: structuredClone(source.members) };
    this.groups.splice(index + 1, 0, copy);
    await this.persist();
    this.openMenu = null;
    this.status = { text: `「${copy.name}」を作りました`, kind: "info" };
    this.renderList();
  }

  /** 「削除」: 確かめてから消す。選んでいたグループなら、残りの選択でカレンダーを合わせ直す */
  async remove(groupId: string): Promise<void> {
    const group = this.groups.find((g) => g.id === groupId);
    if (!group) return;
    this.openMenu = null;
    if (!this.deps.confirm(`「${group.name}」を削除しますか？`)) {
      this.renderList();
      return;
    }
    const wasSelected = this.selected.includes(groupId);
    this.groups = this.groups.filter((g) => g.id !== groupId);
    await this.persist();
    const okText = `「${group.name}」を削除しました`;
    if (wasSelected) {
      // 消したグループは選択に残せないので、カレンダーに反映できなくても選択からは外す
      this.selected = validSelection(this.groups, this.selected);
      await this.deps.store.saveSelected(this.selected);
      await this.applySelection(this.selected, okText);
      return;
    }
    this.status = { text: okText, kind: "info" };
    this.renderList();
  }

  // ---- 作成・編集 ----

  async openEditor(groupId: string | null): Promise<void> {
    if (this.busy) return;
    const group = groupId ? this.groups.find((g) => g.id === groupId) : undefined;
    this.openMenu = null;
    const res = await this.deps.bridge.send({ type: "list" });
    if (this.showFailure(res)) {
      this.renderList();
      return;
    }
    this.status = null;
    this.view = "editor";
    this.deps.root.style.minHeight = "";
    this.visible = visiblePeopleCount(res.calendars);

    const people = selectableCalendars(res.calendars);
    const chosen = new Set((group?.members ?? []).map((m) => normalizeId(m.id)));
    const onPage = new Set(people.map((p) => normalizeId(p.id)));
    // 左の欄から消えた人も、外せるように出しておく
    const gone = (group?.members ?? []).filter((m) => !onPage.has(normalizeId(m.id)));

    const nameInput = this.el("input", { id: "group-name", type: "text", value: group?.name ?? "", placeholder: "例: 開発チーム", maxLength: 50 });
    const options = this.el("ul", { className: "people", id: "people" });
    const row = (m: Member, checked: boolean, note?: string) => {
      const box = this.el("input", { type: "checkbox", checked, value: m.id, dataset: { name: m.name } });
      const label = this.el("label", {}, box, ` ${m.name || m.id}`);
      if (note) label.append(this.el("span", { className: "note" }, ` ${note}`));
      label.title = m.id;
      options.append(this.el("li", {}, label));
    };
    for (const p of people) row({ id: p.id, name: p.name }, chosen.has(normalizeId(p.id)));
    for (const m of gone) row(m, true, "（他のカレンダーに見つかりません）");
    if (people.length === 0 && gone.length === 0) {
      options.append(this.el("li", { className: "empty" }, "「他のカレンダー」に人がいません"));
    }

    const error = this.el("p", { className: "form-error", id: "form-error" });
    const save = async () => {
      const name = nameInput.value.trim();
      if (!name) {
        error.textContent = "グループ名を入れてください";
        return;
      }
      const members: Member[] = Array.from(options.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))
        .filter((b) => b.checked)
        .map((b) => ({ id: b.value, name: b.dataset.name ?? "" }));
      if (group) {
        Object.assign(group, { name, members });
      } else {
        this.groups.push({ id: this.deps.newId(), name, members });
      }
      await this.persist();
      const okText = `「${name}」を保存しました`;
      // 選んでいるグループの人を変えたら、カレンダーも合わせ直す
      if (group && this.selected.includes(group.id)) {
        await this.applySelection(this.selected, okText);
        return;
      }
      this.status = { text: okText, kind: "info" };
      this.renderList();
    };

    this.deps.root.replaceChildren(
      this.el("h1", {}, group ? "グループを編集" : "新しいグループ"),
      this.el("label", { className: "name-label" }, "グループ名", nameInput),
      this.el("p", { className: "people-title" }, "他のカレンダー"),
      options,
      error,
      this.el(
        "div",
        { className: "actions" },
        this.el("button", { id: "save", onclick: save }, "保存"),
        this.el("button", { id: "cancel", onclick: () => this.renderList() }, "キャンセル"),
      ),
    );
    nameInput.focus();
  }
}

/** 複製したグループの名前。「〇〇 のコピー」、すでにあれば「〇〇 のコピー 2」… */
export function copyName(name: string, groups: Group[]): string {
  const taken = new Set(groups.map((g) => g.name));
  const base = `${name} のコピー`;
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
  }
}

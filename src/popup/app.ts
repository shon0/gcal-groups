import { MSG_OPEN_CALENDAR, MSG_UNREADABLE, msgMissing } from "../core/messages";
import { normalizeId, selectableCalendars } from "../core/plan";
import type { Group, Member } from "../core/types";
import type { BridgeResult, CalendarBridge } from "./bridge";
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
  /** 最後に出したお知らせ（テストと画面の再描画で使う） */
  status: { text: string; hint?: string; kind: "info" | "error" } | null = null;

  constructor(private deps: AppDeps) {}

  private get doc(): Document {
    return this.deps.root.ownerDocument;
  }

  async start(): Promise<void> {
    this.groups = await this.deps.store.load();
    this.renderList();
  }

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

  renderList(): void {
    const list = this.el("ul", { className: "groups", id: "groups" });
    if (this.groups.length === 0) {
      list.append(this.el("li", { className: "empty" }, "グループはまだありません"));
    }
    for (const g of this.groups) {
      list.append(
        this.el(
          "li",
          { className: "group", dataset: { groupId: g.id } },
          this.el("button", { className: "switch", title: `「${g.name}」に切り替える`, onclick: () => this.switchTo(g.id) }, g.name),
          this.el("span", { className: "count" }, `${g.members.length}人`),
          this.el("button", { className: "edit", onclick: () => this.openEditor(g.id) }, "編集"),
          this.el("button", { className: "delete", onclick: () => this.remove(g.id) }, "削除"),
        ),
      );
    }

    this.deps.root.replaceChildren(
      this.el("h1", {}, "カレンダーのグループ"),
      list,
      this.el(
        "div",
        { className: "actions" },
        this.el("button", { id: "show-all", onclick: () => this.showAll() }, "すべて表示"),
        this.el("button", { id: "new-group", onclick: () => this.openEditor(null) }, "新しいグループ"),
      ),
      this.statusNode(),
    );
  }

  async switchTo(groupId: string): Promise<void> {
    const group = this.groups.find((g) => g.id === groupId);
    if (!group) return;
    const res = await this.deps.bridge.send({ type: "switch", members: group.members });
    if (!this.showFailure(res)) {
      const lines: string[] = [];
      if (res.missing.length > 0) lines.push(msgMissing(res.missing));
      if (res.failed.length > 0) lines.push(`切り替えられなかったカレンダー: ${this.namesOf(res.failed, res.calendars)}`);
      this.status =
        lines.length > 0
          ? { text: lines.join("\n"), kind: "error" }
          : { text: `「${group.name}」に切り替えました`, kind: "info" };
    }
    this.renderList();
  }

  async showAll(): Promise<void> {
    const res = await this.deps.bridge.send({ type: "showAll" });
    if (!this.showFailure(res)) {
      this.status =
        res.failed.length > 0
          ? { text: `切り替えられなかったカレンダー: ${this.namesOf(res.failed, res.calendars)}`, kind: "error" }
          : { text: "すべて表示しました", kind: "info" };
    }
    this.renderList();
  }

  private namesOf(ids: string[], calendars: { id: string; name: string }[]): string {
    return ids
      .map((id) => calendars.find((c) => normalizeId(c.id) === normalizeId(id))?.name || id)
      .join("、");
  }

  async remove(groupId: string): Promise<void> {
    const group = this.groups.find((g) => g.id === groupId);
    if (!group) return;
    if (!this.deps.confirm(`「${group.name}」を削除しますか？`)) return;
    this.groups = this.groups.filter((g) => g.id !== groupId);
    await this.persist();
    this.status = { text: `「${group.name}」を削除しました`, kind: "info" };
    this.renderList();
  }

  // ---- 作成・編集 ----

  async openEditor(groupId: string | null): Promise<void> {
    const group = groupId ? this.groups.find((g) => g.id === groupId) : undefined;
    const res = await this.deps.bridge.send({ type: "list" });
    if (this.showFailure(res)) {
      this.renderList();
      return;
    }
    this.status = null;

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
      this.status = { text: `「${name}」を保存しました`, kind: "info" };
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

import type { Section, SidebarCalendar, TogglePlan } from "../core/types";
import { normalizeId } from "../core/plan";

/**
 * Googleカレンダーの左の欄を読む・操作する部分。
 *
 * 前提にしている画面の作り（2025 年 8 月時点で公開されている拡張機能 Calendar Selector v0.1.7 の
 * ソースで使われているもの）:
 *   div[role="list"] > li[role="listitem"]
 *     div[data-id="<カレンダー ID を base64 にしたもの>"]   … 押すとチェックが付け外しされる
 *       input[type="checkbox"][aria-label="<カレンダーの名前>"]
 * 見出し（マイカレンダー / 他のカレンダー）は、祖先の aria-label か、一覧の並び順で見分ける。
 * 左のメニューが閉じていれば、左上のメニューのボタン（aria-label「メインメニュー」/「Main menu」）を押して開く。
 */

export class SidebarUnreadableError extends Error {
  constructor(detail: string) {
    super(`sidebar unreadable: ${detail}`);
  }
}

const MINE_LABELS = ["my calendars", "マイカレンダー"];
const OTHER_LABELS = ["other calendars", "他のカレンダー"];

const ITEM_SELECTOR = 'li[role="listitem"]';

interface SidebarItem {
  calendar: SidebarCalendar;
  /** 人が押すのと同じ場所（data-id の付いた要素） */
  target: HTMLElement;
  checkbox: HTMLInputElement;
}

/** data-id の値をカレンダー ID に戻す。base64 でなければ、そのまま ID として使う */
export function decodeCalendarId(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  try {
    const decoded = atob(value);
    // 正しく戻せたものは表示できる文字だけになる
    if (decoded && /^[\x21-\x7e]+$/.test(decoded)) return decoded;
  } catch {
    // base64 ではない
  }
  return value.includes("@") ? value : null;
}

function labelSection(el: Element): Section | null {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const label = node.getAttribute("aria-label")?.trim().toLowerCase();
    if (!label) continue;
    if (MINE_LABELS.includes(label)) return "mine";
    if (OTHER_LABELS.includes(label)) return "other";
  }
  return null;
}

function readItem(li: Element): Omit<SidebarItem, "calendar"> & { id: string; name: string; list: Element | null } | null {
  const target = li.querySelector<HTMLElement>("[data-id]");
  const checkbox = li.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (!target || !checkbox) return null;
  const id = decodeCalendarId(target.getAttribute("data-id") ?? "");
  if (!id) return null;
  const name = (checkbox.getAttribute("aria-label") ?? li.textContent ?? "").trim();
  return { target, checkbox, id, name, list: li.closest('[role="list"]') };
}

function readItems(doc: Document): SidebarItem[] {
  const raw = Array.from(doc.querySelectorAll(ITEM_SELECTOR))
    .map(readItem)
    .filter((x): x is NonNullable<typeof x> => x !== null);
  if (raw.length === 0) throw new SidebarUnreadableError("no calendar items");

  // 見出しの aria-label が読めないときは、カレンダーの一覧の並び順（1 つ目がマイカレンダー）で決める
  const lists: (Element | null)[] = [];
  for (const item of raw) if (!lists.includes(item.list)) lists.push(item.list);

  return raw.map((item) => {
    const section = labelSection(item.target) ?? (lists.indexOf(item.list) === 0 ? "mine" : "other");
    return {
      target: item.target,
      checkbox: item.checkbox,
      calendar: { id: item.id, name: item.name, section, checked: item.checkbox.checked },
    };
  });
}

/** 要素か祖先が隠されているか（左のメニューを閉じると、一覧が DOM に残ったまま隠れることがある） */
function isHidden(el: Element): boolean {
  const view = el.ownerDocument.defaultView;
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node.hasAttribute("hidden") || node.getAttribute("aria-hidden") === "true") return true;
    // 画面に結び付いていない文書（テストなど）では、計算済みのスタイルの代わりに style 属性を見る
    const style = view ? view.getComputedStyle(node) : (node as HTMLElement).style;
    if (style && (style.display === "none" || style.visibility === "hidden")) return true;
  }
  return false;
}

/** 左のメニューが開いていて、カレンダーの一覧が見えているか */
export function isSidebarOpen(doc: Document): boolean {
  const items = Array.from(doc.querySelectorAll(ITEM_SELECTOR)).filter((li) => li.querySelector("[data-id]"));
  return items.length > 0 && items.some((li) => !isHidden(li));
}

const MENU_LABELS = ["メインメニュー", "main menu"];

/**
 * 左のメニューを開閉するボタン（画面の左上の三本線）を探す。
 * aria-label（日本語・英語）で探し、なければ Calendar Selector v0.1.7 と同じく
 * Google のバー（#gb）の中の最初の svg を持つボタンを使う。
 */
export function findMenuButton(doc: Document): HTMLElement | null {
  const buttons = Array.from(doc.querySelectorAll<HTMLElement>('button, [role="button"]'));
  const byLabel = buttons.find((b) => MENU_LABELS.includes((b.getAttribute("aria-label") ?? "").trim().toLowerCase()));
  if (byLabel) return byLabel;
  const svgParent = doc.querySelector("#gb svg")?.parentElement;
  if (svgParent && (svgParent.tagName === "BUTTON" || svgParent.getAttribute("role") === "button")) return svgParent;
  return null;
}

/**
 * 左のメニューが閉じていれば、メニューのボタンを押して開く（開いたまま残す）。
 * 開いている、または開けたら true。ボタンがない・押しても開かなければ false。
 */
export async function ensureSidebarOpen(doc: Document, opts: ApplyOptions = {}): Promise<boolean> {
  if (isSidebarOpen(doc)) return true;
  const button = findMenuButton(doc);
  if (!button) return false;
  button.click();
  const timeoutMs = opts.openTimeoutMs ?? 2000;
  const pollMs = opts.pollMs ?? 50;
  for (let waited = 0; waited < timeoutMs; waited += pollMs) {
    await sleep(pollMs);
    if (isSidebarOpen(doc)) return true;
  }
  return isSidebarOpen(doc);
}

/** 左の欄のカレンダーの名前とチェックだけを読む */
export function readSidebar(doc: Document): SidebarCalendar[] {
  return readItems(doc).map((i) => i.calendar);
}

function findItem(doc: Document, id: string): SidebarItem | undefined {
  const key = normalizeId(id);
  return readItems(doc).find((i) => normalizeId(i.calendar.id) === key);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface ApplyOptions {
  /** 押したあと、チェックが変わるのを待つ長さ */
  timeoutMs?: number;
  pollMs?: number;
  /** 左のメニューのボタンを押してから、一覧が出るのを待つ長さ */
  openTimeoutMs?: number;
}

/**
 * 計画どおりにチェックを付け外しする。人が押すのと同じく、data-id の付いた要素を 1 件ずつ押す。
 * 押してもチェックが変わらなかったものの ID を返す。
 */
export async function applyPlan(doc: Document, plan: TogglePlan, opts: ApplyOptions = {}): Promise<string[]> {
  const timeoutMs = opts.timeoutMs ?? 1500;
  const pollMs = opts.pollMs ?? 50;
  const failed: string[] = [];
  const steps = [
    ...plan.check.map((id) => ({ id, want: true })),
    ...plan.uncheck.map((id) => ({ id, want: false })),
  ];

  for (const step of steps) {
    // Google が左の欄を描き直すことがあるので、毎回探し直す
    const item = findItem(doc, step.id);
    if (!item) {
      failed.push(step.id);
      continue;
    }
    if (item.checkbox.checked === step.want) continue;
    item.target.click();

    let ok = false;
    for (let waited = 0; ; waited += pollMs) {
      const now = findItem(doc, step.id);
      if (now && now.checkbox.checked === step.want) {
        ok = true;
        break;
      }
      if (waited >= timeoutMs) break;
      await sleep(pollMs);
    }
    if (!ok) failed.push(step.id);
  }
  return failed;
}

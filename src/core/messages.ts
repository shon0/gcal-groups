import type { Member, SidebarCalendar } from "./types";

/** 仕様 v0.2「うまくいかないときの動き」の文言 */
export const MSG_OPEN_CALENDAR = "Googleカレンダーを開いてから押してください";
export const MSG_UNREADABLE = "カレンダーの一覧を読めませんでした";
export function msgMissing(members: Member[]): string {
  return `見つからなかった人: ${members.map((m) => m.name || m.id).join("、")}`;
}

/** ポップアップ → コンテンツスクリプト */
export type Request =
  | { type: "list" }
  /** 左のメニューを開かずに読む（ポップアップを開いたときの「表示中: N人」用）。閉じていれば unreadable */
  | { type: "peek" }
  | { type: "switch"; members: Member[] }
  | { type: "showAll" };

/** コンテンツスクリプト → ポップアップ */
export type Response =
  | { ok: true; calendars: SidebarCalendar[]; missing: Member[]; failed: string[] }
  | { ok: false; error: "unreadable" };

export function isCalendarUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "calendar.google.com";
  } catch {
    return false;
  }
}

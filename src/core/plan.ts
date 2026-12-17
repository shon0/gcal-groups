import type { Group, Member, SidebarCalendar, TogglePlan } from "./types";

/**
 * 人以外のカレンダーの ID の末尾。
 * 祝日（…#holiday@group.v.calendar.google.com）、誕生日（…#contacts@group.v.calendar.google.com）、
 * 自分で作ったカレンダーや共有カレンダー（…@group.calendar.google.com）、
 * URL で追加したカレンダー（…@import.calendar.google.com）、会議室（…@resource.calendar.google.com）。
 */
const NON_PERSON_SUFFIXES = [
  "@group.v.calendar.google.com",
  "@group.calendar.google.com",
  "@import.calendar.google.com",
  "@resource.calendar.google.com",
];

const EMAIL_LIKE = /^[^\s@#]+@[^\s@#]+\.[^\s@#]+$/;

/** 人のカレンダー（ID がメールアドレス）かどうか。タスクなどメール形式でない ID は人ではない */
export function isPersonCalendarId(id: string): boolean {
  const lower = id.trim().toLowerCase();
  if (!EMAIL_LIKE.test(lower)) return false;
  return !NON_PERSON_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

/** ID の比べ方（メールアドレスは大文字小文字を区別しない） */
export function normalizeId(id: string): string {
  return id.trim().toLowerCase();
}

/** 「他のカレンダー」にいる人。グループの作成・編集で選べるのはこれだけ */
export function selectableCalendars(calendars: SidebarCalendar[]): SidebarCalendar[] {
  const seen = new Set<string>();
  const result: SidebarCalendar[] = [];
  for (const cal of calendars) {
    if (cal.section !== "other" || !isPersonCalendarId(cal.id)) continue;
    const key = normalizeId(cal.id);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cal);
  }
  return result;
}

/** 自分のカレンダー（マイカレンダーにある、メールアドレスの ID のもの） */
function ownCalendars(calendars: SidebarCalendar[]): SidebarCalendar[] {
  return calendars.filter((c) => c.section === "mine" && isPersonCalendarId(c.id));
}

function uniqueMembers(members: Member[]): Member[] {
  const seen = new Set<string>();
  return members.filter((m) => {
    const key = normalizeId(m.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * グループに切り替えるときに、どのチェックを付け外しするかを決める。
 * - グループの人: 付ける
 * - 「他のカレンダー」のそれ以外の人: 外す
 * - 自分のカレンダー: 常に表示（外れていれば付ける）
 * - 人以外（祝日・誕生日・タスク・共有カレンダーなど）: 触らない
 * - 左の欄にいないグループの人: missing に入れる
 * すでに望む状態のものは操作しない。
 */
export function planSwitch(calendars: SidebarCalendar[], group: Pick<Group, "members">): TogglePlan {
  const people = selectableCalendars(calendars);
  const wanted = new Set(uniqueMembers(group.members).map((m) => normalizeId(m.id)));
  const present = new Set(people.map((c) => normalizeId(c.id)));

  const check: string[] = [];
  const uncheck: string[] = [];

  for (const own of ownCalendars(calendars)) {
    if (!own.checked) check.push(own.id);
  }
  for (const person of people) {
    const want = wanted.has(normalizeId(person.id));
    if (want && !person.checked) check.push(person.id);
    if (!want && person.checked) uncheck.push(person.id);
  }

  const missing = uniqueMembers(group.members).filter((m) => !present.has(normalizeId(m.id)));
  return { check, uncheck, missing };
}

/** 「すべて表示」: 自分と「他のカレンダー」の人全員にチェックを付ける。人以外には触らない */
export function planShowAll(calendars: SidebarCalendar[]): TogglePlan {
  const targets = [...ownCalendars(calendars), ...selectableCalendars(calendars)];
  return { check: targets.filter((c) => !c.checked).map((c) => c.id), uncheck: [], missing: [] };
}

/**
 * 選んだグループの人を合わせた一覧。同じ人（ID が同じ）が複数のグループにいても 1 回だけ入れる。
 * 並びは、グループの並び順・グループの中の並び順で最初に出てきた順。
 * selectedIds にない（消えた）グループは無視する。
 */
export function mergeSelectedMembers(groups: Group[], selectedIds: readonly string[]): Member[] {
  const selected = new Set(selectedIds);
  return uniqueMembers(groups.filter((g) => selected.has(g.id)).flatMap((g) => g.members));
}

/** 選んだグループの ID のうち、今あるグループのものだけを、グループの並び順で返す（重複も除く） */
export function validSelection(groups: Group[], selectedIds: readonly string[]): string[] {
  const selected = new Set(selectedIds);
  return groups.filter((g) => selected.has(g.id)).map((g) => g.id);
}

/** 選択を 1 つ付け外ししたあとの選択 */
export function toggleSelection(groups: Group[], selectedIds: readonly string[], groupId: string): string[] {
  const current = validSelection(groups, selectedIds);
  const next = current.includes(groupId) ? current.filter((id) => id !== groupId) : [...current, groupId];
  return validSelection(groups, next);
}

/**
 * 選択に合わせてカレンダーに送る依頼。
 * - 選択が 1 つもない: 全員を表示（showAll）
 * - 選択がある: 選んだグループの人を合わせた全員に切り替える（switch）。
 *   選んだグループがどれも空なら、自分だけが表示される
 */
export function selectionRequest(
  groups: Group[],
  selectedIds: readonly string[],
): { type: "showAll" } | { type: "switch"; members: Member[] } {
  if (validSelection(groups, selectedIds).length === 0) return { type: "showAll" };
  return { type: "switch", members: mergeSelectedMembers(groups, selectedIds) };
}

/** 「他のカレンダー」で表示している（チェックが付いている）人の数。自分と人以外は数えない */
export function visiblePeopleCount(calendars: SidebarCalendar[]): number {
  return selectableCalendars(calendars).filter((c) => c.checked).length;
}

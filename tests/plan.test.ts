import { describe, expect, it } from "vitest";
import {
  isPersonCalendarId,
  mergeSelectedMembers,
  normalizeId,
  planShowAll,
  planSwitch,
  selectableCalendars,
  selectionRequest,
  toggleSelection,
  validSelection,
  visiblePeopleCount,
} from "../src/core/plan";
import { copyName } from "../src/popup/app";
import type { Group, SidebarCalendar } from "../src/core/types";

const cal = (id: string, section: "mine" | "other", checked: boolean, name = id): SidebarCalendar => ({ id, name, section, checked });

const me = cal("me@example.com", "mine", true, "自分");
const tasks = cal("tasks", "mine", true, "タスク");
const birthdays = cal("addressbook#contacts@group.v.calendar.google.com", "mine", false, "誕生日");
const holidays = cal("ja.japanese#holiday@group.v.calendar.google.com", "other", true, "日本の祝日");
const shared = cal("c_abc@group.calendar.google.com", "other", false, "チームの予定");
const imported = cal("xyz@import.calendar.google.com", "other", true, "読み込んだカレンダー");
const room = cal("c_room@resource.calendar.google.com", "other", true, "会議室");
const alice = cal("alice@example.com", "other", true, "Alice");
const bob = cal("bob@example.com", "other", true, "Bob");
const carol = cal("carol@example.com", "other", false, "Carol");

const sidebar = [me, tasks, birthdays, holidays, shared, imported, room, alice, bob, carol];
const m = (c: SidebarCalendar) => ({ id: c.id, name: c.name });

describe("isPersonCalendarId", () => {
  it.each([
    ["alice@example.com", true],
    ["first.last+tag@sub.example.co.jp", true],
    ["Alice@Example.com", true],
    ["tasks", false],
    ["", false],
    ["not an email", false],
    ["ja.japanese#holiday@group.v.calendar.google.com", false],
    ["addressbook#contacts@group.v.calendar.google.com", false],
    ["c_abc@group.calendar.google.com", false],
    ["xyz@import.calendar.google.com", false],
    ["c_room@resource.calendar.google.com", false],
    ["X@GROUP.CALENDAR.GOOGLE.COM", false],
  ])("%s → %s", (id, expected) => {
    expect(isPersonCalendarId(id)).toBe(expected);
  });
});

describe("normalizeId", () => {
  it("大文字小文字と前後の空白を無視する", () => {
    expect(normalizeId("  Alice@Example.COM ")).toBe("alice@example.com");
  });
});

describe("selectableCalendars", () => {
  it("「他のカレンダー」の人だけを返す（自分・人以外は出さない）", () => {
    expect(selectableCalendars(sidebar).map((c) => c.id)).toEqual(["alice@example.com", "bob@example.com", "carol@example.com"]);
  });

  it("同じ人が 2 回あれば 1 回にする", () => {
    const dup = [alice, { ...alice, id: "ALICE@example.com" }, bob];
    expect(selectableCalendars(dup).map((c) => c.id)).toEqual(["alice@example.com", "bob@example.com"]);
  });

  it("空の左の欄なら空", () => {
    expect(selectableCalendars([])).toEqual([]);
  });
});

describe("planSwitch", () => {
  it("グループの人を付け、それ以外の人を外す", () => {
    const plan = planSwitch(sidebar, { members: [m(alice), m(carol)] });
    expect(plan.check).toEqual(["carol@example.com"]);
    expect(plan.uncheck).toEqual(["bob@example.com"]);
    expect(plan.missing).toEqual([]);
  });

  it("すでに望む状態の人は操作しない", () => {
    const plan = planSwitch(sidebar, { members: [m(alice), m(bob)] });
    expect(plan.check).toEqual([]);
    expect(plan.uncheck).toEqual([]);
  });

  it("自分のカレンダーは外さない。外れていれば付ける", () => {
    const off = [{ ...me, checked: false }, alice];
    const plan = planSwitch(off, { members: [] });
    expect(plan.check).toEqual(["me@example.com"]);
    expect(plan.uncheck).toEqual(["alice@example.com"]);
  });

  it("自分をグループに入れても、自分は「他のカレンダー」として扱わない", () => {
    const plan = planSwitch(sidebar, { members: [m(me)] });
    expect(plan.uncheck).not.toContain("me@example.com");
    expect(plan.missing).toEqual([m(me)]);
  });

  it("人以外（祝日・誕生日・タスク・共有・読み込み・会議室）には触らない", () => {
    const plan = planSwitch(sidebar, { members: [] });
    const touched = [...plan.check, ...plan.uncheck];
    for (const c of [tasks, birthdays, holidays, shared, imported, room]) {
      expect(touched).not.toContain(c.id);
    }
  });

  it("人以外をグループに入れても付けない", () => {
    const plan = planSwitch(sidebar, { members: [m(shared)] });
    expect(plan.check).not.toContain(shared.id);
  });

  it("左の欄にいない人は missing に入れ、ほかは切り替える", () => {
    const gone = { id: "dave@example.com", name: "Dave" };
    const plan = planSwitch(sidebar, { members: [m(carol), gone] });
    expect(plan.missing).toEqual([gone]);
    expect(plan.check).toEqual(["carol@example.com"]);
    expect(plan.uncheck).toEqual(["alice@example.com", "bob@example.com"]);
  });

  it("グループの人が重複していても、操作と missing は 1 回ずつ", () => {
    const gone = { id: "dave@example.com", name: "Dave" };
    const plan = planSwitch(sidebar, { members: [m(carol), m(carol), gone, { ...gone, id: "DAVE@example.com" }] });
    expect(plan.check).toEqual(["carol@example.com"]);
    expect(plan.missing).toEqual([gone]);
  });

  it("ID の大文字小文字が違っても同じ人とみなす（名前が変わっても ID で見つかる）", () => {
    const plan = planSwitch(sidebar, { members: [{ id: "CAROL@Example.com", name: "旧姓のCarol" }] });
    expect(plan.check).toEqual(["carol@example.com"]);
    expect(plan.missing).toEqual([]);
  });

  it("空のグループなら、他のカレンダーの人を全員外す（自分は残す）", () => {
    const plan = planSwitch(sidebar, { members: [] });
    expect(plan.check).toEqual([]);
    expect(plan.uncheck).toEqual(["alice@example.com", "bob@example.com"]);
    expect(plan.missing).toEqual([]);
  });

  it("左の欄が空なら、グループの人は全員 missing", () => {
    const plan = planSwitch([], { members: [m(alice)] });
    expect(plan).toEqual({ check: [], uncheck: [], missing: [m(alice)] });
  });

  it("左の欄で同じ人が 2 回出ても、操作は 1 回", () => {
    const plan = planSwitch([carol, { ...carol }], { members: [m(carol)] });
    expect(plan.check).toEqual(["carol@example.com"]);
  });
});

describe("planShowAll", () => {
  it("自分と他のカレンダーの人全員に付ける。人以外には触らない", () => {
    const plan = planShowAll([{ ...me, checked: false }, ...sidebar.slice(1)]);
    expect(plan.check).toEqual(["me@example.com", "carol@example.com"]);
    expect(plan.uncheck).toEqual([]);
    expect(plan.missing).toEqual([]);
  });

  it("全員付いていれば何もしない", () => {
    expect(planShowAll([me, alice, bob]).check).toEqual([]);
  });
});

describe("複数選択", () => {
  const dev: Group = { id: "dev", name: "開発", members: [m(alice), m(bob)] };
  const pm: Group = { id: "pm", name: "PM", members: [{ id: "BOB@example.com", name: "ボブ" }, m(carol)] };
  const empty: Group = { id: "empty", name: "空", members: [] };
  const groups = [dev, pm, empty];

  describe("mergeSelectedMembers", () => {
    it("選んだグループの人を合わせる。同じ人（大文字小文字が違う ID も）は最初の 1 回だけ", () => {
      expect(mergeSelectedMembers(groups, ["dev", "pm"])).toEqual([m(alice), m(bob), m(carol)]);
    });

    it("並びは選んだ順ではなく、グループの並び順", () => {
      expect(mergeSelectedMembers(groups, ["pm", "dev"])).toEqual([m(alice), m(bob), m(carol)]);
      expect(mergeSelectedMembers([pm, dev], ["dev", "pm"])).toEqual([{ id: "BOB@example.com", name: "ボブ" }, m(carol), m(alice)]);
    });

    it("選んでいないグループの人は入れない", () => {
      expect(mergeSelectedMembers(groups, ["pm"])).toEqual([{ id: "BOB@example.com", name: "ボブ" }, m(carol)]);
    });

    it("グループの中で重なっていても 1 回", () => {
      expect(mergeSelectedMembers([{ id: "x", name: "x", members: [m(alice), m(alice)] }], ["x"])).toEqual([m(alice)]);
    });

    it("空のグループ・選択なし・消えたグループの ID は人を増やさない", () => {
      expect(mergeSelectedMembers(groups, ["empty"])).toEqual([]);
      expect(mergeSelectedMembers(groups, [])).toEqual([]);
      expect(mergeSelectedMembers(groups, ["gone"])).toEqual([]);
    });
  });

  describe("validSelection", () => {
    it("今あるグループの ID だけを、グループの並び順で、重複なしで返す", () => {
      expect(validSelection(groups, ["empty", "gone", "dev", "dev"])).toEqual(["dev", "empty"]);
      expect(validSelection([], ["dev"])).toEqual([]);
    });
  });

  describe("toggleSelection", () => {
    it("選んでいなければ足し、選んでいれば外す", () => {
      expect(toggleSelection(groups, [], "pm")).toEqual(["pm"]);
      expect(toggleSelection(groups, ["pm"], "dev")).toEqual(["dev", "pm"]);
      expect(toggleSelection(groups, ["dev", "pm"], "dev")).toEqual(["pm"]);
      expect(toggleSelection(groups, ["pm"], "pm")).toEqual([]);
    });

    it("消えたグループの ID は、ついでに落とす。ないグループは選べない", () => {
      expect(toggleSelection(groups, ["gone", "dev"], "pm")).toEqual(["dev", "pm"]);
      expect(toggleSelection(groups, ["dev"], "gone")).toEqual(["dev"]);
    });
  });

  describe("selectionRequest", () => {
    it("選択が 1 つもなければ全員を表示", () => {
      expect(selectionRequest(groups, [])).toEqual({ type: "showAll" });
    });

    it("消えたグループしか選んでいなければ、選択なしと同じ", () => {
      expect(selectionRequest(groups, ["gone"])).toEqual({ type: "showAll" });
    });

    it("選択があれば、合わせた人に切り替える", () => {
      expect(selectionRequest(groups, ["dev", "pm"])).toEqual({ type: "switch", members: [m(alice), m(bob), m(carol)] });
    });

    it("空のグループだけを選んでいれば、人なしで切り替える（自分だけが表示される）", () => {
      expect(selectionRequest(groups, ["empty"])).toEqual({ type: "switch", members: [] });
    });

    it("合わせた人で planSwitch すると、両方の人に付け、それ以外の人は外し、人以外には触らない", () => {
      const req = selectionRequest([{ id: "a", name: "a", members: [m(alice)] }, { id: "c", name: "c", members: [m(carol)] }], ["a", "c"]);
      if (req.type !== "switch") throw new Error("switch のはず");
      const plan = planSwitch(sidebar, req);
      expect(plan.check).toEqual(["carol@example.com"]);
      expect(plan.uncheck).toEqual(["bob@example.com"]);
    });
  });

  describe("visiblePeopleCount", () => {
    it("「他のカレンダー」でチェックの付いた人だけを数える（自分・人以外・重複は数えない）", () => {
      expect(visiblePeopleCount(sidebar)).toBe(2); // alice, bob
      expect(visiblePeopleCount([...sidebar, { ...alice }])).toBe(2);
      expect(visiblePeopleCount([me, holidays])).toBe(0);
    });
  });
});

describe("copyName", () => {
  const g = (name: string): Group => ({ id: name, name, members: [] });
  it("「〇〇 のコピー」。すでにあれば番号を付ける", () => {
    expect(copyName("開発", [g("開発")])).toBe("開発 のコピー");
    expect(copyName("開発", [g("開発"), g("開発 のコピー")])).toBe("開発 のコピー 2");
    expect(copyName("開発", [g("開発"), g("開発 のコピー"), g("開発 のコピー 2")])).toBe("開発 のコピー 3");
  });
});

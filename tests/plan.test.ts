import { describe, expect, it } from "vitest";
import { isPersonCalendarId, normalizeId, planShowAll, planSwitch, selectableCalendars } from "../src/core/plan";
import type { SidebarCalendar } from "../src/core/types";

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

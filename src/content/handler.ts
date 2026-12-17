import type { Request, Response } from "../core/messages";
import { planShowAll, planSwitch } from "../core/plan";
import { applyPlan, ensureSidebarOpen, isSidebarOpen, readSidebar, SidebarUnreadableError, type ApplyOptions } from "./sidebar";

/**
 * ポップアップからの依頼を、開いているカレンダー画面に対して実行する。
 * 左のメニューが閉じていれば、先に開く（開いたまま残す）。peek だけは開かずに読む。
 */
export async function handleRequest(doc: Document, req: Request, opts?: ApplyOptions): Promise<Response> {
  try {
    if (req.type === "peek") {
      if (!isSidebarOpen(doc)) return { ok: false, error: "unreadable" };
      return { ok: true, calendars: readSidebar(doc), missing: [], failed: [] };
    }
    if (!(await ensureSidebarOpen(doc, opts))) return { ok: false, error: "unreadable" };

    const before = readSidebar(doc);
    if (req.type === "list") return { ok: true, calendars: before, missing: [], failed: [] };

    const plan = req.type === "switch" ? planSwitch(before, { members: req.members }) : planShowAll(before);
    const failed = await applyPlan(doc, plan, opts);
    return { ok: true, calendars: readSidebar(doc), missing: plan.missing, failed };
  } catch (e) {
    if (e instanceof SidebarUnreadableError) return { ok: false, error: "unreadable" };
    throw e;
  }
}

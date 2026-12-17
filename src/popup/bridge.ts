import { isCalendarUrl, type Request, type Response } from "../core/messages";

/** ポップアップから、開いているカレンダー画面への依頼 */
export type BridgeResult =
  | Response
  /** 今のタブが Googleカレンダーではない */
  | { ok: false; error: "no-calendar" }
  /** カレンダーの画面だが、拡張機能を入れる前から開いていて返事がない */
  | { ok: false; error: "not-ready" };

export interface CalendarBridge {
  send(req: Request): Promise<BridgeResult>;
}

export function createChromeBridge(): CalendarBridge {
  return {
    async send(req) {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !isCalendarUrl(tab.url)) return { ok: false, error: "no-calendar" };
      try {
        const res = (await chrome.tabs.sendMessage(tab.id, req)) as Response | undefined;
        return res ?? { ok: false, error: "not-ready" };
      } catch {
        return { ok: false, error: "not-ready" };
      }
    },
  };
}

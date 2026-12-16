import type { Request } from "../core/messages";
import { handleRequest } from "./handler";

chrome.runtime.onMessage.addListener((req: Request, _sender, sendResponse) => {
  handleRequest(document, req).then(sendResponse, (e) => {
    console.error("[gcal-groups]", e);
    sendResponse({ ok: false, error: "unreadable" });
  });
  return true; // 非同期で返す
});

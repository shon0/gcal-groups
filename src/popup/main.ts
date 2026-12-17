import { PopupApp } from "./app";
import { createChromeBridge } from "./bridge";
import { createChromeStore } from "./store";

const root = document.getElementById("app");
if (root) {
  void new PopupApp({
    root,
    store: createChromeStore(),
    bridge: createChromeBridge(),
    confirm: (m) => window.confirm(m),
    newId: () => crypto.randomUUID(),
  }).start();
}

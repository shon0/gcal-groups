import type { Group } from "../core/types";

/** グループと選択の保存先。chrome.storage.local（このPCのChromeの中だけ。同期しない） */
export interface GroupStore {
  load(): Promise<Group[]>;
  save(groups: Group[]): Promise<void>;
  /** 拡張機能が最後に選んだグループの ID */
  loadSelected(): Promise<string[]>;
  saveSelected(ids: string[]): Promise<void>;
}

const KEY = "groups";
const SELECTED_KEY = "selected";

function isGroup(x: unknown): x is Group {
  if (!x || typeof x !== "object") return false;
  const g = x as Group;
  return (
    typeof g.id === "string" &&
    typeof g.name === "string" &&
    Array.isArray(g.members) &&
    g.members.every((m) => m && typeof m.id === "string" && typeof m.name === "string")
  );
}

export function createChromeStore(area: chrome.storage.StorageArea = chrome.storage.local): GroupStore {
  return {
    async load() {
      const data = await area.get(KEY);
      const raw = data[KEY];
      return Array.isArray(raw) ? raw.filter(isGroup) : [];
    },
    async save(groups) {
      await area.set({ [KEY]: groups });
    },
    async loadSelected() {
      const raw = (await area.get(SELECTED_KEY))[SELECTED_KEY];
      return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
    },
    async saveSelected(ids) {
      await area.set({ [SELECTED_KEY]: ids });
    },
  };
}

export function createMemoryStore(initial: Group[] = [], selected: string[] = []): GroupStore & { groups: Group[]; selected: string[] } {
  const store = {
    groups: structuredClone(initial),
    selected: [...selected],
    async loadSelected() {
      return [...store.selected];
    },
    async saveSelected(ids: string[]) {
      store.selected = [...ids];
    },
    async load() {
      return structuredClone(store.groups);
    },
    async save(groups: Group[]) {
      store.groups = structuredClone(groups);
    },
  };
  return store;
}

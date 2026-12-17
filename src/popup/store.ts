import type { Group } from "../core/types";

/** グループの保存先。chrome.storage.local（このPCのChromeの中だけ。同期しない） */
export interface GroupStore {
  load(): Promise<Group[]>;
  save(groups: Group[]): Promise<void>;
}

const KEY = "groups";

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
  };
}

export function createMemoryStore(initial: Group[] = []): GroupStore & { groups: Group[] } {
  const store = {
    groups: structuredClone(initial),
    async load() {
      return structuredClone(store.groups);
    },
    async save(groups: Group[]) {
      store.groups = structuredClone(groups);
    },
  };
  return store;
}

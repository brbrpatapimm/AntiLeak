import type { StorageBackend } from "../../core/storage/store";
import type { PresentationWindowBounds } from "../../core/tabs/capture";
import type { BrowserTabLike } from "../../core/tabs/slots";

export interface BrowserAdapter {
  storage: StorageBackend;
  getActiveTab(): Promise<(BrowserTabLike & { windowId: number }) | null>;
  getTabById(tabId: number): Promise<(BrowserTabLike & { windowId: number }) | null>;
  listTabsInWindow(windowId: number): Promise<BrowserTabLike[]>;
  setTabMuted(tabId: number, muted: boolean): Promise<void>;
  createPresentationWindow(bounds: {
    width: number;
    height: number;
    left?: number;
    top?: number;
  }): Promise<{ windowId: number; tabId: number }>;
  createPrivateWindow(
    tabIds: number[],
    bounds?: PresentationWindowBounds | null,
  ): Promise<{ windowId: number }>;
  moveTab(tabId: number, windowId: number, index?: number): Promise<void>;
  focusWindow(windowId: number): Promise<boolean>;
  closeWindow(windowId: number): Promise<void>;
  now(): number;
}

function mapTab(tab: chrome.tabs.Tab): (BrowserTabLike & { windowId: number }) | null {
  if (typeof tab.id !== "number" || typeof tab.windowId !== "number") {
    return null;
  }
  return {
    id: tab.id,
    windowId: tab.windowId,
    index: tab.index,
    url: tab.url,
    title: tab.title,
    muted: Boolean(tab.mutedInfo?.muted),
  };
}

export function createChromeStorageBackend(): StorageBackend {
  return {
    async get<T>(key: string): Promise<T | undefined> {
      const result = await chrome.storage.local.get(key);
      return result[key] as T | undefined;
    },
    async set<T>(key: string, value: T): Promise<void> {
      await chrome.storage.local.set({ [key]: value });
    },
    async remove(key: string): Promise<void> {
      await chrome.storage.local.remove(key);
    },
  };
}

export function createChromeBrowserAdapter(): BrowserAdapter {
  return {
    storage: createChromeStorageBackend(),

    async getActiveTab() {
      const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const first = tabs[0];
      return first ? mapTab(first) : null;
    },

    async getTabById(tabId: number) {
      try {
        const tab = await chrome.tabs.get(tabId);
        return mapTab(tab);
      } catch {
        return null;
      }
    },

    async listTabsInWindow(windowId: number) {
      try {
        const tabs = await chrome.tabs.query({ windowId });
        return tabs
          .map((t) => mapTab(t))
          .filter((t): t is BrowserTabLike & { windowId: number } => t !== null);
      } catch {
        return [];
      }
    },

    async setTabMuted(tabId: number, muted: boolean) {
      try {
        await chrome.tabs.update(tabId, { muted });
      } catch {
        // Tab may have closed between check and update.
      }
    },

    async createPresentationWindow(bounds: {
      width: number;
      height: number;
      left?: number;
      top?: number;
    }) {
      const url = chrome.runtime.getURL("presentation.html");
      const created = await chrome.windows.create({
        url,
        type: "popup",
        state: "normal",
        width: bounds.width,
        height: bounds.height,
        ...(typeof bounds.left === "number" ? { left: bounds.left } : {}),
        ...(typeof bounds.top === "number" ? { top: bounds.top } : {}),
        focused: true,
      });
      const windowId = created?.id;
      const tabId = created?.tabs?.[0]?.id;
      if (typeof windowId !== "number" || typeof tabId !== "number") {
        throw new Error("Failed to create Presentation Window.");
      }
      return { windowId, tabId };
    },

    async createPrivateWindow(tabIds: number[], bounds?: PresentationWindowBounds | null) {
      const [firstTabId, ...restTabIds] = tabIds;
      if (typeof firstTabId !== "number") {
        throw new Error("Cannot create private window without a tab.");
      }
      const created = await chrome.windows.create({
        tabId: firstTabId,
        type: "normal",
        state: "normal",
        ...(bounds
          ? {
              width: bounds.width,
              height: bounds.height,
              ...(typeof bounds.left === "number" ? { left: bounds.left } : {}),
              ...(typeof bounds.top === "number" ? { top: bounds.top } : {}),
            }
          : {}),
        focused: true,
      });
      const windowId = created?.id;
      if (typeof windowId !== "number") {
        throw new Error("Failed to create private window for blocked tabs.");
      }
      if (restTabIds.length > 0) {
        await chrome.tabs.move(restTabIds, { windowId, index: -1 });
      }
      return { windowId };
    },

    async moveTab(tabId: number, windowId: number, index = -1) {
      try {
        await chrome.tabs.move(tabId, { windowId, index });
      } catch {
        // Tab or target window may have closed.
      }
    },

    async focusWindow(windowId: number) {
      try {
        await chrome.windows.update(windowId, { focused: true });
        return true;
      } catch {
        return false;
      }
    },

    async closeWindow(windowId: number) {
      try {
        await chrome.windows.remove(windowId);
      } catch {
        // Window may already be closed by the user.
      }
    },

    now() {
      return Date.now();
    },
  };
}

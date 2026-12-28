import { describe, expect, it } from "vitest";
import type { BrowserAdapter } from "../../src/adapters/browser/chrome";
import type { PresentationWindowBounds } from "../../src/core/tabs/capture";
import type { BrowserTabLike } from "../../src/core/tabs/slots";
import { SessionController } from "../../src/services/sessionController";
import type { PresentationEvent } from "../../src/types/session";

function createMockEnvironment() {
  let clock = 1000;
  const store = new Map<string, unknown>();
  const tabs: Array<BrowserTabLike & { windowId: number }> = [
    {
      id: 1,
      windowId: 100,
      index: 0,
      url: "https://docs.google.com/deck",
      title: "Deck",
      muted: false,
    },
    {
      id: 2,
      windowId: 100,
      index: 1,
      url: "https://youtube.com/watch",
      title: "Music",
      muted: false,
    },
    { id: 3, windowId: 100, index: 2, url: "https://mail.google.com", title: "Inbox", muted: true },
  ];
  const closedWindows: number[] = [];
  const focusedWindows: number[] = [];
  const privateBounds: Array<PresentationWindowBounds | null> = [];
  const events: PresentationEvent[] = [];

  const browser: BrowserAdapter = {
    storage: {
      async get<T>(key: string) {
        return store.get(key) as T | undefined;
      },
      async set<T>(key: string, value: T) {
        store.set(key, value);
      },
      async remove(key: string) {
        store.delete(key);
      },
    },
    async getActiveTab() {
      return tabs[0] ?? null;
    },
    async getTabById(tabId: number) {
      return tabs.find((t) => t.id === tabId) ?? null;
    },
    async listTabsInWindow(windowId: number) {
      return tabs.filter((t) => t.windowId === windowId);
    },
    async setTabMuted(tabId: number, muted: boolean) {
      const target = tabs.find((t) => t.id === tabId);
      if (target) {
        target.muted = muted;
      }
    },
    async createPresentationWindow() {
      return { windowId: 200, tabId: 999 };
    },
    async createPrivateWindow(tabIds: number[], bounds?: PresentationWindowBounds | null) {
      privateBounds.push(bounds ?? null);
      for (const id of tabIds) {
        const target = tabs.find((t) => t.id === id);
        if (target) {
          target.windowId = 300;
        }
      }
      return { windowId: 300 };
    },
    async moveTab(tabId: number, windowId: number, index?: number) {
      const target = tabs.find((t) => t.id === tabId);
      if (target) {
        target.windowId = windowId;
        if (typeof index === "number" && index >= 0) {
          target.index = index;
        }
      }
    },
    async focusWindow(windowId: number) {
      focusedWindows.push(windowId);
      return true;
    },
    async closeWindow(windowId: number) {
      closedWindows.push(windowId);
    },
    now() {
      return clock;
    },
  };

  const controller = new SessionController(browser, (event) => {
    events.push(event);
    return true;
  });

  return {
    tabs,
    events,
    controller,
    getClosedWindows: () => closedWindows,
    getFocusedWindows: () => focusedWindows,
    getPrivateBounds: () => privateBounds,
    advanceClock(ms: number) {
      clock += ms;
    },
  };
}

describe("SessionController integration", () => {
  it("mutes blocked tabs on start, mutes newly opened tabs, and restores original mute states on stop", async () => {
    const env = createMockEnvironment();
    const session = await env.controller.startSession(1, 100);
    expect(session.status).toBe("locked");

    // Tab 2 was unmuted -> muted; Tab 3 was already muted; Tab 1 (public) remains unmuted.
    expect(env.tabs.find((t) => t.id === 1)?.muted).toBe(false);
    expect(env.tabs.find((t) => t.id === 2)?.muted).toBe(true);
    expect(env.tabs.find((t) => t.id === 3)?.muted).toBe(true);

    // Simulate opening a new private tab during the session (fail-closed).
    env.tabs.push({
      id: 4,
      windowId: 100,
      index: 3,
      url: "https://slack.com",
      title: "Slack",
      muted: false,
    });
    await env.controller.handleTabCreated(4);
    expect(env.tabs.find((t) => t.id === 4)?.muted).toBe(true);

    // Stop restores Tab 2 and Tab 4 back to unmuted while preserving Tab 3's original muted=true.
    await env.controller.stopSession();
    expect(env.tabs.find((t) => t.id === 2)?.muted).toBe(false);
    expect(env.tabs.find((t) => t.id === 3)?.muted).toBe(true);
    expect(env.tabs.find((t) => t.id === 4)?.muted).toBe(false);
    expect(env.getClosedWindows()).toEqual([]);
  });

  it("rejects internal chrome:// URLs without creating a presentation window", async () => {
    const env = createMockEnvironment();
    const firstTab = env.tabs[0];
    if (!firstTab) {
      throw new Error("Expected first mock tab to exist.");
    }
    firstTab.url = "chrome://settings";
    const session = await env.controller.startSession(1, 100);
    expect(session.status).toBe("error");
    expect(session.presentationWindowId).toBeNull();
  });

  it("pauses on origin mismatch and recovers after stabilization duration", async () => {
    const env = createMockEnvironment();
    await env.controller.startSession(1, 100);

    await env.controller.handleTabUrlChanged(1, "https://mail.google.com");
    expect((await env.controller.getSnapshot()).session.status).toBe("paused_origin_mismatch");

    await env.controller.handleTabUrlChanged(1, "https://docs.google.com/deck");
    expect((await env.controller.getSnapshot()).session.status).toBe("stabilizing");

    env.advanceClock(3000);
    await env.controller.completeStabilizationIfDue();
    expect((await env.controller.getSnapshot()).session.status).toBe("locked");
  });

  it("allows toggling a slot to unmute and re-mute a private tab live", async () => {
    const env = createMockEnvironment();
    await env.controller.startSession(1, 100);
    expect(env.tabs.find((t) => t.id === 2)?.muted).toBe(true);

    await env.controller.toggleSlot(2, 2);
    expect(env.tabs.find((t) => t.id === 2)?.muted).toBe(false);

    await env.controller.toggleSlot(2, 2);
    expect(env.tabs.find((t) => t.id === 2)?.muted).toBe(true);
  });

  it("moves blocked tabs to a separate private window on start and keeps them visible and controllable in snapshots", async () => {
    const env = createMockEnvironment();
    const session = await env.controller.startSession(1, 100);

    expect(session.presentationWindowId).toBeNull();
    expect(session.presentationTabId).toBeNull();
    expect(env.tabs.find((t) => t.id === 1)?.windowId).toBe(100);
    expect(env.tabs.find((t) => t.id === 2)?.windowId).toBe(300);
    expect(env.tabs.find((t) => t.id === 3)?.windowId).toBe(300);

    const snapshot = await env.controller.getSnapshot();
    expect(snapshot.blockedCount).toBe(2);
    expect(snapshot.privateWindowTabCount).toBe(2);
    expect(snapshot.slots.map((s) => ({ tabId: s.tabId, role: s.role }))).toEqual([
      { tabId: 1, role: "public" },
      { tabId: 2, role: "blocked" },
      { tabId: 3, role: "blocked" },
    ]);
    expect(await env.controller.focusPrivateWindow()).toBe(true);
    expect(env.getFocusedWindows()).toEqual([300]);

    await env.controller.updateSettings({ autoMuteBlockedTabs: false });
    expect(env.tabs.find((t) => t.id === 2)?.muted).toBe(false);
    await env.controller.updateSettings({ autoMuteBlockedTabs: true });
    expect(env.tabs.find((t) => t.id === 2)?.muted).toBe(true);

    await env.controller.toggleSlot(2, 2);
    expect(env.tabs.find((t) => t.id === 2)?.windowId).toBe(100);
    expect(env.tabs.find((t) => t.id === 2)?.muted).toBe(false);

    await env.controller.toggleSlot(2, 2);
    expect(env.tabs.find((t) => t.id === 2)?.windowId).toBe(300);
    expect(env.tabs.find((t) => t.id === 2)?.muted).toBe(true);

    await env.controller.stopSession();
    expect(env.tabs.find((t) => t.id === 2)?.windowId).toBe(100);
    expect(env.tabs.find((t) => t.id === 3)?.windowId).toBe(100);
  });

  it("queues STREAM_ID with tabSize until delivered once to a connected presentation port", async () => {
    const store = new Map<string, unknown>();
    const events: PresentationEvent[] = [];
    let connected = false;
    const tabs: Array<BrowserTabLike & { windowId: number }> = [
      {
        id: 1,
        windowId: 100,
        index: 0,
        url: "https://docs.google.com/deck",
        title: "Deck",
        muted: false,
      },
    ];

    const browser: BrowserAdapter = {
      storage: {
        async get<T>(key: string) {
          return store.get(key) as T | undefined;
        },
        async set<T>(key: string, value: T) {
          store.set(key, value);
        },
        async remove(key: string) {
          store.delete(key);
        },
      },
      async getActiveTab() {
        return tabs[0] ?? null;
      },
      async getTabById(tabId: number) {
        return tabs.find((t) => t.id === tabId) ?? null;
      },
      async listTabsInWindow(windowId: number) {
        return tabs.filter((t) => t.windowId === windowId);
      },
      async setTabMuted() {},
      async createPresentationWindow() {
        return { windowId: 200, tabId: 999 };
      },
      async createPrivateWindow() {
        return { windowId: 300 };
      },
      async moveTab() {},
      async focusWindow() {
        return true;
      },
      async closeWindow() {},
      now() {
        return 1000;
      },
    };

    const controller = new SessionController(browser, (event) => {
      if (!connected) {
        return false;
      }
      events.push(event);
      return true;
    });

    await controller.startSession(1, 100);
    controller.attachStream({
      streamId: "stream-abc",
      publicTabId: 1,
      allowedOrigin: "https://docs.google.com",
      tabSize: { width: 1600, height: 713 },
    });
    expect(events.filter((e) => e.type === "STREAM_ID")).toHaveLength(0);

    connected = true;
    controller.handlePresentationReady();
    const firstBatch = events.filter((e) => e.type === "STREAM_ID");
    expect(firstBatch).toEqual([
      {
        type: "STREAM_ID",
        streamId: "stream-abc",
        publicTabId: 1,
        allowedOrigin: "https://docs.google.com",
        tabSize: { width: 1600, height: 713 },
      },
    ]);

    // A second ready signal must not replay a spent single-use streamId.
    controller.handlePresentationReady();
    expect(events.filter((e) => e.type === "STREAM_ID")).toHaveLength(1);
  });

  it("preserves already-open non-blocked tabs on start while failing closed on new tabs", async () => {
    const env = createMockEnvironment();
    env.tabs.push({
      id: 4,
      windowId: 100,
      index: 3,
      url: "https://example.com/notes",
      title: "Notes",
      muted: false,
    });

    await env.controller.startSession(1, 100, { left: 0, top: 0, width: 1366, height: 728 });

    // Slot 1 (public) and slot 4 (already open and not in blockedSlotNumbers [2, 3]) stay in the public window.
    expect(env.tabs.find((t) => t.id === 1)?.windowId).toBe(100);
    expect(env.tabs.find((t) => t.id === 4)?.windowId).toBe(100);
    expect(env.tabs.find((t) => t.id === 2)?.windowId).toBe(300);
    expect(env.tabs.find((t) => t.id === 4)?.muted).toBe(false);

    // Newly opened tab during the session still fails closed (moved to private window & muted).
    env.tabs.push({
      id: 5,
      windowId: 100,
      index: 4,
      url: "https://slack.com",
      title: "Slack",
      muted: false,
    });
    await env.controller.handleTabCreated(5);
    expect(env.tabs.find((t) => t.id === 5)?.windowId).toBe(300);
    expect(env.tabs.find((t) => t.id === 5)?.muted).toBe(true);
    expect(env.getPrivateBounds()[0]).toEqual({ width: 960, height: 632, left: 382, top: 72 });

    // Stopping must clear cached workArea so a later session without workArea uses defaults.
    await env.controller.stopSession();
    await env.controller.startSession(1, 100);
    expect(env.getPrivateBounds()[1]).toEqual({ width: 960, height: 640 });
  });

  it("allows blocking and unblocking the active tab slot while idle", async () => {
    const env = createMockEnvironment();
    const initial = await env.controller.getSnapshot();
    expect(initial.slots[0]?.role).toBe("allowed");

    const blocked = await env.controller.toggleSlot(1, 1);
    expect(blocked.slots[0]?.role).toBe("blocked");
    expect(blocked.settings.blockedSlotNumbers).toContain(1);
    expect(await env.controller.focusPrivateWindow()).toBe(false);

    const unblocked = await env.controller.toggleSlot(1, 1);
    expect(unblocked.slots[0]?.role).toBe("allowed");
    expect(unblocked.settings.blockedSlotNumbers).not.toContain(1);
  });
});

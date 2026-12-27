import { describe, expect, it } from "vitest";
import type { BrowserAdapter } from "../../src/adapters/browser/chrome";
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
    expect(env.getClosedWindows()).toEqual([200]);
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

  it("broadcasts only public and allowed tabs to the presentation window", async () => {
    const env = createMockEnvironment();
    await env.controller.startSession(1, 100);

    const lastVisible = () => {
      const updates = env.events.filter((e) => e.type === "STATE_UPDATE");
      return updates[updates.length - 1]?.visibleTabs ?? [];
    };

    expect(lastVisible().map((t) => t.tabId)).toEqual([1]);

    await env.controller.toggleSlot(2, 2);
    expect(lastVisible().map((t) => ({ id: t.tabId, isPublic: t.isPublic }))).toEqual([
      { id: 1, isPublic: true },
      { id: 2, isPublic: false },
    ]);

    await env.controller.toggleSlot(2, 2);
    expect(lastVisible().map((t) => t.tabId)).toEqual([1]);

    await env.controller.stopSession();
    expect(lastVisible()).toEqual([]);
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

    const lastVisible = () => {
      const updates = env.events.filter((e) => e.type === "STATE_UPDATE");
      return updates[updates.length - 1]?.visibleTabs ?? [];
    };

    // Slot 1 (public) and slot 4 (already open and not in blockedSlotNumbers [2, 3]) stay visible.
    expect(lastVisible().map((t) => ({ id: t.tabId, isPublic: t.isPublic }))).toEqual([
      { id: 1, isPublic: true },
      { id: 4, isPublic: false },
    ]);
    expect(env.tabs.find((t) => t.id === 2)?.muted).toBe(true);
    expect(env.tabs.find((t) => t.id === 4)?.muted).toBe(false);

    // Newly opened tab during the session still fails closed (blocked, muted, hidden).
    env.tabs.push({
      id: 5,
      windowId: 100,
      index: 4,
      url: "https://slack.com",
      title: "Slack",
      muted: false,
    });
    await env.controller.handleTabCreated(5);
    expect(env.tabs.find((t) => t.id === 5)?.muted).toBe(true);
    expect(lastVisible().map((t) => t.tabId)).toEqual([1, 4]);
  });
});

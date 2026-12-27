import { describe, expect, it } from "vitest";
import { createDefaultSettings } from "../../src/core/sessions/machine";
import {
  buildTabSlots,
  buildVisiblePresentationTabs,
  computeMuteTargets,
  normalizeSlotNumbers,
} from "../../src/core/tabs/slots";

describe("tab slots and fail-closed audio planning", () => {
  it("normalizes slot numbers into unique sorted range", () => {
    expect(normalizeSlotNumbers([5, 2, 2, 0, 99, 3, -1, 1.5])).toEqual([2, 3, 5]);
  });

  it("marks public tab and blocked slots accurately", () => {
    const settings = createDefaultSettings();
    const tabs = [
      { id: 10, index: 0, url: "https://docs.google.com/a", title: "Slides", muted: false },
      { id: 20, index: 1, url: "https://mail.google.com", title: "Inbox", muted: false },
      { id: 30, index: 2, url: "https://slack.com", title: "Chat", muted: false },
      { id: 40, index: 3, url: "https://example.com", title: "Notes", muted: false },
    ];

    const slots = buildTabSlots({
      tabs,
      publicTabId: 10,
      settings,
      allowedTabIds: [40],
      blockedTabIds: [],
      activeTabId: 10,
    });

    expect(slots).toHaveLength(4);
    expect(slots[0]?.role).toBe("public");
    expect(slots[1]?.role).toBe("blocked");
    expect(slots[2]?.role).toBe("blocked");
    expect(slots[3]?.role).toBe("allowed");
  });

  it("syncs slot count 1:1 with live tabs regardless of saved totalSlots", () => {
    const settings = { ...createDefaultSettings(), totalSlots: 6 };
    const tabs = [
      { id: 10, index: 0, url: "https://docs.google.com/a", title: "Slides", muted: false },
      { id: 20, index: 1, url: "https://mail.google.com", title: "Inbox", muted: false },
      { id: 30, index: 2, url: "https://slack.com", title: "Chat", muted: false },
      { id: 40, index: 3, url: "https://example.com", title: "Notes", muted: false },
    ];

    const slots = buildTabSlots({
      tabs,
      publicTabId: 10,
      settings,
      allowedTabIds: [],
      blockedTabIds: [],
      activeTabId: 10,
    });

    expect(slots).toHaveLength(4);
    expect(slots.map((s) => s.tabId)).toEqual([10, 20, 30, 40]);
  });

  it("computes mute targets excluding public and presentation tabs", () => {
    const settings = createDefaultSettings();
    const tabs = [
      { id: 1, index: 0, url: "https://docs.google.com" },
      { id: 2, index: 1, url: "https://youtube.com" },
      { id: 3, index: 2, url: "https://discord.com" },
      { id: 99, index: 3, url: "chrome-extension://id/presentation.html" },
    ];

    const targets = computeMuteTargets({
      tabs,
      publicTabId: 1,
      presentationTabId: 99,
      settings,
      allowedTabIds: [],
      blockedTabIds: [],
    });

    expect(targets).toEqual([2, 3]);
  });

  it("returns empty mute targets when auto-mute is disabled", () => {
    const settings = { ...createDefaultSettings(), autoMuteBlockedTabs: false };
    const tabs = [
      { id: 1, index: 0, url: "https://docs.google.com" },
      { id: 2, index: 1, url: "https://youtube.com" },
    ];

    expect(
      computeMuteTargets({
        tabs,
        publicTabId: 1,
        presentationTabId: 99,
        settings,
        allowedTabIds: [],
        blockedTabIds: [],
      }),
    ).toEqual([]);
  });

  it("projects only public and allowed tabs for the presentation tab bar", () => {
    const settings = createDefaultSettings();
    const tabs = [
      { id: 10, index: 0, url: "https://docs.google.com/a", title: "Slides", muted: false },
      { id: 20, index: 1, url: "https://mail.google.com", title: "Secret Inbox", muted: false },
      { id: 30, index: 2, url: "https://example.com", title: "", muted: false },
    ];

    const slots = buildTabSlots({
      tabs,
      publicTabId: 10,
      settings,
      allowedTabIds: [30],
      blockedTabIds: [20],
      activeTabId: 10,
    });

    expect(buildVisiblePresentationTabs(slots)).toEqual([
      { tabId: 10, title: "Slides", origin: "https://docs.google.com", isPublic: true },
      { tabId: 30, title: "example.com", origin: "https://example.com", isPublic: false },
    ]);
  });
});

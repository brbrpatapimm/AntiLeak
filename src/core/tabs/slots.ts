import { MAX_SLOT_COUNT } from "../../constants/session";
import type { ExtensionSettings, TabSlotView } from "../../types/session";
import { parseExactOrigin } from "../protection/origin";

export interface BrowserTabLike {
  id: number;
  index: number;
  url?: string | undefined;
  title?: string | undefined;
  muted?: boolean | undefined;
}

export interface SlotBuildInput {
  tabs: BrowserTabLike[];
  publicTabId: number | null;
  settings: ExtensionSettings;
  allowedTabIds: number[];
  blockedTabIds: number[];
  activeTabId: number | null;
}

/**
 * Normalizes a list of 1-based slot numbers (unique, sorted, bounded).
 */
export function normalizeSlotNumbers(slots: number[], maxSlots = MAX_SLOT_COUNT): number[] {
  const unique = new Set<number>();
  for (const n of slots) {
    if (Number.isInteger(n) && n >= 1 && n <= maxSlots) {
      unique.add(n);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

/**
 * Determines whether a tab should be treated as blocked/private.
 * Follows fail-closed rules when blockNewTabsByDefault is enabled.
 */
export function isTabBlocked(input: {
  tabId: number | null;
  slotNumber: number;
  publicTabId: number | null;
  settings: ExtensionSettings;
  allowedTabIds: Set<number>;
  blockedTabIds: Set<number>;
}): boolean {
  const { tabId, slotNumber, publicTabId, settings, allowedTabIds, blockedTabIds } = input;

  if (tabId !== null && publicTabId !== null && tabId === publicTabId) {
    return false;
  }
  if (tabId !== null && blockedTabIds.has(tabId)) {
    return true;
  }
  if (tabId !== null && allowedTabIds.has(tabId)) {
    return false;
  }
  if (settings.blockedSlotNumbers.includes(slotNumber)) {
    return true;
  }
  if (tabId !== null && settings.blockNewTabsByDefault && publicTabId !== null) {
    return true;
  }
  return false;
}

/**
 * Builds popup tab slot items mapped to live browser tabs plus any extra user-added slots.
 */
export function buildTabSlots(input: SlotBuildInput): TabSlotView[] {
  const sortedTabs = [...input.tabs].sort((a, b) => a.index - b.index);
  const referencePublicTabId = input.publicTabId ?? input.activeTabId;
  const allowedSet = new Set(input.allowedTabIds);
  const blockedSet = new Set(input.blockedTabIds);
  const slotCount = Math.min(
    MAX_SLOT_COUNT,
    Math.max(input.settings.totalSlots, sortedTabs.length, 1),
  );

  const views: TabSlotView[] = [];
  for (let slotNumber = 1; slotNumber <= slotCount; slotNumber += 1) {
    const tab = sortedTabs[slotNumber - 1];
    const tabId = tab?.id ?? null;

    if (tabId !== null && referencePublicTabId !== null && tabId === referencePublicTabId) {
      views.push({
        slotNumber,
        tabId,
        title: tab?.title ?? null,
        origin: parseExactOrigin(tab?.url ?? null),
        role: "public",
        exists: true,
        isMuted: tab?.muted ?? false,
      });
      continue;
    }

    const blocked = isTabBlocked({
      tabId,
      slotNumber,
      publicTabId: input.publicTabId,
      settings: input.settings,
      allowedTabIds: allowedSet,
      blockedTabIds: blockedSet,
    });

    views.push({
      slotNumber,
      tabId,
      title: tab?.title ?? null,
      origin: parseExactOrigin(tab?.url ?? null),
      role: blocked ? "blocked" : "allowed",
      exists: Boolean(tab),
      isMuted: tab?.muted ?? false,
    });
  }

  return views;
}

/**
 * Computes which non-public tabs should be muted for the active session.
 */
export function computeMuteTargets(input: {
  tabs: BrowserTabLike[];
  publicTabId: number | null;
  presentationTabId: number | null;
  settings: ExtensionSettings;
  allowedTabIds: number[];
  blockedTabIds: number[];
}): number[] {
  if (!input.settings.autoMuteBlockedTabs || input.publicTabId === null) {
    return [];
  }

  const allowedSet = new Set(input.allowedTabIds);
  const blockedSet = new Set(input.blockedTabIds);
  const targets: number[] = [];

  for (const tab of input.tabs) {
    if (tab.id === input.publicTabId) {
      continue;
    }
    if (input.presentationTabId !== null && tab.id === input.presentationTabId) {
      continue;
    }
    const slotNumber = tab.index + 1;
    if (
      isTabBlocked({
        tabId: tab.id,
        slotNumber,
        publicTabId: input.publicTabId,
        settings: input.settings,
        allowedTabIds: allowedSet,
        blockedTabIds: blockedSet,
      })
    ) {
      targets.push(tab.id);
    }
  }

  return targets;
}

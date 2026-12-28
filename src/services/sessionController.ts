import type { BrowserAdapter } from "../adapters/browser/chrome";
import { MAX_SLOT_COUNT } from "../constants/session";
import { evaluateCapturableUrl } from "../core/protection/origin";
import {
  createDefaultSettings,
  createIdleSession,
  deriveAudioMode,
  isSessionActive,
  setErrorState,
  startSessionState,
  toggleManualPauseState,
  transitionOnNavigation,
  transitionOnPublicTabClosed,
  transitionOnStabilizeComplete,
} from "../core/sessions/machine";
import {
  clearSession,
  loadSession,
  loadSettings,
  saveSession,
  saveSettings,
} from "../core/storage/store";
import { computePrivateWindowBounds } from "../core/tabs/capture";
import {
  buildTabSlots,
  computeMuteTargets,
  isTabBlocked,
  normalizeSlotNumbers,
} from "../core/tabs/slots";
import type {
  ExtensionSettings,
  PopupSnapshot,
  PresentationEvent,
  PresentationWorkArea,
  SessionState,
  TabViewportSize,
} from "../types/session";

export type PresentationBroadcaster = (event: PresentationEvent) => boolean;

export class SessionController {
  private session: SessionState = createIdleSession();
  private settings: ExtensionSettings = createDefaultSettings();
  private initialized = false;
  private stabilizeTimer: ReturnType<typeof setTimeout> | null = null;
  private privateWorkArea: PresentationWorkArea | null = null;
  private pendingStreamPayload: {
    streamId: string;
    publicTabId: number;
    allowedOrigin: string;
    tabSize?: TabViewportSize | null;
  } | null = null;

  constructor(
    private readonly browser: BrowserAdapter,
    private readonly broadcast: PresentationBroadcaster,
  ) {}

  async init(): Promise<void> {
    if (this.initialized) {
      return;
    }
    const [settings, session] = await Promise.all([
      loadSettings(this.browser.storage),
      loadSession(this.browser.storage),
    ]);
    this.settings = settings;
    this.session = session;
    this.initialized = true;

    if (this.session.status === "stabilizing" && this.session.stabilizeUntil !== null) {
      this.scheduleStabilizeCheck(this.session.stabilizeUntil);
    }
  }

  private clearStabilizeTimer(): void {
    if (this.stabilizeTimer !== null) {
      clearTimeout(this.stabilizeTimer);
      this.stabilizeTimer = null;
    }
  }

  private scheduleStabilizeCheck(stabilizeUntil: number): void {
    this.clearStabilizeTimer();
    const delay = Math.max(0, stabilizeUntil - this.browser.now());
    this.stabilizeTimer = setTimeout(() => {
      void this.completeStabilizationIfDue();
    }, delay);
  }

  private async persistSession(): Promise<void> {
    if (isSessionActive(this.session)) {
      await saveSession(this.browser.storage, this.session);
    } else {
      await clearSession(this.browser.storage);
    }
  }

  private emitState(): void {
    this.broadcast({
      type: "STATE_UPDATE",
      session: this.session,
      audioMode: deriveAudioMode(this.session, this.settings),
    });
  }

  async getSnapshot(): Promise<PopupSnapshot> {
    await this.init();
    const active = await this.browser.getActiveTab();
    const capturable = evaluateCapturableUrl(active?.url ?? null);
    const windowId = this.session.publicWindowId ?? active?.windowId ?? null;
    const publicTabs = windowId !== null ? await this.browser.listTabsInWindow(windowId) : [];
    const filteredPublicTabs =
      this.session.presentationTabId !== null
        ? publicTabs.filter((t) => t.id !== this.session.presentationTabId)
        : publicTabs;
    const sortedPublicTabs = [...filteredPublicTabs].sort((a, b) => a.index - b.index);
    const seenIds = new Set(sortedPublicTabs.map((t) => t.id));

    const privateTabs =
      isSessionActive(this.session) &&
      this.session.privateWindowId !== null &&
      this.session.privateWindowId !== windowId
        ? await this.browser.listTabsInWindow(this.session.privateWindowId)
        : [];
    const backupIndexMap = new Map(this.session.movedTabBackups.map((e) => [e.tabId, e.index]));
    const uniquePrivateTabs = privateTabs
      .filter((t) => !seenIds.has(t.id))
      .sort((a, b) => {
        const ai = backupIndexMap.get(a.id) ?? a.index;
        const bi = backupIndexMap.get(b.id) ?? b.index;
        return ai - bi;
      });

    const combinedTabs = [
      ...sortedPublicTabs.map((t, idx) => ({ ...t, index: idx })),
      ...uniquePrivateTabs.map((t, idx) => ({ ...t, index: sortedPublicTabs.length + idx })),
    ];
    const effectiveBlockedTabIds = Array.from(
      new Set([...this.session.blockedTabIds, ...uniquePrivateTabs.map((t) => t.id)]),
    );

    const slots = buildTabSlots({
      tabs: combinedTabs,
      publicTabId: this.session.publicTabId,
      settings: this.settings,
      allowedTabIds: this.session.allowedTabIds,
      blockedTabIds: effectiveBlockedTabIds,
      activeTabId: active?.id ?? null,
    });

    const blockedCount = slots.filter((s) => s.role === "blocked").length;

    return {
      session: this.session,
      settings: this.settings,
      activeTab: {
        tabId: active?.id ?? null,
        url: active?.url ?? null,
        origin: capturable.origin,
        capturable: capturable.capturable,
        reason: capturable.reason,
      },
      slots,
      blockedCount,
      privateWindowTabCount: uniquePrivateTabs.length,
      audioMode: deriveAudioMode(this.session, this.settings),
    };
  }

  async startSession(
    tabId: number,
    windowId: number,
    workArea?: PresentationWorkArea | null,
  ): Promise<SessionState> {
    await this.init();
    const target = await this.browser.getTabById(tabId);
    const check = evaluateCapturableUrl(target?.url ?? null);
    if (!target || !check.capturable || !check.origin) {
      this.session = setErrorState(check.reason ?? "Active tab cannot be captured.");
      await this.persistSession();
      this.emitState();
      return this.session;
    }

    if (isSessionActive(this.session)) {
      await this.stopSession();
    }

    // Preserve already-open tabs outside blockedSlotNumbers as allowed while keeping
    // blockNewTabsByDefault fail-closed for tabs opened during the session.
    const existingTabs = (await this.browser.listTabsInWindow(windowId)).sort(
      (a, b) => a.index - b.index,
    );
    const blockedSlotSet = new Set(this.settings.blockedSlotNumbers);
    const initialAllowedTabIds: number[] = [];
    for (let i = 0; i < existingTabs.length; i += 1) {
      const existing = existingTabs[i];
      if (!existing || existing.id === target.id) {
        continue;
      }
      const slotNumber = i + 1;
      if (!blockedSlotSet.has(slotNumber)) {
        initialAllowedTabIds.push(existing.id);
      }
    }

    this.session = startSessionState({
      publicTabId: target.id,
      publicWindowId: windowId,
      presentationWindowId: null,
      presentationTabId: null,
      allowedOrigin: check.origin,
      now: this.browser.now(),
    });
    this.session.allowedTabIds = initialAllowedTabIds;
    this.privateWorkArea = workArea ?? null;

    await this.syncMuteStateForActiveSession();
    await this.syncBlockedTabIsolation();
    await this.persistSession();
    this.emitState();
    return this.session;
  }

  attachStream(payload: {
    streamId: string;
    publicTabId: number;
    allowedOrigin: string;
    tabSize?: TabViewportSize | null;
  }): void {
    this.pendingStreamPayload = payload;
    const delivered = this.broadcast({
      type: "STREAM_ID",
      streamId: payload.streamId,
      publicTabId: payload.publicTabId,
      allowedOrigin: payload.allowedOrigin,
      tabSize: payload.tabSize ?? null,
    });
    if (delivered) {
      this.pendingStreamPayload = null;
      this.privateWorkArea = null;
    }
  }

  handlePresentationReady(): void {
    this.emitState();
    if (this.pendingStreamPayload && isSessionActive(this.session)) {
      const payload = this.pendingStreamPayload;
      const delivered = this.broadcast({
        type: "STREAM_ID",
        streamId: payload.streamId,
        publicTabId: payload.publicTabId,
        allowedOrigin: payload.allowedOrigin,
        tabSize: payload.tabSize ?? null,
      });
      if (delivered === true) {
        this.pendingStreamPayload = null;
      }
    }
  }

  async handlePresentationStreamError(message: string): Promise<void> {
    await this.init();
    if (!isSessionActive(this.session)) {
      return;
    }
    await this.stopSession();
    this.session = setErrorState(message);
    this.emitState();
  }

  async stopSession(): Promise<SessionState> {
    await this.init();
    this.clearStabilizeTimer();
    this.pendingStreamPayload = null;

    const presentationWindowId = this.session.presentationWindowId;
    const backups = [...this.session.mutedBackups];
    const movedBackups = [...this.session.movedTabBackups];

    this.broadcast({ type: "STREAM_STOP" });

    const sortedMovedBackups = [...movedBackups].sort((a, b) => a.index - b.index);
    for (const entry of sortedMovedBackups) {
      await this.browser.moveTab(entry.tabId, entry.windowId, entry.index);
    }

    for (const entry of backups) {
      await this.browser.setTabMuted(entry.tabId, entry.wasMuted);
    }

    if (presentationWindowId !== null) {
      await this.browser.closeWindow(presentationWindowId);
    }

    this.session = createIdleSession();
    await this.persistSession();
    this.emitState();
    return this.session;
  }

  async toggleManualPause(): Promise<SessionState> {
    await this.init();
    const next = toggleManualPauseState(this.session);
    if (next === this.session) {
      return this.session;
    }
    this.clearStabilizeTimer();
    this.session = next;
    await this.persistSession();
    this.emitState();
    return this.session;
  }

  async focusPrivateWindow(): Promise<boolean> {
    await this.init();
    if (!isSessionActive(this.session) || this.session.privateWindowId === null) {
      return false;
    }
    return this.browser.focusWindow(this.session.privateWindowId);
  }

  async toggleSlot(slotNumber: number, tabId: number | null): Promise<PopupSnapshot> {
    await this.init();
    const normalizedSlot = Math.max(1, Math.min(MAX_SLOT_COUNT, Math.floor(slotNumber)));

    if (tabId !== null && this.session.publicTabId === tabId) {
      return this.getSnapshot();
    }

    const currentBlockedSlots = new Set(this.settings.blockedSlotNumbers);
    const currentlyBlocked =
      tabId !== null && this.session.blockedTabIds.includes(tabId)
        ? true
        : tabId !== null && this.session.allowedTabIds.includes(tabId)
          ? false
          : currentBlockedSlots.has(normalizedSlot) ||
            (tabId !== null &&
              this.settings.blockNewTabsByDefault &&
              this.session.publicTabId !== null);

    if (currentlyBlocked) {
      currentBlockedSlots.delete(normalizedSlot);
      if (tabId !== null) {
        this.session.blockedTabIds = this.session.blockedTabIds.filter((id) => id !== tabId);
        if (!this.session.allowedTabIds.includes(tabId)) {
          this.session.allowedTabIds = [...this.session.allowedTabIds, tabId];
        }
      }
    } else {
      currentBlockedSlots.add(normalizedSlot);
      if (tabId !== null) {
        this.session.allowedTabIds = this.session.allowedTabIds.filter((id) => id !== tabId);
        if (!this.session.blockedTabIds.includes(tabId)) {
          this.session.blockedTabIds = [...this.session.blockedTabIds, tabId];
        }
      }
    }

    this.settings = {
      ...this.settings,
      blockedSlotNumbers: normalizeSlotNumbers(Array.from(currentBlockedSlots)),
    };
    await saveSettings(this.browser.storage, this.settings);

    if (isSessionActive(this.session)) {
      if (currentlyBlocked && tabId !== null) {
        const backup = this.session.movedTabBackups.find((e) => e.tabId === tabId);
        if (backup) {
          await this.browser.moveTab(backup.tabId, backup.windowId, backup.index);
          this.session.movedTabBackups = this.session.movedTabBackups.filter(
            (e) => e.tabId !== tabId,
          );
        }
      }
      await this.syncMuteStateForActiveSession();
      if (!currentlyBlocked) {
        await this.syncBlockedTabIsolation();
      }
      await this.persistSession();
      this.emitState();
    }

    return this.getSnapshot();
  }

  async updateSettings(
    patch: Partial<Pick<ExtensionSettings, "autoMuteBlockedTabs" | "blockNewTabsByDefault">>,
  ): Promise<PopupSnapshot> {
    await this.init();
    this.settings = {
      ...this.settings,
      ...(typeof patch.autoMuteBlockedTabs === "boolean"
        ? { autoMuteBlockedTabs: patch.autoMuteBlockedTabs }
        : {}),
      ...(typeof patch.blockNewTabsByDefault === "boolean"
        ? { blockNewTabsByDefault: patch.blockNewTabsByDefault }
        : {}),
    };
    await saveSettings(this.browser.storage, this.settings);

    if (isSessionActive(this.session)) {
      if (!this.settings.autoMuteBlockedTabs) {
        await this.restoreAllMutes();
      } else {
        await this.syncMuteStateForActiveSession();
      }
      await this.persistSession();
      this.emitState();
    }

    return this.getSnapshot();
  }

  async handleTabCreated(tabId: number): Promise<void> {
    await this.init();
    if (!isSessionActive(this.session)) {
      return;
    }
    if (tabId === this.session.publicTabId || tabId === this.session.presentationTabId) {
      return;
    }
    if (this.settings.blockNewTabsByDefault && !this.session.blockedTabIds.includes(tabId)) {
      this.session.blockedTabIds = [...this.session.blockedTabIds, tabId];
    }
    await this.syncMuteStateForActiveSession();
    await this.syncBlockedTabIsolation();
    await this.persistSession();
    this.emitState();
  }

  async handleTabMetadataChanged(tabId: number): Promise<void> {
    await this.init();
    if (!isSessionActive(this.session) || tabId === this.session.presentationTabId) {
      return;
    }
    this.emitState();
  }

  async handleTabsStructureChanged(): Promise<void> {
    await this.init();
    if (!isSessionActive(this.session)) {
      return;
    }
    this.emitState();
  }

  async handleTabUrlChanged(tabId: number, url: string | undefined): Promise<void> {
    await this.init();
    if (!isSessionActive(this.session) || this.session.publicTabId !== tabId) {
      return;
    }
    if (!url) {
      return;
    }

    const previous = this.session;
    const next = transitionOnNavigation(
      previous,
      url,
      this.settings.stabilizeMs,
      this.browser.now(),
    );
    this.session = next;

    if (next.status === "stabilizing" && next.stabilizeUntil !== null) {
      this.scheduleStabilizeCheck(next.stabilizeUntil);
    } else if (next.status !== "stabilizing") {
      this.clearStabilizeTimer();
    }

    await this.persistSession();
    this.emitState();
  }

  async handleTabRemoved(tabId: number): Promise<void> {
    await this.init();
    if (!isSessionActive(this.session)) {
      return;
    }
    if (this.session.publicTabId === tabId) {
      this.clearStabilizeTimer();
      this.session = transitionOnPublicTabClosed(this.session);
      await this.persistSession();
      this.emitState();
      return;
    }

    this.session.mutedBackups = this.session.mutedBackups.filter((e) => e.tabId !== tabId);
    this.session.movedTabBackups = this.session.movedTabBackups.filter((e) => e.tabId !== tabId);
    this.session.allowedTabIds = this.session.allowedTabIds.filter((id) => id !== tabId);
    this.session.blockedTabIds = this.session.blockedTabIds.filter((id) => id !== tabId);
    await this.persistSession();
    this.emitState();
  }

  async handleWindowRemoved(windowId: number): Promise<void> {
    await this.init();
    if (this.session.presentationWindowId === windowId && isSessionActive(this.session)) {
      await this.stopSession();
      return;
    }
    if (this.session.privateWindowId === windowId && isSessionActive(this.session)) {
      this.session.privateWindowId = null;
      this.session.movedTabBackups = [];
      await this.persistSession();
      this.emitState();
    }
  }

  async completeStabilizationIfDue(): Promise<void> {
    await this.init();
    const next = transitionOnStabilizeComplete(this.session, this.browser.now());
    if (next === this.session) {
      return;
    }
    this.clearStabilizeTimer();
    this.session = next;
    await this.persistSession();
    this.emitState();
  }

  private async syncBlockedTabIsolation(): Promise<void> {
    if (!isSessionActive(this.session) || this.session.publicWindowId === null) {
      return;
    }
    const tabs = await this.browser.listTabsInWindow(this.session.publicWindowId);
    const allowedSet = new Set(this.session.allowedTabIds);
    const blockedSet = new Set(this.session.blockedTabIds);
    const backupMap = new Map(this.session.movedTabBackups.map((e) => [e.tabId, e]));
    const toMove: number[] = [];

    for (const tab of tabs) {
      if (tab.id === this.session.publicTabId) {
        continue;
      }
      if (this.session.presentationTabId !== null && tab.id === this.session.presentationTabId) {
        continue;
      }
      const slotNumber = tab.index + 1;
      const blocked = isTabBlocked({
        tabId: tab.id,
        slotNumber,
        publicTabId: this.session.publicTabId,
        settings: this.settings,
        allowedTabIds: allowedSet,
        blockedTabIds: blockedSet,
      });
      if (blocked) {
        if (!backupMap.has(tab.id)) {
          backupMap.set(tab.id, {
            tabId: tab.id,
            windowId: this.session.publicWindowId,
            index: tab.index,
          });
        }
        if (!this.session.blockedTabIds.includes(tab.id)) {
          this.session.blockedTabIds = [...this.session.blockedTabIds, tab.id];
        }
        this.session.allowedTabIds = this.session.allowedTabIds.filter((id) => id !== tab.id);
        toMove.push(tab.id);
      }
    }

    if (toMove.length === 0) {
      return;
    }

    if (this.session.privateWindowId === null) {
      const created = await this.browser.createPrivateWindow(
        toMove,
        computePrivateWindowBounds(this.privateWorkArea),
      );
      this.session.privateWindowId = created.windowId;
    } else {
      for (const tabId of toMove) {
        await this.browser.moveTab(tabId, this.session.privateWindowId, -1);
      }
    }

    this.session.movedTabBackups = Array.from(backupMap.values());
  }

  private async restoreAllMutes(): Promise<void> {
    const backups = [...this.session.mutedBackups];
    for (const entry of backups) {
      await this.browser.setTabMuted(entry.tabId, entry.wasMuted);
    }
    this.session.mutedBackups = [];
  }

  private async syncMuteStateForActiveSession(): Promise<void> {
    if (!isSessionActive(this.session) || this.session.publicWindowId === null) {
      return;
    }
    const publicTabs = await this.browser.listTabsInWindow(this.session.publicWindowId);
    const privateTabs =
      this.session.privateWindowId !== null &&
      this.session.privateWindowId !== this.session.publicWindowId
        ? await this.browser.listTabsInWindow(this.session.privateWindowId)
        : [];
    const seenIds = new Set(publicTabs.map((t) => t.id));
    const tabs = [...publicTabs, ...privateTabs.filter((t) => !seenIds.has(t.id))];
    const targetIds = new Set(
      computeMuteTargets({
        tabs,
        publicTabId: this.session.publicTabId,
        presentationTabId: this.session.presentationTabId,
        settings: this.settings,
        allowedTabIds: this.session.allowedTabIds,
        blockedTabIds: this.session.blockedTabIds,
      }),
    );

    const backupMap = new Map(this.session.mutedBackups.map((e) => [e.tabId, e]));

    for (const tab of tabs) {
      if (targetIds.has(tab.id)) {
        if (!backupMap.has(tab.id)) {
          backupMap.set(tab.id, { tabId: tab.id, wasMuted: Boolean(tab.muted) });
        }
        if (!tab.muted) {
          await this.browser.setTabMuted(tab.id, true);
        }
      } else if (backupMap.has(tab.id)) {
        const entry = backupMap.get(tab.id);
        if (entry) {
          await this.browser.setTabMuted(entry.tabId, entry.wasMuted);
          backupMap.delete(tab.id);
        }
      }
    }

    this.session.mutedBackups = Array.from(backupMap.values());
  }
}

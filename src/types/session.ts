export type ProtectionStatus =
  | "idle"
  | "locked"
  | "paused_manual"
  | "paused_origin_mismatch"
  | "paused_tab_closed"
  | "stabilizing"
  | "error";

export type AudioIsolationMode = "muted" | "unmuted" | "idle";

export interface ExtensionSettings {
  /** Mute blocked/non-public tabs while a sharing session is active. */
  autoMuteBlockedTabs: boolean;
  /** Treat every newly opened tab as blocked by default (fail-closed). */
  blockNewTabsByDefault: boolean;
  /** 1-based tab slot numbers explicitly marked as blocked by the user. */
  blockedSlotNumbers: number[];
  /** Total visible slot buttons configured in the popup (clamped to MAX_SLOT_COUNT). */
  totalSlots: number;
  /** Stabilization wait before resuming live video/audio after origin returns. */
  stabilizeMs: number;
}

export interface MuteBackupEntry {
  tabId: number;
  wasMuted: boolean;
}

export interface MovedTabBackupEntry {
  tabId: number;
  windowId: number;
  index: number;
}

export interface SessionState {
  status: ProtectionStatus;
  publicTabId: number | null;
  publicWindowId: number | null;
  presentationWindowId: number | null;
  presentationTabId: number | null;
  privateWindowId: number | null;
  allowedOrigin: string | null;
  currentOrigin: string | null;
  startedAt: number | null;
  stabilizeUntil: number | null;
  errorMessage: string | null;
  /** Original muted states saved only for tabs modified by AntiLeak. */
  mutedBackups: MuteBackupEntry[];
  /** Original window/index saved for blocked tabs moved into the private window. */
  movedTabBackups: MovedTabBackupEntry[];
  /** Tab IDs explicitly unblocked/allowed by the user during the active session. */
  allowedTabIds: number[];
  /** Tab IDs explicitly blocked by the user during the active session. */
  blockedTabIds: number[];
}

export interface TabSlotView {
  slotNumber: number;
  tabId: number | null;
  title: string | null;
  origin: string | null;
  role: "public" | "blocked" | "allowed";
  exists: boolean;
  isMuted: boolean;
}

export interface ActiveTabPreview {
  tabId: number | null;
  url: string | null;
  origin: string | null;
  capturable: boolean;
  reason: string | null;
}

export interface PopupSnapshot {
  session: SessionState;
  settings: ExtensionSettings;
  activeTab: ActiveTabPreview;
  slots: TabSlotView[];
  blockedCount: number;
  privateWindowTabCount: number;
  audioMode: AudioIsolationMode;
}

export interface TabViewportSize {
  width: number;
  height: number;
}

export interface PresentationWorkArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type RuntimeRequest =
  | { type: "GET_SNAPSHOT" }
  | {
      type: "START_SESSION";
      tabId: number;
      windowId: number;
      workArea?: PresentationWorkArea | null;
    }
  | {
      type: "ATTACH_STREAM";
      streamId: string;
      publicTabId: number;
      allowedOrigin: string;
      tabSize?: TabViewportSize | null;
    }
  | { type: "STOP_SESSION" }
  | { type: "TOGGLE_MANUAL_PAUSE" }
  | { type: "TOGGLE_SLOT"; slotNumber: number; tabId: number | null }
  | {
      type: "UPDATE_SETTINGS";
      patch: Partial<Pick<ExtensionSettings, "autoMuteBlockedTabs" | "blockNewTabsByDefault">>;
    }
  | { type: "PRESENTATION_READY" }
  | { type: "PRESENTATION_STREAM_ERROR"; message: string }
  | { type: "FOCUS_PRIVATE_WINDOW" };

export type RuntimeResponse<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

export type PresentationEvent =
  | {
      type: "STATE_UPDATE";
      session: SessionState;
      audioMode: AudioIsolationMode;
    }
  | {
      type: "STREAM_ID";
      streamId: string;
      publicTabId: number;
      allowedOrigin: string;
      tabSize?: TabViewportSize | null;
    }
  | { type: "STREAM_STOP" };

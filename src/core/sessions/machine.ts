import { DEFAULT_SLOT_COUNT, DEFAULT_STABILIZE_MS } from "../../constants/session";
import type { AudioIsolationMode, ExtensionSettings, SessionState } from "../../types/session";
import { isExactOriginMatch, parseExactOrigin } from "../protection/origin";

export function createDefaultSettings(): ExtensionSettings {
  return {
    autoMuteBlockedTabs: true,
    blockNewTabsByDefault: true,
    blockedSlotNumbers: [2, 3],
    totalSlots: DEFAULT_SLOT_COUNT,
    stabilizeMs: DEFAULT_STABILIZE_MS,
  };
}

export function createIdleSession(): SessionState {
  return {
    status: "idle",
    publicTabId: null,
    publicWindowId: null,
    presentationWindowId: null,
    presentationTabId: null,
    privateWindowId: null,
    allowedOrigin: null,
    currentOrigin: null,
    startedAt: null,
    stabilizeUntil: null,
    errorMessage: null,
    mutedBackups: [],
    movedTabBackups: [],
    allowedTabIds: [],
    blockedTabIds: [],
  };
}

export function isSessionActive(state: SessionState): boolean {
  return (
    state.status === "locked" ||
    state.status === "paused_manual" ||
    state.status === "paused_origin_mismatch" ||
    state.status === "paused_tab_closed" ||
    state.status === "stabilizing"
  );
}

export function deriveAudioMode(
  state: SessionState,
  settings: ExtensionSettings,
): AudioIsolationMode {
  if (!isSessionActive(state)) {
    return "idle";
  }
  return settings.autoMuteBlockedTabs ? "muted" : "unmuted";
}

export function startSessionState(input: {
  publicTabId: number;
  publicWindowId: number;
  presentationWindowId: number | null;
  presentationTabId: number | null;
  allowedOrigin: string;
  now: number;
}): SessionState {
  return {
    status: "locked",
    publicTabId: input.publicTabId,
    publicWindowId: input.publicWindowId,
    presentationWindowId: input.presentationWindowId,
    presentationTabId: input.presentationTabId,
    privateWindowId: null,
    allowedOrigin: input.allowedOrigin,
    currentOrigin: input.allowedOrigin,
    startedAt: input.now,
    stabilizeUntil: null,
    errorMessage: null,
    mutedBackups: [],
    movedTabBackups: [],
    allowedTabIds: [],
    blockedTabIds: [],
  };
}

export function setErrorState(message: string): SessionState {
  return {
    ...createIdleSession(),
    status: "error",
    errorMessage: message,
  };
}

/**
 * Evaluates navigation on the locked public tab using exact-origin matching
 * and stabilization hysteresis before auto-resuming.
 */
export function transitionOnNavigation(
  state: SessionState,
  newUrl: string | null | undefined,
  stabilizeMs: number,
  now: number,
): SessionState {
  if (!isSessionActive(state) || state.status === "paused_tab_closed") {
    return state;
  }

  const nextOrigin = parseExactOrigin(newUrl);
  const matches = isExactOriginMatch(state.allowedOrigin, newUrl);

  if (!matches) {
    return {
      ...state,
      status: state.status === "paused_manual" ? "paused_manual" : "paused_origin_mismatch",
      currentOrigin: nextOrigin,
      stabilizeUntil: null,
    };
  }

  if (state.status === "paused_manual") {
    return {
      ...state,
      currentOrigin: state.allowedOrigin,
      stabilizeUntil: null,
    };
  }

  if (state.status === "locked") {
    return {
      ...state,
      currentOrigin: state.allowedOrigin,
      stabilizeUntil: null,
    };
  }

  if (state.status === "paused_origin_mismatch") {
    return {
      ...state,
      status: "stabilizing",
      currentOrigin: state.allowedOrigin,
      stabilizeUntil: now + Math.max(0, stabilizeMs),
    };
  }

  return state;
}

export function transitionOnStabilizeComplete(state: SessionState, now: number): SessionState {
  if (state.status !== "stabilizing" || state.stabilizeUntil === null) {
    return state;
  }
  if (now < state.stabilizeUntil) {
    return state;
  }
  return {
    ...state,
    status: "locked",
    currentOrigin: state.allowedOrigin,
    stabilizeUntil: null,
  };
}

export function transitionOnPublicTabClosed(state: SessionState): SessionState {
  if (!isSessionActive(state)) {
    return state;
  }
  return {
    ...state,
    status: "paused_tab_closed",
    stabilizeUntil: null,
  };
}

export function toggleManualPauseState(state: SessionState): SessionState {
  if (!isSessionActive(state)) {
    return state;
  }
  if (state.status === "locked" || state.status === "stabilizing") {
    return {
      ...state,
      status: "paused_manual",
      stabilizeUntil: null,
    };
  }
  if (state.status === "paused_manual" && state.currentOrigin === state.allowedOrigin) {
    return {
      ...state,
      status: "locked",
      stabilizeUntil: null,
    };
  }
  return state;
}

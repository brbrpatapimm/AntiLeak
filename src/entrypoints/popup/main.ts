import { isSessionActive } from "../../core/sessions/machine";
import type {
  PopupSnapshot,
  RuntimeRequest,
  RuntimeResponse,
  SessionState,
} from "../../types/session";

const statusDot = requireEl<HTMLSpanElement>("statusDot");
const statusTimer = requireEl<HTMLSpanElement>("statusTimer");
const audioBars = requireEl<HTMLSpanElement>("audioBars");
const originText = requireEl<HTMLSpanElement>("originText");
const originTag = requireEl<HTMLSpanElement>("originTag");
const statusNote = requireEl<HTMLParagraphElement>("statusNote");
const recoveryTrack = requireEl<HTMLDivElement>("recoveryTrack");
const recoveryFill = requireEl<HTMLDivElement>("recoveryFill");
const audioStat = requireEl<HTMLDivElement>("audioStat");
const newTabStat = requireEl<HTMLDivElement>("newTabStat");
const slotSummary = requireEl<HTMLSpanElement>("slotSummary");
const slotGrid = requireEl<HTMLDivElement>("slotGrid");
const autoMuteSwitch = requireEl<HTMLButtonElement>("autoMuteSwitch");
const blockNewSwitch = requireEl<HTMLButtonElement>("blockNewSwitch");
const pauseBtn = requireEl<HTMLButtonElement>("pauseBtn");
const primaryBtn = requireEl<HTMLButtonElement>("primaryBtn");

let latestSnapshot: PopupSnapshot | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;

function requireEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing popup element #${id}`);
  }
  return el as T;
}

async function sendRequest<T>(request: RuntimeRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(request)) as RuntimeResponse<T>;
  if (!response?.ok) {
    throw new Error(response?.error ?? "Background request failed.");
  }
  return response.data;
}

function formatDuration(startedAt: number | null): string {
  if (startedAt === null) {
    return "00:00";
  }
  const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function showNote(text: string | null, tone: "normal" | "error" = "normal"): void {
  if (!text) {
    statusNote.hidden = true;
    statusNote.textContent = "";
    statusNote.dataset.tone = "normal";
    return;
  }
  statusNote.hidden = false;
  statusNote.textContent = text;
  statusNote.dataset.tone = tone;
}

function updateLiveTimers(): void {
  if (!latestSnapshot) {
    return;
  }
  const { session, settings } = latestSnapshot;
  if (isSessionActive(session)) {
    statusTimer.textContent = formatDuration(session.startedAt);
  }

  if (session.status === "stabilizing" && session.stabilizeUntil !== null) {
    const remaining = Math.max(0, session.stabilizeUntil - Date.now());
    const pct = Math.min(
      100,
      Math.max(0, ((settings.stabilizeMs - remaining) / settings.stabilizeMs) * 100),
    );
    recoveryTrack.hidden = false;
    recoveryFill.style.width = `${pct}%`;
    const leftSec = Math.max(1, Math.ceil(remaining / 1000));
    showNote(`Origin matched. Resuming in ${leftSec}s.`);
    if (remaining === 0) {
      void refresh();
    }
  } else {
    recoveryTrack.hidden = true;
    recoveryFill.style.width = "0%";
  }
}

function ensureTicker(active: boolean): void {
  if (active && tickTimer === null) {
    tickTimer = setInterval(updateLiveTimers, 150);
  } else if (!active && tickTimer !== null) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
}

function renderSlots(snapshot: PopupSnapshot): void {
  slotGrid.replaceChildren();
  for (const slot of snapshot.slots) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sl";
    btn.textContent = String(slot.slotNumber);

    if (slot.role === "public") {
      btn.classList.add("is-public");
      btn.title = slot.origin
        ? `Tab ${slot.slotNumber} — Public (${slot.origin})`
        : `Tab ${slot.slotNumber} — Public (locked)`;
      btn.setAttribute("aria-pressed", "true");
      btn.disabled = true;
    } else if (slot.role === "blocked") {
      btn.classList.add("is-blocked");
      btn.title = slot.title
        ? `Tab ${slot.slotNumber} — Blocked (${slot.title})`
        : `Tab ${slot.slotNumber} — Blocked slot`;
      btn.setAttribute("aria-pressed", "true");
      btn.addEventListener("click", () => {
        void sendRequest<PopupSnapshot>({
          type: "TOGGLE_SLOT",
          slotNumber: slot.slotNumber,
          tabId: slot.tabId,
        }).then(render);
      });
    } else {
      btn.title = slot.title
        ? `Tab ${slot.slotNumber} — Allowed (${slot.title})`
        : `Tab ${slot.slotNumber} — Allowed slot (click to block)`;
      btn.setAttribute("aria-pressed", "false");
      btn.addEventListener("click", () => {
        void sendRequest<PopupSnapshot>({
          type: "TOGGLE_SLOT",
          slotNumber: slot.slotNumber,
          tabId: slot.tabId,
        }).then(render);
      });
    }

    slotGrid.appendChild(btn);
  }

  const publicCount = snapshot.slots.filter((s) => s.role === "public").length;
  slotSummary.textContent = `${publicCount} public · ${snapshot.blockedCount} blocked`;
}

function render(snapshot: PopupSnapshot): void {
  latestSnapshot = snapshot;
  const { session, settings, activeTab } = snapshot;
  const active = isSessionActive(session);

  autoMuteSwitch.setAttribute("aria-checked", String(settings.autoMuteBlockedTabs));
  blockNewSwitch.setAttribute("aria-checked", String(settings.blockNewTabsByDefault));

  audioStat.textContent = settings.autoMuteBlockedTabs ? "Muted" : "Unmuted";
  newTabStat.textContent = settings.blockNewTabsByDefault ? "Fail-closed" : "Allowed";

  renderSlots(snapshot);
  ensureTicker(active);

  audioBars.classList.toggle("is-active", session.status === "locked");
  pauseBtn.hidden = !active;
  primaryBtn.disabled = false;

  if (!active) {
    if (session.status === "error" || !activeTab.capturable) {
      statusDot.dataset.tone = "error";
      statusTimer.hidden = false;
      statusTimer.textContent = "Blocked";
      originText.textContent = activeTab.url ?? "Unsupported tab";
      originTag.hidden = false;
      originTag.textContent = "Blocked";
      originTag.dataset.tone = "error";
      showNote(session.errorMessage ?? activeTab.reason, "error");
      primaryBtn.textContent = "Start";
      primaryBtn.disabled = !activeTab.capturable;
      return;
    }

    statusDot.dataset.tone = "idle";
    statusTimer.hidden = true;
    statusTimer.textContent = "";
    originText.textContent = activeTab.origin ?? "No active tab";
    originTag.hidden = true;
    originTag.textContent = "";
    originTag.dataset.tone = "idle";
    showNote(null);
    primaryBtn.textContent = "Start";
    return;
  }

  statusTimer.hidden = false;
  originTag.hidden = false;
  statusTimer.textContent = formatDuration(session.startedAt);
  primaryBtn.textContent = "Stop";

  switch (session.status) {
    case "locked":
      statusDot.dataset.tone = "live";
      originText.textContent = session.allowedOrigin ?? "Locked tab";
      originTag.textContent = "Locked";
      originTag.dataset.tone = "live";
      pauseBtn.textContent = "Pause";
      showNote(
        settings.autoMuteBlockedTabs
          ? "Blocked tabs stay muted during this session."
          : "Other tab audio is not muted.",
      );
      break;
    case "paused_manual":
      statusDot.dataset.tone = "paused";
      originText.textContent = session.allowedOrigin ?? "Paused";
      originTag.textContent = "Paused";
      originTag.dataset.tone = "paused";
      pauseBtn.textContent = "Resume";
      showNote("Sharing paused manually. Presentation audio is muted.");
      break;
    case "paused_origin_mismatch":
      statusDot.dataset.tone = "paused";
      originText.textContent = session.currentOrigin ?? "Different origin";
      originTag.textContent = "Paused";
      originTag.dataset.tone = "paused";
      pauseBtn.textContent = "Resume";
      showNote("Tab left the allowed origin. Output and audio are paused.");
      break;
    case "paused_tab_closed":
      statusDot.dataset.tone = "paused";
      originText.textContent = session.allowedOrigin ?? "Closed tab";
      originTag.textContent = "Closed";
      originTag.dataset.tone = "paused";
      pauseBtn.hidden = true;
      showNote("Public tab was closed. Output stays hidden until stopped.");
      break;
    case "stabilizing":
      statusDot.dataset.tone = "paused";
      originText.textContent = session.allowedOrigin ?? "Restoring";
      originTag.textContent = "Restoring";
      originTag.dataset.tone = "paused";
      pauseBtn.textContent = "Pause";
      updateLiveTimers();
      break;
  }
}

async function refresh(): Promise<void> {
  try {
    const snapshot = await sendRequest<PopupSnapshot>({ type: "GET_SNAPSHOT" });
    render(snapshot);
  } catch (err) {
    showNote(err instanceof Error ? err.message : "Could not read extension state.", "error");
  }
}

async function startCaptureFromPopup(): Promise<void> {
  primaryBtn.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab || typeof tab.id !== "number" || typeof tab.windowId !== "number") {
      throw new Error("No active browser tab found.");
    }

    const screenInfo = window.screen as Screen & { availLeft?: number; availTop?: number };
    const workArea =
      window.screen.availWidth > 0 && window.screen.availHeight > 0
        ? {
            left: typeof screenInfo.availLeft === "number" ? screenInfo.availLeft : 0,
            top: typeof screenInfo.availTop === "number" ? screenInfo.availTop : 0,
            width: window.screen.availWidth,
            height: window.screen.availHeight,
          }
        : null;

    const session = await sendRequest<SessionState>({
      type: "START_SESSION",
      tabId: tab.id,
      windowId: tab.windowId,
      workArea,
    });

    const targetTabId = tab.id;
    const consumerTabId = session.presentationTabId;
    if (session.status !== "locked" || consumerTabId === null || !session.allowedOrigin) {
      await refresh();
      return;
    }

    const streamId = await new Promise<string>((resolve, reject) => {
      chrome.tabCapture.getMediaStreamId(
        {
          targetTabId,
          consumerTabId,
        },
        (id) => {
          const lastError = chrome.runtime.lastError;
          if (lastError || !id) {
            reject(new Error(lastError?.message ?? "Tab capture permission was denied."));
            return;
          }
          resolve(id);
        },
      );
    });

    const tabSize =
      typeof tab.width === "number" &&
      tab.width > 0 &&
      typeof tab.height === "number" &&
      tab.height > 0
        ? { width: tab.width, height: tab.height }
        : null;

    await sendRequest({
      type: "ATTACH_STREAM",
      streamId,
      publicTabId: tab.id,
      allowedOrigin: session.allowedOrigin,
      tabSize,
    });

    await refresh();
  } catch (err) {
    showNote(err instanceof Error ? err.message : "Failed to start session.", "error");
    primaryBtn.disabled = false;
  }
}

primaryBtn.addEventListener("click", () => {
  if (latestSnapshot && isSessionActive(latestSnapshot.session)) {
    void sendRequest({ type: "STOP_SESSION" }).then(refresh);
    return;
  }
  void startCaptureFromPopup();
});

pauseBtn.addEventListener("click", () => {
  void sendRequest({ type: "TOGGLE_MANUAL_PAUSE" }).then(refresh);
});

autoMuteSwitch.addEventListener("click", () => {
  if (!latestSnapshot) {
    return;
  }
  void sendRequest<PopupSnapshot>({
    type: "UPDATE_SETTINGS",
    patch: { autoMuteBlockedTabs: !latestSnapshot.settings.autoMuteBlockedTabs },
  }).then(render);
});

blockNewSwitch.addEventListener("click", () => {
  if (!latestSnapshot) {
    return;
  }
  void sendRequest<PopupSnapshot>({
    type: "UPDATE_SETTINGS",
    patch: { blockNewTabsByDefault: !latestSnapshot.settings.blockNewTabsByDefault },
  }).then(render);
});

let refreshTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleRefresh(): void {
  if (refreshTimer !== null) {
    return;
  }
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    void refresh();
  }, 60);
}

if (typeof chrome !== "undefined" && chrome.tabs) {
  chrome.tabs.onCreated.addListener(scheduleRefresh);
  chrome.tabs.onRemoved.addListener(scheduleRefresh);
  chrome.tabs.onMoved.addListener(scheduleRefresh);
  chrome.tabs.onAttached.addListener(scheduleRefresh);
  chrome.tabs.onDetached.addListener(scheduleRefresh);
  chrome.tabs.onActivated.addListener(scheduleRefresh);
  chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
    if (
      changeInfo.url !== undefined ||
      changeInfo.title !== undefined ||
      changeInfo.mutedInfo !== undefined
    ) {
      scheduleRefresh();
    }
  });
}

void refresh();

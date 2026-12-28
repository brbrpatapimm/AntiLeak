import { STORAGE_KEYS } from "../../constants/session";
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
const privateWindowCard = requireEl<HTMLDivElement>("privateWindowCard");
const privateWindowMeta = requireEl<HTMLDivElement>("privateWindowMeta");
const focusPrivateBtn = requireEl<HTMLButtonElement>("focusPrivateBtn");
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
  const active = isSessionActive(snapshot.session);
  for (const slot of snapshot.slots) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sl";
    const isCurrent = !active && slot.tabId !== null && slot.tabId === snapshot.activeTab.tabId;
    const currentSuffix = isCurrent ? " · current tab" : "";
    if (isCurrent) {
      btn.classList.add("is-current");
    }
    const numEl = document.createElement("span");
    numEl.className = "sl-num";
    numEl.textContent = String(slot.slotNumber);
    const roleEl = document.createElement("span");
    roleEl.className = "sl-role";
    roleEl.textContent =
      slot.role === "public"
        ? "Public"
        : slot.role === "blocked"
          ? "Blocked"
          : isCurrent
            ? "Current"
            : "Open";
    btn.append(numEl, roleEl);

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
        ? `Tab ${slot.slotNumber} — Blocked (${slot.title})${currentSuffix}`
        : `Tab ${slot.slotNumber} — Blocked slot${currentSuffix}`;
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
        ? `Tab ${slot.slotNumber} — Allowed (${slot.title})${currentSuffix}`
        : `Tab ${slot.slotNumber} — Allowed slot (click to block)${currentSuffix}`;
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
    privateWindowCard.hidden = true;
    focusPrivateBtn.hidden = true;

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
    const activeBlockedSlot = snapshot.slots.find(
      (slot) => slot.tabId !== null && slot.tabId === activeTab.tabId && slot.role === "blocked",
    );
    showNote(
      activeBlockedSlot
        ? `Tab ${activeBlockedSlot.slotNumber} is marked blocked. Start shares your active tab as public.`
        : null,
    );
    primaryBtn.textContent = "Start";
    return;
  }

  privateWindowCard.hidden = false;
  if (session.privateWindowId !== null && snapshot.privateWindowTabCount > 0) {
    const count = snapshot.privateWindowTabCount;
    const tabLabel = count === 1 ? "1 tab" : `${count} tabs`;
    const audioLabel = settings.autoMuteBlockedTabs ? "muted" : "unmuted";
    privateWindowMeta.textContent = `${tabLabel} · ${audioLabel} · #${session.privateWindowId}`;
    const blockedTitles = snapshot.slots
      .filter((slot) => slot.role === "blocked" && slot.title)
      .map((slot) => slot.title)
      .join(", ");
    privateWindowCard.title = blockedTitles
      ? `Second window #${session.privateWindowId}: ${blockedTitles}`
      : `Second window #${session.privateWindowId}`;
    focusPrivateBtn.hidden = false;
  } else {
    privateWindowMeta.textContent = "No blocked tabs moved";
    privateWindowCard.title = "";
    focusPrivateBtn.hidden = true;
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
          ? "Share this browser window. Blocked tabs stay open in your second window (muted)."
          : "Share this browser window. Blocked tabs stay open in your second window.",
      );
      break;
    case "paused_manual":
      statusDot.dataset.tone = "paused";
      originText.textContent = session.allowedOrigin ?? "Paused";
      originTag.textContent = "Paused";
      originTag.dataset.tone = "paused";
      pauseBtn.textContent = "Resume";
      showNote("Session paused. Blocked tabs remain isolated.");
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

    const screenWithAvail = window.screen as Screen & { availLeft?: number; availTop?: number };
    const workArea = {
      left: Number.isFinite(screenWithAvail.availLeft) ? (screenWithAvail.availLeft ?? 0) : 0,
      top: Number.isFinite(screenWithAvail.availTop) ? (screenWithAvail.availTop ?? 0) : 0,
      width: window.screen.availWidth || window.screen.width || 1280,
      height: window.screen.availHeight || window.screen.height || 720,
    };

    await sendRequest<SessionState>({
      type: "START_SESSION",
      tabId: tab.id,
      windowId: tab.windowId,
      workArea,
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

focusPrivateBtn.addEventListener("click", () => {
  void sendRequest<boolean>({ type: "FOCUS_PRIVATE_WINDOW" })
    .then((focused) => {
      if (!focused) {
        showNote("Second window is no longer open.", "error");
        void refresh();
      }
    })
    .catch((err: unknown) => {
      showNote(err instanceof Error ? err.message : "Could not focus second window.", "error");
    });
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

if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (
      areaName === "local" &&
      (STORAGE_KEYS.SESSION in changes || STORAGE_KEYS.SETTINGS in changes)
    ) {
      scheduleRefresh();
    }
  });
}

void refresh();

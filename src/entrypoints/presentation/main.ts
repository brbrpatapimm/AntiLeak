import { RUNTIME_PORT_NAME } from "../../constants/session";
import { computeTabVideoBounds } from "../../core/tabs/capture";
import type {
  PresentationEvent,
  PresentationTabItem,
  SessionState,
  TabViewportSize,
} from "../../types/session";

const tabBar = document.getElementById("tabBar") as HTMLElement;
const streamVideo = document.getElementById("streamVideo") as HTMLVideoElement;
const safeScreen = document.getElementById("safeScreen") as HTMLElement;
const safeIcon = document.getElementById("safeIcon") as unknown as SVGElement;
const safeTitle = document.getElementById("safeTitle") as HTMLHeadingElement;
const safeSub = document.getElementById("safeSub") as HTMLParagraphElement;
const safeTrack = document.getElementById("safeTrack") as HTMLDivElement;
const safeFill = document.getElementById("safeFill") as HTMLDivElement;

let activeStream: MediaStream | null = null;
let currentSession: SessionState | null = null;
let stabilizeTimer: ReturnType<typeof setInterval> | null = null;

function renderTabBar(tabs: PresentationTabItem[], session: SessionState): void {
  const showBar = session.status !== "idle" && session.status !== "error" && tabs.length > 0;
  tabBar.hidden = !showBar;
  tabBar.textContent = "";

  if (!showBar) {
    return;
  }

  for (const tab of tabs) {
    const item = document.createElement("div");
    item.className = tab.isPublic ? "tab-item is-public" : "tab-item";
    item.setAttribute("role", "tab");
    item.setAttribute("aria-selected", tab.isPublic ? "true" : "false");
    item.title = tab.title;

    const dot = document.createElement("span");
    dot.className = "tab-dot";
    dot.setAttribute("aria-hidden", "true");

    const label = document.createElement("span");
    label.className = "tab-label";
    label.textContent = tab.title;

    item.append(dot, label);
    tabBar.appendChild(item);
  }
}

function stopStream(): void {
  if (activeStream) {
    for (const track of activeStream.getTracks()) {
      track.stop();
    }
    activeStream = null;
  }
  streamVideo.srcObject = null;
  streamVideo.muted = true;
}

function clearStabilizeTimer(): void {
  if (stabilizeTimer !== null) {
    clearInterval(stabilizeTimer);
    stabilizeTimer = null;
  }
}

function setLiveVisible(visible: boolean): void {
  const showVideo = visible && activeStream !== null;
  streamVideo.classList.toggle("is-visible", showVideo);
  streamVideo.muted = !showVideo;
  safeScreen.classList.toggle("is-hidden", showVideo);

  for (const track of activeStream?.getAudioTracks() ?? []) {
    track.enabled = showVideo;
  }
  for (const track of activeStream?.getVideoTracks() ?? []) {
    track.enabled = showVideo;
  }
}

function renderSession(session: SessionState): void {
  currentSession = session;
  clearStabilizeTimer();
  safeTrack.hidden = true;
  safeFill.style.width = "0%";
  safeIcon.style.display = "block";

  if (session.status === "locked") {
    if (activeStream) {
      setLiveVisible(true);
      return;
    }
    setLiveVisible(false);
    safeIcon.style.display = "none";
    safeTitle.textContent = "Connecting stream";
    safeSub.textContent = "Waiting for tab capture";
    return;
  }

  setLiveVisible(false);

  switch (session.status) {
    case "idle":
      safeIcon.style.display = "none";
      safeTitle.textContent = "Not active";
      safeSub.textContent = "Start a session from the AntiLeak popup";
      break;
    case "error":
      safeIcon.style.display = "none";
      safeTitle.textContent = "Session blocked";
      safeSub.textContent = session.errorMessage ?? "Unable to capture this tab";
      break;
    case "paused_manual":
      safeTitle.textContent = "Paused";
      safeSub.textContent = "Audio muted manually";
      break;
    case "paused_origin_mismatch":
      safeTitle.textContent = "Paused";
      safeSub.textContent = "Tab left allowed origin";
      break;
    case "paused_tab_closed":
      safeTitle.textContent = "Paused";
      safeSub.textContent = "Public tab closed";
      break;
    case "stabilizing": {
      safeTitle.textContent = "Paused";
      safeTrack.hidden = false;
      const target = session.stabilizeUntil ?? Date.now();
      const total = Math.max(1000, target - Date.now());
      const tick = () => {
        const remaining = Math.max(0, target - Date.now());
        const pct = Math.min(100, Math.max(0, ((total - remaining) / total) * 100));
        safeFill.style.width = `${pct}%`;
        const left = Math.max(1, Math.ceil(remaining / 1000));
        safeSub.textContent = `Resuming in ${left}s`;
        if (remaining === 0) {
          clearStabilizeTimer();
        }
      };
      tick();
      stabilizeTimer = setInterval(tick, 100);
      break;
    }
  }
}

async function attachStreamById(streamId: string, tabSize?: TabViewportSize | null): Promise<void> {
  stopStream();

  const bounds = computeTabVideoBounds({
    tabSize: tabSize ?? null,
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
    devicePixelRatio: window.devicePixelRatio || 1,
  });

  const constraints = {
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: streamId,
      },
    },
    video: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: streamId,
        minWidth: bounds.minWidth,
        minHeight: bounds.minHeight,
        maxWidth: bounds.maxWidth,
        maxHeight: bounds.maxHeight,
      },
    },
  } as unknown as MediaStreamConstraints;

  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    activeStream = stream;
    streamVideo.srcObject = stream;
    await streamVideo.play().catch(() => {
      // Autoplay policies may defer until window focus on some Chromium builds.
    });
    if (currentSession) {
      renderSession(currentSession);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to capture tab stream.";
    await chrome.runtime.sendMessage({
      type: "PRESENTATION_STREAM_ERROR",
      message,
    });
  }
}

const port = chrome.runtime.connect({ name: RUNTIME_PORT_NAME });
port.onMessage.addListener((event: PresentationEvent) => {
  switch (event.type) {
    case "STATE_UPDATE":
      renderTabBar(event.visibleTabs, event.session);
      renderSession(event.session);
      break;
    case "STREAM_ID":
      void attachStreamById(event.streamId, event.tabSize);
      break;
    case "STREAM_STOP":
      stopStream();
      setLiveVisible(false);
      tabBar.hidden = true;
      tabBar.textContent = "";
      break;
  }
});

window.addEventListener("beforeunload", () => {
  stopStream();
  clearStabilizeTimer();
});

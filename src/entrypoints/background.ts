import { createChromeBrowserAdapter } from "../adapters/browser/chrome";
import { RUNTIME_PORT_NAME } from "../constants/session";
import { SessionController } from "../services/sessionController";
import type { PresentationEvent, RuntimeRequest, RuntimeResponse } from "../types/session";

export default defineBackground(() => {
  const presentationPorts = new Set<chrome.runtime.Port>();

  const broadcast = (event: PresentationEvent): boolean => {
    let sent = 0;
    for (const port of presentationPorts) {
      try {
        port.postMessage(event);
        sent += 1;
      } catch {
        presentationPorts.delete(port);
      }
    }
    return sent > 0;
  };

  const controller = new SessionController(createChromeBrowserAdapter(), broadcast);
  void controller.init();

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== RUNTIME_PORT_NAME) {
      return;
    }
    presentationPorts.add(port);
    port.onDisconnect.addListener(() => {
      presentationPorts.delete(port);
    });
    controller.handlePresentationReady();
  });

  chrome.tabs.onCreated.addListener((tab) => {
    if (typeof tab.id === "number") {
      void controller.handleTabCreated(tab.id);
    }
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (typeof changeInfo.url === "string") {
      void controller.handleTabUrlChanged(tabId, changeInfo.url);
    } else if (typeof changeInfo.title === "string" || changeInfo.status === "complete") {
      void controller.handleTabMetadataChanged(tabId);
    }
  });

  chrome.tabs.onMoved.addListener(() => {
    void controller.handleTabsStructureChanged();
  });

  chrome.tabs.onAttached.addListener(() => {
    void controller.handleTabsStructureChanged();
  });

  chrome.tabs.onDetached.addListener(() => {
    void controller.handleTabsStructureChanged();
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    void controller.handleTabRemoved(tabId);
  });

  chrome.windows.onRemoved.addListener((windowId) => {
    void controller.handleWindowRemoved(windowId);
  });

  chrome.webNavigation.onCommitted.addListener((details) => {
    if (details.frameId === 0) {
      void controller.handleTabUrlChanged(details.tabId, details.url);
    }
  });

  chrome.runtime.onMessage.addListener(
    (
      message: RuntimeRequest,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response: RuntimeResponse) => void,
    ) => {
      const run = async (): Promise<RuntimeResponse> => {
        switch (message.type) {
          case "GET_SNAPSHOT":
            return { ok: true, data: await controller.getSnapshot() };
          case "START_SESSION":
            return {
              ok: true,
              data: await controller.startSession(
                message.tabId,
                message.windowId,
                message.workArea ?? null,
              ),
            };
          case "ATTACH_STREAM":
            controller.attachStream({
              streamId: message.streamId,
              publicTabId: message.publicTabId,
              allowedOrigin: message.allowedOrigin,
              tabSize: message.tabSize ?? null,
            });
            return { ok: true, data: null };
          case "STOP_SESSION":
            return { ok: true, data: await controller.stopSession() };
          case "TOGGLE_MANUAL_PAUSE":
            return { ok: true, data: await controller.toggleManualPause() };
          case "TOGGLE_SLOT":
            return {
              ok: true,
              data: await controller.toggleSlot(message.slotNumber, message.tabId),
            };
          case "UPDATE_SETTINGS":
            return { ok: true, data: await controller.updateSettings(message.patch) };
          case "PRESENTATION_READY":
            controller.handlePresentationReady();
            return { ok: true, data: null };
          case "PRESENTATION_STREAM_ERROR":
            await controller.handlePresentationStreamError(message.message);
            return { ok: true, data: null };
          case "FOCUS_PRIVATE_WINDOW":
            return { ok: true, data: await controller.focusPrivateWindow() };
        }
      };

      void run()
        .then(sendResponse)
        .catch((err: unknown) => {
          const error = err instanceof Error ? err.message : "Unexpected extension error.";
          sendResponse({ ok: false, error });
        });

      return true;
    },
  );
});

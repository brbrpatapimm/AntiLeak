import { STORAGE_KEYS } from "../../constants/session";
import type { ExtensionSettings, SessionState } from "../../types/session";
import { createDefaultSettings, createIdleSession } from "../sessions/machine";
import { normalizeSlotNumbers } from "../tabs/slots";

export interface StorageBackend {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
}

export async function loadSettings(storage: StorageBackend): Promise<ExtensionSettings> {
  const saved = await storage.get<Partial<ExtensionSettings>>(STORAGE_KEYS.SETTINGS);
  const defaults = createDefaultSettings();
  if (!saved) {
    return defaults;
  }
  return {
    autoMuteBlockedTabs:
      typeof saved.autoMuteBlockedTabs === "boolean"
        ? saved.autoMuteBlockedTabs
        : defaults.autoMuteBlockedTabs,
    blockNewTabsByDefault:
      typeof saved.blockNewTabsByDefault === "boolean"
        ? saved.blockNewTabsByDefault
        : defaults.blockNewTabsByDefault,
    blockedSlotNumbers: Array.isArray(saved.blockedSlotNumbers)
      ? normalizeSlotNumbers(saved.blockedSlotNumbers)
      : defaults.blockedSlotNumbers,
    totalSlots:
      typeof saved.totalSlots === "number" && saved.totalSlots >= 1
        ? Math.min(12, Math.floor(saved.totalSlots))
        : defaults.totalSlots,
    stabilizeMs:
      typeof saved.stabilizeMs === "number" && saved.stabilizeMs >= 0
        ? Math.floor(saved.stabilizeMs)
        : defaults.stabilizeMs,
  };
}

export async function saveSettings(
  storage: StorageBackend,
  settings: ExtensionSettings,
): Promise<void> {
  await storage.set(STORAGE_KEYS.SETTINGS, settings);
}

export async function loadSession(storage: StorageBackend): Promise<SessionState> {
  const saved = await storage.get<SessionState>(STORAGE_KEYS.SESSION);
  if (!saved || typeof saved.status !== "string") {
    return createIdleSession();
  }
  return {
    ...createIdleSession(),
    ...saved,
    mutedBackups: Array.isArray(saved.mutedBackups) ? saved.mutedBackups : [],
    allowedTabIds: Array.isArray(saved.allowedTabIds) ? saved.allowedTabIds : [],
    blockedTabIds: Array.isArray(saved.blockedTabIds) ? saved.blockedTabIds : [],
  };
}

export async function saveSession(storage: StorageBackend, session: SessionState): Promise<void> {
  await storage.set(STORAGE_KEYS.SESSION, session);
}

export async function clearSession(storage: StorageBackend): Promise<void> {
  await storage.remove(STORAGE_KEYS.SESSION);
}

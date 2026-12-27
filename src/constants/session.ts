export const STORAGE_KEYS = {
  SESSION: "antileak.session.v1",
  SETTINGS: "antileak.settings.v1",
} as const;

export const DEFAULT_STABILIZE_MS = 3000;
export const MAX_SLOT_COUNT = 12;
export const DEFAULT_SLOT_COUNT = 4;

export const PRESENTATION_WINDOW_BOUNDS = {
  width: 1280,
  height: 760,
} as const;

export const RUNTIME_PORT_NAME = "antileak-presentation";

export const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);

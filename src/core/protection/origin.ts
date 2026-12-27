import { ALLOWED_PROTOCOLS } from "../../constants/session";

export interface CapturableCheck {
  capturable: boolean;
  origin: string | null;
  reason: string | null;
}

/**
 * Extracts exact origin (protocol + host + optional non-default port).
 * Returns null for invalid or non-standard URLs.
 */
export function parseExactOrigin(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || rawUrl.trim().length === 0) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
      return null;
    }
    if (parsed.origin === "null") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Checks whether a tab URL can safely be captured via chrome.tabCapture.
 */
export function evaluateCapturableUrl(rawUrl: string | null | undefined): CapturableCheck {
  if (!rawUrl || rawUrl.trim().length === 0) {
    return {
      capturable: false,
      origin: null,
      reason: "Active tab has no readable URL.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      capturable: false,
      origin: null,
      reason: "Active tab URL is invalid.",
    };
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return {
      capturable: false,
      origin: null,
      reason: "Internal and extension pages cannot be captured.",
    };
  }

  if (parsed.origin === "null") {
    return {
      capturable: false,
      origin: null,
      reason: "Opaque origins cannot be locked safely.",
    };
  }

  return {
    capturable: true,
    origin: parsed.origin,
    reason: null,
  };
}

/**
 * Strict exact-origin comparison (scheme + hostname + port).
 */
export function isExactOriginMatch(
  allowedOrigin: string | null,
  candidateUrl: string | null | undefined,
): boolean {
  if (!allowedOrigin) {
    return false;
  }
  const candidateOrigin = parseExactOrigin(candidateUrl);
  if (!candidateOrigin) {
    return false;
  }
  return candidateOrigin === allowedOrigin;
}

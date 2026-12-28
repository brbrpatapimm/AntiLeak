import { PRESENTATION_WINDOW_BOUNDS } from "../../constants/session";
import type { PresentationWorkArea, TabViewportSize } from "../../types/session";

export interface TabVideoBounds {
  minWidth: number;
  minHeight: number;
  maxWidth: number;
  maxHeight: number;
}

export interface PresentationWindowBounds {
  width: number;
  height: number;
  left?: number;
  top?: number;
}

const MAX_CAPTURE_EDGE = 3840;
const FALLBACK_WIDTH = 1920;
const FALLBACK_HEIGHT = 1080;
const MIN_WINDOW_WIDTH = 640;
const MIN_WINDOW_HEIGHT = 360;
const WORK_AREA_MARGIN_X = 32;
const WORK_AREA_MARGIN_Y = 48;

function isPositiveFinite(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function roundUpToEven(value: number): number {
  const rounded = Math.ceil(value);
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

const PRIVATE_WINDOW_WIDTH = 960;
const PRIVATE_WINDOW_HEIGHT = 640;
const PRIVATE_WINDOW_MARGIN_X = 80;
const PRIVATE_WINDOW_MARGIN_Y = 96;
const PRIVATE_WINDOW_EDGE_GAP = 24;

/**
 * Computes compact bounds for the isolated second window so it opens visibly
 * inside the display work area (above the OS taskbar) instead of staying
 * hidden behind a maximized main window.
 */
export function computePrivateWindowBounds(
  workArea?: PresentationWorkArea | null,
): PresentationWindowBounds {
  if (
    !workArea ||
    !isPositiveFinite(workArea.width) ||
    !isPositiveFinite(workArea.height) ||
    !Number.isFinite(workArea.left) ||
    !Number.isFinite(workArea.top)
  ) {
    return { width: PRIVATE_WINDOW_WIDTH, height: PRIVATE_WINDOW_HEIGHT };
  }

  const maxAllowedWidth = Math.max(
    MIN_WINDOW_WIDTH,
    Math.floor(workArea.width - PRIVATE_WINDOW_MARGIN_X),
  );
  const maxAllowedHeight = Math.max(
    MIN_WINDOW_HEIGHT,
    Math.floor(workArea.height - PRIVATE_WINDOW_MARGIN_Y),
  );
  const width = Math.min(PRIVATE_WINDOW_WIDTH, maxAllowedWidth, Math.floor(workArea.width));
  const height = Math.min(PRIVATE_WINDOW_HEIGHT, maxAllowedHeight, Math.floor(workArea.height));
  const left = Math.round(
    Math.max(workArea.left, workArea.left + workArea.width - width - PRIVATE_WINDOW_EDGE_GAP),
  );
  const top = Math.round(
    Math.max(workArea.top, workArea.top + workArea.height - height - PRIVATE_WINDOW_EDGE_GAP),
  );

  return { width, height, left, top };
}
/**
 * Computes Presentation Window dimensions clamped and centered inside the
 * display's usable work area so the OS taskbar remains visible.
 */
export function computePresentationWindowBounds(
  workArea?: PresentationWorkArea | null,
): PresentationWindowBounds {
  if (
    !workArea ||
    !isPositiveFinite(workArea.width) ||
    !isPositiveFinite(workArea.height) ||
    !Number.isFinite(workArea.left) ||
    !Number.isFinite(workArea.top)
  ) {
    return {
      width: PRESENTATION_WINDOW_BOUNDS.width,
      height: PRESENTATION_WINDOW_BOUNDS.height,
    };
  }

  const maxAllowedWidth = Math.max(
    MIN_WINDOW_WIDTH,
    Math.floor(workArea.width - WORK_AREA_MARGIN_X),
  );
  const maxAllowedHeight = Math.max(
    MIN_WINDOW_HEIGHT,
    Math.floor(workArea.height - WORK_AREA_MARGIN_Y),
  );

  const width = Math.min(
    PRESENTATION_WINDOW_BOUNDS.width,
    maxAllowedWidth,
    Math.floor(workArea.width),
  );
  const height = Math.min(
    PRESENTATION_WINDOW_BOUNDS.height,
    Math.round(workArea.height * 0.85),
    maxAllowedHeight,
    Math.floor(workArea.height),
  );

  const left = Math.round(workArea.left + Math.max(0, (workArea.width - width) / 2));
  const top = Math.round(workArea.top + Math.max(0, (workArea.height - height) / 2));

  return { width, height, left, top };
}

/**
 * Computes Chromium `tabCapture` constraints that select
 * `ResolutionChangePolicy::ANY_WITHIN_LIMIT` instead of `FIXED_RESOLUTION`.
 *
 * Passing a small minimum bound whose integer aspect ratio (`100 * w / h`)
 * differs from the maximum bound prevents Chromium from letterboxing frames
 * with `#000000` bars when the tab aspect ratio differs from the display or
 * changes during a session.
 */
export function computeTabVideoBounds(input: {
  tabSize?: TabViewportSize | null;
  screenWidth: number;
  screenHeight: number;
  devicePixelRatio: number;
}): TabVideoBounds {
  const dpr = isPositiveFinite(input.devicePixelRatio) ? Math.max(1, input.devicePixelRatio) : 1;

  const tabSize = input.tabSize;
  const hasTabSize =
    tabSize !== null &&
    tabSize !== undefined &&
    isPositiveFinite(tabSize.width) &&
    isPositiveFinite(tabSize.height);

  const baseWidth = hasTabSize
    ? tabSize.width
    : isPositiveFinite(input.screenWidth)
      ? input.screenWidth
      : FALLBACK_WIDTH;
  const baseHeight = hasTabSize
    ? tabSize.height
    : isPositiveFinite(input.screenHeight)
      ? input.screenHeight
      : FALLBACK_HEIGHT;

  const scaledWidth = baseWidth * dpr;
  const scaledHeight = baseHeight * dpr;
  const longestEdge = Math.max(scaledWidth, scaledHeight);
  const scale = longestEdge > MAX_CAPTURE_EDGE ? MAX_CAPTURE_EDGE / longestEdge : 1;

  const maxWidth = Math.min(MAX_CAPTURE_EDGE, Math.max(4, roundUpToEven(scaledWidth * scale)));
  const maxHeight = Math.min(MAX_CAPTURE_EDGE, Math.max(4, roundUpToEven(scaledHeight * scale)));

  const approxMaxAspect = Math.floor((100 * maxWidth) / maxHeight);
  const isNearSquare = approxMaxAspect === 100;

  return {
    minWidth: isNearSquare ? 4 : 2,
    minHeight: 2,
    maxWidth,
    maxHeight,
  };
}

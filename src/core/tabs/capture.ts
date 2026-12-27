import type { TabViewportSize } from "../../types/session";

export interface TabVideoBounds {
  minWidth: number;
  minHeight: number;
  maxWidth: number;
  maxHeight: number;
}

const MAX_CAPTURE_EDGE = 3840;
const FALLBACK_WIDTH = 1920;
const FALLBACK_HEIGHT = 1080;

function isPositiveFinite(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function roundUpToEven(value: number): number {
  const rounded = Math.ceil(value);
  return rounded % 2 === 0 ? rounded : rounded + 1;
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

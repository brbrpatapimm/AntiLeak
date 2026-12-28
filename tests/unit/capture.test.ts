import { describe, expect, it } from "vitest";
import {
  computePresentationWindowBounds,
  computePrivateWindowBounds,
  computeTabVideoBounds,
} from "../../src/core/tabs/capture";

function approxAspect(width: number, height: number): number {
  return Math.floor((100 * width) / height);
}

describe("tabCapture video bounds", () => {
  it("uses tab dimensions rounded up to even with distinct min aspect for ANY_WITHIN_LIMIT", () => {
    const bounds = computeTabVideoBounds({
      tabSize: { width: 1600, height: 713 },
      screenWidth: 1920,
      screenHeight: 1080,
      devicePixelRatio: 1,
    });

    expect(bounds).toEqual({
      minWidth: 2,
      minHeight: 2,
      maxWidth: 1600,
      maxHeight: 714,
    });
    expect(approxAspect(bounds.minWidth, bounds.minHeight)).not.toBe(
      approxAspect(bounds.maxWidth, bounds.maxHeight),
    );
  });

  it("scales tab size by devicePixelRatio and caps the longest side at 3840", () => {
    const retina = computeTabVideoBounds({
      tabSize: { width: 1512, height: 713 },
      screenWidth: 1512,
      screenHeight: 982,
      devicePixelRatio: 2,
    });
    expect(retina).toEqual({
      minWidth: 2,
      minHeight: 2,
      maxWidth: 3024,
      maxHeight: 1426,
    });

    const capped = computeTabVideoBounds({
      tabSize: { width: 2560, height: 1440 },
      screenWidth: 2560,
      screenHeight: 1440,
      devicePixelRatio: 2,
    });
    expect(capped.maxWidth).toBe(3840);
    expect(capped.maxHeight).toBe(2160);
    expect(approxAspect(capped.minWidth, capped.minHeight)).not.toBe(
      approxAspect(capped.maxWidth, capped.maxHeight),
    );
  });

  it("uses a 4x2 minimum for square and near-square tabs so min/max aspects differ", () => {
    for (const tabSize of [
      { width: 800, height: 800 },
      { width: 1005, height: 1000 },
      { width: 50, height: 50 },
    ]) {
      const bounds = computeTabVideoBounds({
        tabSize,
        screenWidth: 1920,
        screenHeight: 1080,
        devicePixelRatio: 1,
      });
      expect(bounds.minWidth).toBe(4);
      expect(bounds.minHeight).toBe(2);
      expect(approxAspect(bounds.minWidth, bounds.minHeight)).not.toBe(
        approxAspect(bounds.maxWidth, bounds.maxHeight),
      );
      expect(bounds.maxWidth).toBeGreaterThanOrEqual(bounds.minWidth);
      expect(bounds.maxHeight).toBeGreaterThanOrEqual(bounds.minHeight);
    }
  });

  it("falls back to screen dimensions when tab size is missing or invalid", () => {
    const bounds = computeTabVideoBounds({
      tabSize: null,
      screenWidth: 1920,
      screenHeight: 1080,
      devicePixelRatio: 1,
    });
    expect(bounds).toEqual({
      minWidth: 2,
      minHeight: 2,
      maxWidth: 1920,
      maxHeight: 1080,
    });

    const invalid = computeTabVideoBounds({
      tabSize: { width: 0, height: -5 },
      screenWidth: 0,
      screenHeight: Number.NaN,
      devicePixelRatio: 0,
    });
    expect(invalid).toEqual({
      minWidth: 2,
      minHeight: 2,
      maxWidth: 1920,
      maxHeight: 1080,
    });
  });

  it("always selects ANY_WITHIN_LIMIT across portrait, ultrawide, and high-DPI sizes", () => {
    const sizes = [
      { width: 400, height: 900 },
      { width: 3440, height: 1440 },
      { width: 1280, height: 720 },
      { width: 1366, height: 650 },
      { width: 1024, height: 1024 },
      { width: 900, height: 899 },
    ];
    for (const dpr of [1, 1.25, 1.5, 2, 3]) {
      for (const tabSize of sizes) {
        const bounds = computeTabVideoBounds({
          tabSize,
          screenWidth: 1920,
          screenHeight: 1080,
          devicePixelRatio: dpr,
        });
        expect(bounds.maxWidth % 2).toBe(0);
        expect(bounds.maxHeight % 2).toBe(0);
        expect(bounds.maxWidth).toBeLessThanOrEqual(3840);
        expect(bounds.maxHeight).toBeLessThanOrEqual(3840);
        expect(approxAspect(bounds.minWidth, bounds.minHeight)).not.toBe(
          approxAspect(bounds.maxWidth, bounds.maxHeight),
        );
      }
    }
  });
});

describe("presentation window bounds", () => {
  it("clamps and centers window inside laptop work area above the taskbar", () => {
    const laptop = computePresentationWindowBounds({
      left: 0,
      top: 0,
      width: 1366,
      height: 728,
    });
    expect(laptop.width).toBeLessThanOrEqual(1280);
    expect(laptop.height).toBeLessThanOrEqual(728 - 48);
    expect((laptop.top ?? 0) + laptop.height).toBeLessThan(728);

    const scaled1080p = computePresentationWindowBounds({
      left: 0,
      top: 0,
      width: 1536,
      height: 816,
    });
    expect(scaled1080p.width).toBe(1280);
    expect(scaled1080p.height).toBe(694);
    expect(scaled1080p.left).toBe(128);
    expect(scaled1080p.top).toBe(61);
    expect((scaled1080p.top ?? 0) + scaled1080p.height).toBe(755);
  });

  it("falls back to default dimensions when work area is missing", () => {
    expect(computePresentationWindowBounds(null)).toEqual({ width: 1280, height: 760 });
    expect(
      computePresentationWindowBounds({ left: 0, top: 0, width: 0, height: Number.NaN }),
    ).toEqual({ width: 1280, height: 760 });
  });

  it("positions the isolated second window visibly inside the work area above the taskbar", () => {
    const bounds = computePrivateWindowBounds({ left: 0, top: 0, width: 1536, height: 816 });
    expect(bounds).toEqual({ width: 960, height: 640, left: 552, top: 152 });
    expect((bounds.top ?? 0) + bounds.height).toBeLessThan(816);
    expect(computePrivateWindowBounds(null)).toEqual({ width: 960, height: 640 });
  });
});

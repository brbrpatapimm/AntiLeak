import { describe, expect, it } from "vitest";
import {
  evaluateCapturableUrl,
  isExactOriginMatch,
  parseExactOrigin,
} from "../../src/core/protection/origin";

describe("origin protection", () => {
  it("extracts exact origin including custom port", () => {
    expect(parseExactOrigin("https://docs.google.com/document/d/123?tab=1#top")).toBe(
      "https://docs.google.com",
    );
    expect(parseExactOrigin("http://localhost:5173/app")).toBe("http://localhost:5173");
  });

  it("rejects internal, extension, and invalid URLs", () => {
    const blocked = [
      "chrome://settings",
      "chrome-extension://abcdef/popup.html",
      "edge://settings",
      "about:blank",
      "file:///C:/secret.txt",
      "not-a-url",
      "",
      null,
    ];
    for (const url of blocked) {
      expect(parseExactOrigin(url)).toBeNull();
      expect(evaluateCapturableUrl(url).capturable).toBe(false);
    }
  });

  it("matches exact origin and rejects scheme, host, or port changes", () => {
    const allowed = "https://docs.google.com";
    expect(isExactOriginMatch(allowed, "https://docs.google.com/presentation")).toBe(true);
    expect(isExactOriginMatch(allowed, "http://docs.google.com/presentation")).toBe(false);
    expect(isExactOriginMatch(allowed, "https://mail.google.com/mail")).toBe(false);
    expect(isExactOriginMatch(allowed, "https://docs.google.com:8443/doc")).toBe(false);
    expect(isExactOriginMatch(allowed, "chrome://newtab")).toBe(false);
  });
});

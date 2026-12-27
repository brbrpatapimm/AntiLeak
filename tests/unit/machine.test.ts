import { describe, expect, it } from "vitest";
import {
  startSessionState,
  toggleManualPauseState,
  transitionOnNavigation,
  transitionOnPublicTabClosed,
  transitionOnStabilizeComplete,
} from "../../src/core/sessions/machine";

function makeLockedSession(now = 1000) {
  return startSessionState({
    publicTabId: 10,
    publicWindowId: 1,
    presentationWindowId: 2,
    presentationTabId: 99,
    allowedOrigin: "https://docs.google.com",
    now,
  });
}

describe("session state machine", () => {
  it("stays locked on same-origin navigation", () => {
    const locked = makeLockedSession();
    const next = transitionOnNavigation(locked, "https://docs.google.com/doc/2", 3000, 1500);
    expect(next.status).toBe("locked");
  });

  it("pauses immediately on cross-origin navigation and stabilizes on return", () => {
    const locked = makeLockedSession();
    const mismatch = transitionOnNavigation(locked, "https://mail.google.com/mail", 3000, 2000);
    expect(mismatch.status).toBe("paused_origin_mismatch");
    expect(mismatch.currentOrigin).toBe("https://mail.google.com");

    const stabilizing = transitionOnNavigation(
      mismatch,
      "https://docs.google.com/doc/1",
      3000,
      3000,
    );
    expect(stabilizing.status).toBe("stabilizing");
    expect(stabilizing.stabilizeUntil).toBe(6000);

    // Too early to recover.
    expect(transitionOnStabilizeComplete(stabilizing, 5999).status).toBe("stabilizing");

    // Leaves again before timer expires -> cancels stabilization immediately.
    const bounced = transitionOnNavigation(stabilizing, "https://slack.com", 3000, 5000);
    expect(bounced.status).toBe("paused_origin_mismatch");
    expect(bounced.stabilizeUntil).toBeNull();

    // Returns and waits full duration -> locks again.
    const stabilizingAgain = transitionOnNavigation(
      bounced,
      "https://docs.google.com/doc/1",
      3000,
      10000,
    );
    expect(transitionOnStabilizeComplete(stabilizingAgain, 13000).status).toBe("locked");
  });

  it("handles public tab closure and ignores later navigations", () => {
    const closed = transitionOnPublicTabClosed(makeLockedSession());
    expect(closed.status).toBe("paused_tab_closed");
    const after = transitionOnNavigation(closed, "https://docs.google.com", 3000, 5000);
    expect(after.status).toBe("paused_tab_closed");
  });

  it("supports manual pause and resume only when origin matches", () => {
    const paused = toggleManualPauseState(makeLockedSession());
    expect(paused.status).toBe("paused_manual");
    expect(toggleManualPauseState(paused).status).toBe("locked");

    const mismatch = transitionOnNavigation(
      makeLockedSession(),
      "https://evil.example",
      3000,
      2000,
    );
    expect(toggleManualPauseState(mismatch).status).toBe("paused_origin_mismatch");
  });
});

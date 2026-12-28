# Changelog

All notable changes to AntiLeak are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.11] - 2026-12-28

### Fixed
- Cleared cached `privateWorkArea` inside `stopSession()` instead of `attachStream()` so stale display bounds cannot carry over to a subsequent session.
- Restored the misplaced JSDoc comment onto `computePresentationWindowBounds()` in `src/core/tabs/capture.ts`.
- Tightened mock `createPrivateWindow` bounds typing in integration tests and added a regression assertion for clearing `privateWorkArea` on stop.

### Documentation
- Added missing blank line between `0.1.10` and `0.1.9` entries in `CHANGELOG.md`.
## [0.1.10] - 2026-12-28

### Fixed
- Redesigned popup tab slots with consistent two-line labels (`Open`, `Current`, `Public`, `Blocked`), distinct semantic colors (sage for `Public`, berry for `Blocked`, crisp rounded ring for `Current`), and removed the curved bottom inset shadow artifact.
- Opened the isolated second window (`privateWindowId`) visibly (`focused: true`) with compact work-area-clamped bounds above the taskbar (`computePrivateWindowBounds`) so blocked tabs do not appear to vanish behind a maximized browser window on Start.
- Passed screen work-area coordinates from the popup on `START_SESSION` and surfaced blocked tab titles in the `Second window` card tooltip.

## [0.1.9] - 2026-12-28

### Fixed
- Allowed selecting and blocking the currently active tab slot while idle by only locking `publicTabId` once a session starts.
- Fixed the `Pause` button appearing while idle by hiding `[hidden]` flex buttons (`btn`, `winbox`, `winbtn`) without `!important`.
- Added a `chrome.storage.onChanged` listener in the popup so session and settings state changes refresh immediately.

### Added
- Added a compact `Second window` status card in the popup showing isolated tab count, mute state, window ID, and a `Focus` button (`FOCUS_PRIVATE_WINDOW`) to bring the private window to the front.
## [0.1.8] - 2026-12-28

### Added
- Added a zero-dependency local debug MCP server (`tools/mcp-server/index.mjs` and `cdp.mjs`) plus workspace `.mcp.json`, smoke test (`tools/mcp-server/test.mjs`), and usage guide (`tools/mcp-server/README.md`) with 8 tools for build/check execution and live Chromium CDP extension inspection.

## [0.1.7] - 2026-12-28

### Fixed
- Stopped opening the AntiLeak Presentation tabCapture popup window on session start so users share their real browser window with its native tab bar while blocked tabs move automatically to privateWindowId.
- Kept isolated tabs in privateWindowId visible in popup snapshots (accurate blockedCount) and clickable to move back to the public window and unmute.
- Included privateWindowId tabs when syncing mute state so toggling Auto-mute blocked tabs updates isolated tabs live.
- Fixed toggleSlot so explicitly allowed tabs can be re-blocked even when their slot index remains in blockedSlotNumbers.
- Removed duplicate emitState() call in handlePresentationReady() and restored moved tabs in ascending index order on stop.

## [0.1.6] - 2026-12-28

### Changed
- Removed the custom read-only tab bar from `AntiLeak Presentation`.
- Added automatic isolation of blocked tabs into a separate browser window (`privateWindowId`) when a session starts or a new blocked tab opens, so viewers sharing the original browser window only see real browser tabs that are allowed.
- Restored moved tabs back to their original window and index when unblocked or when the session stops.

## [0.1.5] - 2026-12-28

### Fixed

- Clamped and centered Presentation Window bounds inside the display's usable work area (`screen.availLeft`/`availTop`/`availWidth`/`availHeight`) so the OS taskbar stays visible below the window instead of being covered on smaller or scaled laptop screens.
- Preserved already-open tabs outside `blockedSlotNumbers` as allowed when starting a session so they remain visible in the Presentation Window tab bar while newly opened tabs still fail closed as blocked.

## [0.1.4] - 2026-12-28

### Fixed

- Added `computeTabVideoBounds` (`src/core/tabs/capture.ts`) and forwarded the captured tab's viewport size so Chromium `tabCapture` selects `ANY_WITHIN_LIMIT` instead of `FIXED_RESOLUTION`, eliminating baked-in `#000000` letterboxing bars when tab aspect ratios differ from the display or change mid-session.
- Cleared queued single-use `streamId` payloads once delivered to a connected Presentation Window port so duplicate ready signals cannot replay a spent stream ID and abort the session.

## [0.1.3] - 2026-12-28

### Added

- Custom read-only tab bar at the top of the Presentation Window displaying only public and allowed tabs while omitting blocked tabs completely from both payloads and UI.
- Live tab bar sync listeners (onUpdated title/complete, onMoved, onAttached, onDetached) in the background service worker.

### Changed

- Updated the Presentation Window stage background from #0e0e10 to smoked graphite (#16161a) and added screen-bounded maxWidth/maxHeight constraints to 	abCapture to reduce letterboxing.
- Passed state: "normal" explicitly when creating the Presentation Window so the OS taskbar stays visible.

## [0.1.2] - 2026-12-28

### Changed

- Redesigned the popup in the Velvet Zinc Minimal style with a diagonal matte zinc gradient, rounded outer border frame, unified stats card, full-width symmetric tab slots, and soft sage toggle switches.
- Switched the primary action button and active public slot to the Smoked Graphite gradient palette for lower glare.
- Removed the idle `Ready` label from the popup header and origin box while keeping status labels for active and blocked states.

## [0.1.1] - 2026-12-27

### Changed

- Synced popup tab slots 1:1 with live tabs in the current window instead of showing previously saved extra slots.
- Added `chrome.tabs` listeners in the popup so open tabs refresh live while the popup is open.
- Updated the slot summary to display the actual public tab count alongside blocked tabs.

### Removed

- Removed the AntiLeak icon from the popup header.
- Removed the `+ Add` slot button, `.sl.is-add` style, and `ADD_SLOT` message handler.

## [0.1.0] - 2026-12-27

### Added

- Exact-origin lock for a single public tab (`http:` and `https:` URLs only).
- Overlay-free Presentation Window that switches to a Safe Placeholder and mutes audio when the origin changes, the tab closes, or you pause manually.
- Automatic recovery after 3 seconds (default) once the public tab returns to its locked origin.
- Blocked tab slots mapped to open tabs, with reserved slots up to 12.
- Fail-closed handling for newly opened tabs and automatic muting of blocked tabs, restoring original mute states on stop.
- Dark matte MV3 popup (`360px`, Carbon Split Studio layout) and offscreen document scaffold reserved for future audio routing tests.
- Unit tests (`tests/unit/`) and integration tests (`tests/integration/`), plus Biome linting, strict TypeScript checks, and WXT build configuration.
- Architecture, privacy, roadmap, and manual testing documentation under `docs/`, plus the interactive HTML prototype at `docs/ui-preview.html`.

### Changed

- Switched project license metadata to MIT.

### Known limitations

- On Windows, Discord and OBS Studio often capture audio per browser process (`chrome.exe`). Live tab-level audio isolation still needs manual verification against both apps; auto-muting blocked tabs is the current extension-first fallback.
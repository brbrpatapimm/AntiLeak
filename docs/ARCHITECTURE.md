# Architecture

AntiLeak separates pure domain logic, browser API adapters, background orchestration, and UI entrypoints inside one Manifest V3 extension.

## Directory layout

- `src/constants/`: Storage keys, defaults, and window constants.
- `src/types/`: Shared TypeScript interfaces for session state, settings, slots, and runtime messages.
- `src/core/protection/`: Exact-origin parsing and capturable URL checks (`http:` and `https:` only).
- `src/core/tabs/`: Slot normalization, fail-closed classification, and mute target selection.
- `src/core/sessions/`: Pure session state machine with stabilization timers.
- `src/core/storage/`: Storage persistence helpers.
- `src/adapters/browser/`: Chrome extension API wrapper implementing `BrowserAdapter`.
- `src/services/`: `SessionController` handling state, auto-mute backup and restore, timers, and presentation broadcasts.
- `src/entrypoints/background.ts`: MV3 service worker for runtime messages and tab, window, and navigation events.
- `src/entrypoints/popup/`: Extension popup (`360px`, strict CSP, no inline script).
- `src/entrypoints/presentation/`: Presentation Window that renders the `tabCapture` stream with no overlays.
- `src/entrypoints/offscreen/`: Offscreen document scaffold reserved for future audio routing.

## Session state flow

`idle` -> `locked` -> (`paused_manual` | `paused_origin_mismatch` | `paused_tab_closed`) -> `stabilizing` -> `locked` -> `idle`.

Stopping a session stops media tracks, closes the Presentation Window, restores original mute states only for tabs AntiLeak changed, and clears saved session state.
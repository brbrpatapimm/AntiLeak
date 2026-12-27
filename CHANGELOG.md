# Changelog

All notable changes to AntiLeak are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
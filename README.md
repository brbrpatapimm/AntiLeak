# AntiLeak

[![CI](https://github.com/brbrpatapimm/AntiLeak/actions/workflows/ci.yml/badge.svg)](https://github.com/brbrpatapimm/AntiLeak/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/brbrpatapimm/AntiLeak?include_prereleases&label=release)](https://github.com/brbrpatapimm/AntiLeak/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Chrome extension that keeps Discord and OBS screen shares locked to one tab origin and mutes blocked tabs.

Share AntiLeak's Presentation Window instead of your whole browser or desktop. It shows only the tab you lock, switches to a Safe Placeholder if the origin changes, the tab closes, or you pause manually, and runs locally with no backend, sync, or telemetry.

## Quick start

Download and extract the pre-release ZIP from [Releases](https://github.com/brbrpatapimm/AntiLeak/releases), or build from source:

```powershell
pnpm install
pnpm build
```

Load it in Chrome:

1. Open `chrome://extensions`.
2. Turn on Developer mode.
3. Click Load unpacked and select the extracted folder (or `.output/chrome-mv3`).

Run `pnpm zip` to package a distributable Chrome MV3 ZIP archive.

## What `v0.1.0` includes

- Exact-origin lock on one public `http:` or `https:` tab.
- Presentation Window with no overlays, switching to a Safe Placeholder and muting audio if the origin changes, the tab closes, or you pause manually.
- Auto-recovery after 3 seconds (default) once the public tab returns to its original origin.
- Blocked tab slots mapped to open tabs, plus extra reserved slots up to 12.
- Fail-closed handling for new tabs and automatic muting of blocked tabs, restoring original mute states when the session stops.
- Dark matte popup (`360px`, Carbon Split Studio layout).

## Verification scope

Automated tests cover exact-origin matching, slot classification, state transitions, and controller behavior with a mocked browser adapter.

Because Discord and OBS Studio often capture audio per process (`chrome.exe`) on Windows, tab-level audio isolation still needs manual testing against both apps. Auto-muting blocked tabs is the current extension-first fallback.

## Development

```powershell
pnpm lint
pnpm typecheck
pnpm test:all
pnpm build
```

Built with WXT `0.21.5` (Manifest V3), TypeScript `7.1.2`, Vitest `5.1.2`, and Biome `2.6.12` on Node.js `>=22.12.0` (built with `26.13.1`) and pnpm `12.31.0`. No UI framework or runtime dependencies.

## Documentation

- [Architecture](docs/ARCHITECTURE.md): Directory layout and session state flow.
- [Privacy](docs/PRIVACY.md): Local-only data storage and permission scope.
- [Testing](docs/TESTING.md): Automated checks and manual Discord/OBS checklist.
- [Roadmap](docs/ROADMAP.md): Planned milestones from `0.1.0` to `1.0.0`.
- [UI prototype](docs/ui-preview.html): Static interactive popup and window mockup.
- [Changelog](CHANGELOG.md): Release notes and version history.

## Contributing and security

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) before opening a pull request. Community expectations live in [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

Do not open public issues for leaks or origin-lock bypasses. Report security bugs privately via [GitHub Security Advisories](https://github.com/brbrpatapimm/AntiLeak/security/advisories/new). See [SECURITY.md](SECURITY.md) for details.

## License

[MIT](LICENSE)
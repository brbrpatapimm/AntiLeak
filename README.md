# AntiLeak

[![CI](https://github.com/brbrpatapimm/AntiLeak/actions/workflows/ci.yml/badge.svg)](https://github.com/brbrpatapimm/AntiLeak/actions/workflows/ci.yml)

Local-first Manifest V3 browser extension for leak-resistant tab and window sharing on Windows (Chrome baseline, tested with Discord and OBS Studio).

## Current status

The `v0.1.0` proof of concept includes:

- Exact-origin lock on one public tab.
- Presentation Window with no overlays, switching to a Safe Placeholder and muting audio if the origin changes, the tab closes, or you pause manually.
- Auto-recovery after 3 seconds (default) once the public tab returns to its original origin.
- Blocked tab slots mapped to open tabs, plus extra reserved slots up to 12.
- Fail-closed handling for new tabs and automatic muting of blocked tabs. Original mute states are restored when the session stops.
- Dark matte MV3 popup (`360px`, Carbon Split Studio layout).

## Tech stack

- WXT `0.21.5` (Manifest V3)
- TypeScript `7.1.2`
- Node.js `>=22.12.0` (built with `26.13.1`) / pnpm `12.31.0`
- Vitest `5.1.2`
- Biome `2.6.12`

No UI framework, backend, cloud sync, or telemetry.

## Quick start

```powershell
pnpm install
pnpm lint
pnpm typecheck
pnpm test:all
pnpm build
```

Load the unpacked extension in Chrome:

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Click Load unpacked and select `.output/chrome-mv3`.

To build a distributable Chrome MV3 ZIP archive, run `pnpm zip`.

## Documentation

- [Architecture](docs/ARCHITECTURE.md): Directory layout and session state flow.
- [Privacy](docs/PRIVACY.md): Local-only data storage and permission scope.
- [Testing](docs/TESTING.md): Automated checks and manual Discord/OBS checklist.
- [Roadmap](docs/ROADMAP.md): Planned milestones from `0.1.0` to `1.0.0`.
- [UI prototype](docs/ui-preview.html): Static interactive popup and window mockup.
- [Changelog](CHANGELOG.md): Release notes and version history.

## Known PoC verification scope

Because Discord and OBS Studio often capture audio per process (`chrome.exe`) on Windows, tab-level audio isolation needs manual testing against both apps. Auto-muting blocked tabs is the current extension-first fallback.

## Contributing and security

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) before opening a pull request. Community expectations live in [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

Do not open public issues for leaks or origin-lock bypasses. Report security bugs privately via [GitHub Security Advisories](https://github.com/brbrpatapimm/AntiLeak/security/advisories/new). See [SECURITY.md](SECURITY.md) for details.

## License

[MIT](LICENSE)
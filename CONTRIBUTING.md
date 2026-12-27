# Contributing

Thanks for helping improve AntiLeak. This project is local-first and intentionally small, so changes should stay focused on reliability, privacy, and clean code.

## Before you open a PR

Check [AGENTS.md](AGENTS.md) for project governance rules. Open an issue first if you want to:

- Add a new product feature or change the product specification.
- Change the core architecture or state machine.
- Add browser extension permissions or production dependencies.
- Remove existing behavior.

Bug fixes within the existing spec, tests, and documentation updates matching current code can go straight into a pull request.

## Local setup

You need Node.js `>=22.12.0`, pnpm `>=10`, and Google Chrome for manual extension checks.

```powershell
pnpm install
pnpm dev
```

To load the production build manually in Chrome:

```powershell
pnpm build
```

Open `chrome://extensions`, turn on Developer mode, click Load unpacked, and select `.output/chrome-mv3`.

## Project layout

Keep changes inside the existing module boundaries:

- `src/core/`: Pure protection, tab slot, session state machine, and storage logic.
- `src/adapters/`: Chrome extension API wrappers implementing `BrowserAdapter`.
- `src/services/`: Background session controller and mute-state orchestration.
- `src/entrypoints/`: MV3 service worker, popup, Presentation Window, and offscreen scaffold.
- `tests/unit/` and `tests/integration/`: Vitest test suites.
- `docs/`: Architecture, privacy, testing, roadmap, and the static UI prototype (`docs/ui-preview.html`).

## Checks before submitting

Run all five checks locally and fix failures before opening a pull request:

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm build
```

CI runs the same checks on pull requests and pushes to `main`.

## Manual testing note

AntiLeak targets Chrome on Windows with Discord and OBS Studio as sharing destinations. If a change touches tab capture, origin locking, muting, or the Presentation Window, list what you tested manually using the checklist in [docs/TESTING.md](docs/TESTING.md) and mention anything you could not test.

## Language and style

- Write code, comments, UI copy, docs, commit messages, issues, and PR descriptions in English.
- Keep UI text short and plain, with no decorative emojis.
- Formatting and lint rules live in [biome.json](biome.json). Use `pnpm lint:fix` when needed.
- Follow Conventional Commits (for example `feat:`, `fix:`, `docs:`, `test:`, `chore:`).
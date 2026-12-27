# Testing Strategy

## Automated Checks

- `pnpm lint` — Biome formatting and lint checks.
- `pnpm typecheck` — WXT type generation and strict TypeScript check (`tsc --noEmit`).
- `pnpm test` — Unit tests for exact-origin matching, slot classification, and session state machine.
- `pnpm test:integration` — Integration tests for `SessionController` using an in-memory mock `BrowserAdapter`.
- `pnpm build` — WXT production MV3 bundle build to `.output/chrome-mv3`.

## Manual PoC Verification (Windows)

1. Load `.output/chrome-mv3` in Google Chrome.
2. Start a session on a standard `https://` tab and share the **AntiLeak Presentation** window in Discord and OBS Studio.
3. Open a new tab and verify it defaults to blocked and muted (when auto-mute is enabled).
4. Navigate the public tab to a different origin and verify the Presentation Window switches instantly to the Safe Placeholder and mutes audio.
5. Return to the allowed origin and verify automatic recovery after ~3 seconds.
6. Stop the session and verify originally unmuted tabs are unmuted while originally muted tabs stay muted.
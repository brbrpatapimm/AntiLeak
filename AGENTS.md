# AGENTS.md

Rules and engineering workflow for AI coding agents working on AntiLeak.

## Language and style

- Default language for code, comments, UI copy, documentation, README, commit messages, and GitHub issues or PRs is English.
- Keep UI copy minimal, clear, and free of decorative emojis or marketing fluff.

## Governance rules

| Action | Policy |
| --- | --- |
| Add new product features | Requires explicit developer approval |
| Change product specification | Requires explicit developer approval |
| Change core architecture | Requires explicit developer approval |
| Add browser extension permissions | Requires explicit developer approval |
| Add production dependencies | Requires explicit developer approval |
| Remove existing functionality | Requires explicit developer approval |
| Fix bugs within agreed spec | Allowed in scope |
| Add or improve unit or integration tests | Allowed |
| Update docs matching implemented code | Allowed |
| Commit, push, or publish releases | Only when instructed by the developer |

## Workflow

1. Read `AGENTS.md`, `README.md`, and relevant files in `docs/` before editing.
2. Keep changes modular under `src/core/`, `src/adapters/`, `src/services/`, and `src/entrypoints/`.
3. Validate every change with:
   - `pnpm lint`
   - `pnpm typecheck`
   - `pnpm test`
   - `pnpm test:integration`
   - `pnpm build`
4. Report exact verification results, limitations, and any remaining manual browser, OBS, or Discord checks.
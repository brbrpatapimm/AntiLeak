# AntiLeak Local Debug MCP Server

Zero-dependency stdio MCP server (`tools/mcp-server/index.mjs`) for debugging the AntiLeak Chrome MV3 extension without adding production dependencies.

## Tools

- `antileak_status`: Package version, git branch/status, `.output/chrome-mv3` manifest summary, and localhost CDP reachability.
- `antileak_run_check`: Runs allowlisted pnpm scripts (`lint`, `typecheck`, `test`, `test:integration`, `test:all`, `build`, `zip`).
- `antileak_inspect_bundle`: Reads `.output/chrome-mv3/manifest.json` and lists built bundle files with byte sizes.
- `antileak_cdp_targets`: Lists live Chromium remote debugging targets on `127.0.0.1:<port>`.
- `antileak_cdp_inspect_state`: Connects to AntiLeak's MV3 service worker over CDP, dumps `chrome.storage.local`, windows, tabs, mute state, and flags isolation mismatches (orphaned backups, blocked tabs outside `privateWindowId`, unmuted blocked tabs).
- `antileak_cdp_eval`: Evaluates JavaScript in the AntiLeak service worker or a selected CDP target.
- `antileak_cdp_console`: Captures console messages, log entries, and uncaught exceptions over a bounded window.
- `antileak_cdp_reload_extension`: Calls `chrome.runtime.reload()` on the running AntiLeak service worker.

## Launch Browser for Live CDP Debugging

Start Brave or Chrome with a localhost remote debugging port (using a separate profile avoids conflicts with an already-running browser window):

```powershell
& "C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe" --remote-debugging-port=9222 --user-data-dir="$env:TEMP\antileak-cdp-profile"
```

Then load `.output/chrome-mv3` via `brave://extensions` (or `chrome://extensions`).

## Requirements

- Node.js `>= 22.12.0` (built-in `WebSocket` and `fetch`).
- No npm packages required.
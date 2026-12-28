import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { fetchCdpTargets, resolveTarget, validatePort, withCdpSession } from "./cdp.mjs";

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SERVER_DIR, "../..");
const OUTPUT_DIR = path.join(PROJECT_ROOT, ".output", "chrome-mv3");
const MANIFEST_PATH = path.join(OUTPUT_DIR, "manifest.json");

const SERVER_INFO = { name: "antileak-debug-mcp", version: "0.1.0" };
const DEFAULT_CDP_PORT = Number.parseInt(process.env.ANTILEAK_CDP_PORT ?? "9222", 10) || 9222;
const ALLOWED_CHECKS = new Set(["lint", "typecheck", "test", "test:integration", "test:all", "build", "zip"]);

const TOOLS = [
  {
    name: "antileak_status",
    description:
      "Inspect AntiLeak workspace status: package version, git branch/HEAD/dirty files, .output/chrome-mv3 manifest summary, and local CDP reachability.",
    inputSchema: {
      type: "object",
      properties: { cdpPort: { type: "integer", minimum: 1, maximum: 65535 } },
      additionalProperties: false,
    },
  },
  {
    name: "antileak_run_check",
    description:
      "Run an allowlisted pnpm verification script in AntiLeak and return exit code, duration, and output tail.",
    inputSchema: {
      type: "object",
      properties: {
        script: { type: "string", enum: [...ALLOWED_CHECKS] },
        timeoutMs: { type: "integer", minimum: 1000, maximum: 300000 },
      },
      required: ["script"],
      additionalProperties: false,
    },
  },
  {
    name: "antileak_inspect_bundle",
    description: "Read .output/chrome-mv3/manifest.json and list all built extension files with byte sizes.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "antileak_cdp_targets",
    description: "List live Chromium remote debugging targets on 127.0.0.1:<port>.",
    inputSchema: {
      type: "object",
      properties: {
        cdpPort: { type: "integer", minimum: 1, maximum: 65535 },
        filter: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "antileak_cdp_inspect_state",
    description:
      "Connect to the running AntiLeak MV3 service worker over CDP and dump storage, settings, all windows/tabs with muted state, and isolation consistency diagnostics.",
    inputSchema: {
      type: "object",
      properties: {
        cdpPort: { type: "integer", minimum: 1, maximum: 65535 },
        extensionId: { type: "string" },
        targetId: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "antileak_cdp_eval",
    description: "Evaluate a JS expression in the AntiLeak service worker (or specified CDP target).",
    inputSchema: {
      type: "object",
      properties: {
        expression: { type: "string" },
        cdpPort: { type: "integer", minimum: 1, maximum: 65535 },
        targetId: { type: "string" },
        extensionId: { type: "string" },
        awaitPromise: { type: "boolean" },
      },
      required: ["expression"],
      additionalProperties: false,
    },
  },
  {
    name: "antileak_cdp_console",
    description: "Capture console logs, browser log entries, and exceptions from a CDP target.",
    inputSchema: {
      type: "object",
      properties: {
        cdpPort: { type: "integer", minimum: 1, maximum: 65535 },
        targetId: { type: "string" },
        extensionId: { type: "string" },
        durationMs: { type: "integer", minimum: 100, maximum: 15000 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "antileak_cdp_reload_extension",
    description: "Reload the running AntiLeak MV3 extension via chrome.runtime.reload() over CDP.",
    inputSchema: {
      type: "object",
      properties: {
        cdpPort: { type: "integer", minimum: 1, maximum: 65535 },
        extensionId: { type: "string" },
        targetId: { type: "string" },
      },
      additionalProperties: false,
    },
  },
];

function execFileAsync(command, args, options = {}) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    execFile(command, args, { cwd: PROJECT_ROOT, windowsHide: true, maxBuffer: 4 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      const exitCode = error && typeof error.code === "number" ? error.code : error ? 1 : 0;
      resolve({
        exitCode,
        durationMs: Date.now() - startedAt,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? ""),
        killed: Boolean(error?.killed),
      });
    });
  });
}

function truncateTail(text, maxChars = 12000) {
  return text.length <= maxChars ? text : `[truncated ${text.length - maxChars} leading chars]\n${text.slice(-maxChars)}`;
}

async function listFilesRecursive(dirPath, baseDir = dirPath) {
  const entries = await readdir(dirPath, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) results.push(...(await listFilesRecursive(fullPath, baseDir)));
    else if (entry.isFile()) {
      const info = await stat(fullPath);
      results.push({ path: path.relative(baseDir, fullPath).replaceAll("\\", "/"), bytes: info.size });
    }
  }
  return results.sort((a, b) => a.path.localeCompare(b.path));
}

function buildDiagnostics(rawState) {
  const storage = rawState?.storage ?? {};
  const storageKeys = Object.keys(storage);
  const windows = Array.isArray(rawState?.windows) ? rawState.windows : [];
  const allTabs = windows.flatMap((w) => (Array.isArray(w.tabs) ? w.tabs : []));
  const tabById = new Map(allTabs.map((t) => [t.id, t]));
  const windowById = new Map(windows.map((w) => [w.id, w]));

  const session = storage["antileak.session.v1"] ?? Object.entries(storage).find(([k]) => k.toLowerCase().includes("session"))?.[1] ?? null;
  const settings = storage["antileak.settings.v1"] ?? Object.entries(storage).find(([k]) => k.toLowerCase().includes("settings"))?.[1] ?? null;

  const warnings = [];
  if (session && typeof session === "object") {
    if (session.publicTabId != null && !tabById.has(session.publicTabId)) {
      warnings.push(`publicTabId ${session.publicTabId} is missing from open tabs.`);
    }
    if (session.publicWindowId != null && !windowById.has(session.publicWindowId)) {
      warnings.push(`publicWindowId ${session.publicWindowId} is missing from open windows.`);
    }
    if (session.privateWindowId != null && !windowById.has(session.privateWindowId)) {
      warnings.push(`privateWindowId ${session.privateWindowId} is missing from open windows.`);
    }
    if (session.publicWindowId != null && session.privateWindowId != null && session.publicWindowId === session.privateWindowId) {
      warnings.push("publicWindowId and privateWindowId point to the same window.");
    }
    for (const backup of session.movedTabBackups ?? []) {
      if (!tabById.has(backup.tabId)) warnings.push(`movedTabBackups references missing tabId ${backup.tabId}.`);
      if (!windowById.has(backup.windowId)) warnings.push(`movedTabBackups tabId ${backup.tabId} references closed origin windowId ${backup.windowId}.`);
    }
    for (const blockedId of session.blockedTabIds ?? []) {
      const tab = tabById.get(blockedId);
      if (!tab) {
        warnings.push(`blockedTabIds references missing tabId ${blockedId}.`);
        continue;
      }
      if (session.privateWindowId != null && tab.windowId !== session.privateWindowId) {
        warnings.push(`Blocked tab ${blockedId} is in window ${tab.windowId}, expected privateWindowId ${session.privateWindowId}.`);
      }
      if (settings?.autoMuteBlockedTabs && !tab.muted) {
        warnings.push(`Blocked tab ${blockedId} is unmuted while autoMuteBlockedTabs is enabled.`);
      }
    }
  }

  return {
    storageKeys,
    sessionFound: Boolean(session),
    settingsFound: Boolean(settings),
    windowCount: windows.length,
    tabCount: allTabs.length,
    warnings,
  };
}

async function handleStatus(args) {
  const port = validatePort(args.cdpPort, DEFAULT_CDP_PORT);
  const pkg = JSON.parse(await readFile(path.join(PROJECT_ROOT, "package.json"), "utf8"));
  const [branchRes, headRes, statusRes] = await Promise.all([
    execFileAsync("git", ["branch", "--show-current"]),
    execFileAsync("git", ["log", "-n", "3", "--oneline"]),
    execFileAsync("git", ["status", "-s"]),
  ]);
  let bundle = { exists: false, manifest: null };
  if (existsSync(MANIFEST_PATH)) {
    const manifest = JSON.parse(await readFile(MANIFEST_PATH, "utf8"));
    bundle = {
      exists: true,
      outputDir: OUTPUT_DIR,
      manifest: {
        name: manifest.name,
        version: manifest.version,
        permissions: manifest.permissions,
        minimum_chrome_version: manifest.minimum_chrome_version,
      },
    };
  }
  let cdp = { port, reachable: false, targetCount: 0, extensionWorkers: 0, error: null };
  try {
    const targets = await fetchCdpTargets(port);
    const workers = targets.filter(
      (t) => typeof t.url === "string" && t.url.startsWith("chrome-extension://") && (t.type === "service_worker" || t.type === "background_page"),
    );
    cdp = { port, reachable: true, targetCount: targets.length, extensionWorkers: workers.length, error: null };
  } catch (error) {
    cdp.error = error instanceof Error ? error.message : String(error);
  }
  return {
    projectRoot: PROJECT_ROOT,
    nodeVersion: process.version,
    packageVersion: pkg.version,
    git: {
      branch: branchRes.stdout.trim(),
      recentCommits: headRes.stdout.trim().split(/\r?\n/).filter(Boolean),
      dirtyFiles: statusRes.stdout.trim().split(/\r?\n/).filter(Boolean),
    },
    bundle,
    cdp,
  };
}

async function handleRunCheck(args) {
  const script = String(args.script ?? "");
  if (!ALLOWED_CHECKS.has(script)) throw new Error(`Disallowed script "${script}".`);
  const timeoutMs = args.timeoutMs === undefined ? 120000 : Math.min(300000, Math.max(1000, Number(args.timeoutMs)));
  const result =
    process.platform === "win32"
      ? await execFileAsync(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", "pnpm.cmd", script], { timeout: timeoutMs })
      : await execFileAsync("pnpm", [script], { timeout: timeoutMs });
  return {
    script,
    ok: result.exitCode === 0,
    exitCode: result.exitCode,
    durationMs: result.durationMs,
    killed: result.killed,
    stdout: truncateTail(result.stdout),
    stderr: truncateTail(result.stderr),
  };
}

async function handleInspectBundle() {
  if (!existsSync(MANIFEST_PATH)) {
    return { exists: false, outputDir: OUTPUT_DIR, hint: "Run antileak_run_check with script='build' first." };
  }
  const manifest = JSON.parse(await readFile(MANIFEST_PATH, "utf8"));
  const files = await listFilesRecursive(OUTPUT_DIR);
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  return { exists: true, outputDir: OUTPUT_DIR, manifest, fileCount: files.length, totalBytes, files };
}

async function handleCdpTargets(args) {
  const port = validatePort(args.cdpPort, DEFAULT_CDP_PORT);
  const filter = typeof args.filter === "string" ? args.filter.toLowerCase() : "";
  const targets = await fetchCdpTargets(port);
  const mapped = targets
    .map((t) => ({ id: t.id, type: t.type, title: t.title, url: t.url, hasWebSocket: Boolean(t.webSocketDebuggerUrl) }))
    .filter((t) => !filter || `${t.url ?? ""} ${t.title ?? ""} ${t.type ?? ""}`.toLowerCase().includes(filter));
  return { port, total: targets.length, matched: mapped.length, targets: mapped };
}

async function handleCdpInspectState(args) {
  const port = validatePort(args.cdpPort, DEFAULT_CDP_PORT);
  const target = await resolveTarget(port, { targetId: args.targetId, extensionId: args.extensionId });
  const expression = `(async () => {
    const manifest = chrome.runtime.getManifest();
    const storage = await chrome.storage.local.get(null);
    const windows = await chrome.windows.getAll({ populate: true });
    return {
      extensionId: chrome.runtime.id,
      manifest: { name: manifest.name, version: manifest.version, permissions: manifest.permissions },
      storage,
      windows: windows.map((w) => ({
        id: w.id, type: w.type, state: w.state, focused: w.focused,
        left: w.left, top: w.top, width: w.width, height: w.height,
        tabs: (w.tabs ?? []).map((t) => {
          let origin = null;
          try { origin = t.url ? new URL(t.url).origin : null; } catch { origin = null; }
          return {
            id: t.id, windowId: t.windowId, index: t.index, active: t.active,
            muted: Boolean(t.mutedInfo?.muted), mutedReason: t.mutedInfo?.reason ?? null,
            origin, url: t.url ?? null, title: t.title ?? null,
          };
        }),
      })),
    };
  })()`;
  const result = await withCdpSession(target.webSocketDebuggerUrl, (cdp) => cdp.evaluate(expression, true));
  if (!result.ok) throw new Error(`Failed to inspect extension state: ${result.error}`);
  return { port, target: { id: target.id, type: target.type, url: target.url }, diagnostics: buildDiagnostics(result.value), state: result.value };
}

async function handleCdpEval(args) {
  const port = validatePort(args.cdpPort, DEFAULT_CDP_PORT);
  const expression = String(args.expression ?? "");
  if (!expression.trim()) throw new Error("expression must not be empty.");
  const target = await resolveTarget(port, { targetId: args.targetId, extensionId: args.extensionId });
  const result = await withCdpSession(target.webSocketDebuggerUrl, (cdp) => cdp.evaluate(expression, args.awaitPromise !== false));
  return { port, target: { id: target.id, type: target.type, url: target.url }, ...result };
}

async function handleCdpConsole(args) {
  const port = validatePort(args.cdpPort, DEFAULT_CDP_PORT);
  const durationMs = args.durationMs === undefined ? 2000 : Math.min(15000, Math.max(100, Number(args.durationMs)));
  const target = await resolveTarget(port, { targetId: args.targetId, extensionId: args.extensionId });
  const events = [];
  await withCdpSession(target.webSocketDebuggerUrl, async (cdp) => {
    const off = cdp.onEvent((msg) => {
      if (msg.method === "Runtime.consoleAPICalled") {
        events.push({ source: "console", type: msg.params?.type ?? "log", timestamp: msg.params?.timestamp ?? null, args: (msg.params?.args ?? []).map((a) => ("value" in a ? a.value : (a.description ?? a.type))) });
      } else if (msg.method === "Runtime.exceptionThrown") {
        const d = msg.params?.exceptionDetails;
        events.push({ source: "exception", type: "error", timestamp: msg.params?.timestamp ?? null, text: d?.exception?.description ?? d?.text ?? "Unknown exception" });
      } else if (msg.method === "Log.entryAdded") {
        events.push({ source: "log", type: msg.params?.entry?.level ?? "info", timestamp: msg.params?.entry?.timestamp ?? null, text: msg.params?.entry?.text ?? "", url: msg.params?.entry?.url ?? null });
      }
    });
    await cdp.send("Runtime.enable");
    try { await cdp.send("Log.enable"); } catch { /* Log domain may be unavailable on service workers. */ }
    await new Promise((resolve) => setTimeout(resolve, durationMs));
    off();
  });
  return { port, target: { id: target.id, type: target.type, url: target.url }, durationMs, eventCount: events.length, events };
}

async function handleCdpReloadExtension(args) {
  const port = validatePort(args.cdpPort, DEFAULT_CDP_PORT);
  const target = await resolveTarget(port, { targetId: args.targetId, extensionId: args.extensionId });
  await withCdpSession(target.webSocketDebuggerUrl, (cdp) => cdp.evaluate("setTimeout(() => chrome.runtime.reload(), 50); true;", false));
  return { port, reloaded: true, target: { id: target.id, type: target.type, url: target.url } };
}

async function callTool(name, rawArgs) {
  const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
  switch (name) {
    case "antileak_status": return handleStatus(args);
    case "antileak_run_check": return handleRunCheck(args);
    case "antileak_inspect_bundle": return handleInspectBundle();
    case "antileak_cdp_targets": return handleCdpTargets(args);
    case "antileak_cdp_inspect_state": return handleCdpInspectState(args);
    case "antileak_cdp_eval": return handleCdpEval(args);
    case "antileak_cdp_console": return handleCdpConsole(args);
    case "antileak_cdp_reload_extension": return handleCdpReloadExtension(args);
    default: throw new Error(`Unknown tool: ${name}`);
  }
}

const send = (payload) => process.stdout.write(`${JSON.stringify(payload)}\n`);
const sendResult = (id, result) => send({ jsonrpc: "2.0", id, result });
const sendError = (id, code, message) => send({ jsonrpc: "2.0", id, error: { code, message } });

async function handleRequest(message) {
  if (!message || typeof message !== "object" || message.jsonrpc !== "2.0") {
    sendError(null, -32600, "Invalid Request");
    return;
  }
  const { id, method, params } = message;
  const isNotification = id === undefined;
  try {
    if (method === "initialize") {
      sendResult(id, {
        protocolVersion: typeof params?.protocolVersion === "string" ? params.protocolVersion : "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      });
    } else if (method === "notifications/initialized" || method === "notifications/cancelled") {
      // No response.
    } else if (method === "ping") {
      if (!isNotification) sendResult(id, {});
    } else if (method === "tools/list") {
      sendResult(id, { tools: TOOLS });
    } else if (method === "tools/call") {
      if (typeof params?.name !== "string") {
        sendError(id, -32602, "Missing tool name.");
        return;
      }
      try {
        const data = await callTool(params.name, params.arguments);
        sendResult(id, { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
      } catch (error) {
        sendResult(id, { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }] });
      }
    } else if (!isNotification) {
      sendError(id, -32601, `Method not found: ${String(method)}`);
    }
  } catch (error) {
    if (!isNotification) sendError(id, -32603, error instanceof Error ? error.message : "Internal error");
  }
}

readline.createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY }).on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    void handleRequest(JSON.parse(trimmed));
  } catch {
    sendError(null, -32700, "Parse error");
  }
});
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const SERVER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "index.mjs");
const child = spawn(process.execPath, [SERVER_PATH], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
const pending = new Map();
let nextId = 1;
let stderr = "";
child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
const rl = readline.createInterface({ input: child.stdout });
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (typeof msg.id === "number" && pending.has(msg.id)) {
    const resolve = pending.get(msg.id);
    pending.delete(msg.id);
    resolve(msg);
  }
});
const request = (method, params) => {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout on ${method}. stderr=${stderr}`)), 10000);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
};
try {
  const initRes = await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke", version: "0.0.0" } });
  assert.equal(initRes.result.serverInfo.name, "antileak-debug-mcp");
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} })}\n`);
  const listRes = await request("tools/list", {});
  const names = listRes.result.tools.map((t) => t.name);
  assert.equal(names.length, 8);
  const statusRes = await request("tools/call", { name: "antileak_status", arguments: { cdpPort: 9222 } });
  assert.ok(!statusRes.result.isError);
  const status = JSON.parse(statusRes.result.content[0].text);
  const expectedVersion = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../package.json"), "utf8")).version;
  assert.equal(status.packageVersion, expectedVersion);
  const bundleRes = await request("tools/call", { name: "antileak_inspect_bundle", arguments: {} });
  assert.ok(!bundleRes.result.isError);
  const bundle = JSON.parse(bundleRes.result.content[0].text);
  const badCheck = await request("tools/call", { name: "antileak_run_check", arguments: { script: "not-allowed" } });
  assert.equal(badCheck.result.isError, true);
  const lintRes = await request("tools/call", { name: "antileak_run_check", arguments: { script: "lint" } });
  assert.ok(!lintRes.result.isError, lintRes.result.content[0].text);
  const lint = JSON.parse(lintRes.result.content[0].text);
  assert.equal(lint.ok, true, lint.stderr + lint.stdout);
  assert.equal(stderr, "");
  console.log(`PASS: ${names.length} tools verified, version=${status.packageVersion}, bundle.exists=${bundle.exists}, cdp.reachable=${status.cdp.reachable}`);
} finally {
  rl.close();
  child.kill();
}
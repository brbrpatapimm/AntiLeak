export function validatePort(value, fallback = 9222) {
  if (value === undefined || value === null) return fallback;
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`Invalid cdpPort: ${String(value)}`);
  }
  return value;
}

export function assertLocalhostWsUrl(wsUrl) {
  const parsed = new URL(wsUrl);
  if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
    throw new Error(`Unsupported WebSocket protocol: ${parsed.protocol}`);
  }
  if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
    throw new Error(`Refusing non-localhost CDP host: ${parsed.hostname}`);
  }
  return parsed.toString();
}

export async function fetchCdpTargets(port) {
  const url = `http://127.0.0.1:${port}/json/list`;
  const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
  if (!res.ok) throw new Error(`CDP HTTP ${res.status} from ${url}`);
  const data = await res.json();
  if (!Array.isArray(data)) throw new Error(`Unexpected CDP payload from ${url}`);
  return data;
}

export class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = assertLocalhostWsUrl(wsUrl);
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
  }

  async connect(timeoutMs = 5000) {
    if (typeof WebSocket !== "function") {
      throw new Error("Node.js >= 22 global WebSocket is required.");
    }
    this.ws = new WebSocket(this.wsUrl);
    this.ws.addEventListener("message", (event) => {
      let msg;
      try {
        msg = JSON.parse(typeof event.data === "string" ? event.data : String(event.data));
      } catch {
        return;
      }
      if (typeof msg.id === "number" && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else entry.resolve(msg.result);
      } else if (typeof msg.method === "string") {
        for (const fn of this.listeners) fn(msg);
      }
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`CDP connect timeout: ${this.wsUrl}`)), timeoutMs);
      this.ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      this.ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error(`CDP connect failed: ${this.wsUrl}`)); }, { once: true });
    });
  }

  onEvent(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  send(method, params = {}, timeoutMs = 8000) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("CDP WebSocket is not open."));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, awaitPromise = true) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise,
      returnByValue: true,
    });
    if (result?.exceptionDetails) {
      const err = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? "Eval error";
      return { ok: false, error: err };
    }
    return { ok: true, value: result?.result?.value };
  }

  close() {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error("CDP session closed."));
    }
    this.pending.clear();
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) this.ws.close();
  }
}

export async function withCdpSession(wsUrl, fn) {
  const session = new CdpSession(wsUrl);
  try {
    await session.connect();
    return await fn(session);
  } finally {
    session.close();
  }
}

export async function resolveTarget(port, { targetId, extensionId } = {}) {
  const targets = await fetchCdpTargets(port);
  if (targetId) {
    const match = targets.find((t) => t.id === targetId);
    if (!match?.webSocketDebuggerUrl) throw new Error(`Target "${targetId}" unavailable on port ${port}.`);
    return match;
  }
  const workers = targets.filter((t) => {
    if (!t.webSocketDebuggerUrl || typeof t.url !== "string") return false;
    const isExt = extensionId
      ? t.url.startsWith(`chrome-extension://${extensionId}/`)
      : t.url.startsWith("chrome-extension://");
    return isExt && (t.type === "service_worker" || t.type === "background_page");
  });
  if (extensionId && workers.length > 0) return workers[0];
  for (const worker of workers) {
    try {
      const name = await withCdpSession(worker.webSocketDebuggerUrl, async (cdp) => {
        const res = await cdp.evaluate("chrome?.runtime?.getManifest?.().name ?? null", false);
        return res.ok ? res.value : null;
      });
      if (name === "AntiLeak") return worker;
    } catch {
      // Skip unreachable worker.
    }
  }
  throw new Error(
    `AntiLeak service worker not found on 127.0.0.1:${port} (checked ${workers.length}). Start Chrome/Brave with --remote-debugging-port=${port} and load .output/chrome-mv3.`,
  );
}

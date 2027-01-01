import http from "node:http";
import { spawn } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || 8787);
const SECRET = process.env.SANDBOX_RUNNER_SECRET || "";
const IMAGE = process.env.SANDBOX_IMAGE || "aivink-sandbox:1";
const MAX_RUNNING = Number(process.env.SANDBOX_MAX_RUNNING || 2);
const IDLE_MS = 15 * 60 * 1000;
const EXPIRE_MS = 7 * 24 * 60 * 60 * 1000;
const COMMAND_TIMEOUT_MS = 120_000;
const MAX_OUTPUT = 64 * 1024;
const STATE_DIR = process.env.STATE_DIR || "/var/lib/aivink-runner";
const STATE_FILE = path.join(STATE_DIR, "state.json");
const states = new Map();

if (SECRET.length < 48) {
  console.error("SANDBOX_RUNNER_SECRET must contain at least 48 characters.");
  process.exit(1);
}

function keyFor(userId, chatId) {
  return createHash("sha256").update(userId + ":" + chatId).digest("hex").slice(0, 24);
}
function validId(value) {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{8,80}$/.test(value);
}
function equalSecret(value) {
  if (typeof value !== "string") return false;
  const a = Buffer.from(value);
  const b = Buffer.from(SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}
function docker(args, timeout = 30_000) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"], env: process.env });
    let stdout = "";
    let stderr = "";
    let killed = false;
    const timer = setTimeout(() => { killed = true; child.kill("SIGKILL"); }, timeout);
    child.stdout.on("data", chunk => { if (stdout.length < MAX_OUTPUT) stdout += chunk.toString("utf8").slice(0, MAX_OUTPUT - stdout.length); });
    child.stderr.on("data", chunk => { if (stderr.length < MAX_OUTPUT) stderr += chunk.toString("utf8").slice(0, MAX_OUTPUT - stderr.length); });
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => {
      clearTimeout(timer);
      if (killed) return reject(new Error("Docker operation timed out."));
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}
async function persist() {
  await mkdir(STATE_DIR, { recursive: true, mode: 0o700 });
  const temp = STATE_FILE + ".tmp";
  await writeFile(temp, JSON.stringify(Object.fromEntries(states)), { mode: 0o600 });
  await rename(temp, STATE_FILE);
}
async function loadState() {
  try {
    const parsed = JSON.parse(await readFile(STATE_FILE, "utf8"));
    for (const [key, value] of Object.entries(parsed)) {
      if (/^[a-f0-9]{24}$/.test(key) && value && Number.isFinite(value.lastUsed)) states.set(key, value);
    }
  } catch {}
}
async function inspectContainer(name) {
  const result = await docker(["inspect", "-f", "{{.State.Status}}|{{.HostConfig.NetworkMode}}", name], 8_000);
  if (result.code !== 0) return null;
  const [status, networkMode] = result.stdout.trim().split("|");
  return { status, networkMode };
}
let allocationQueue = Promise.resolve();
function withAllocationLock(task) {
  const next = allocationQueue.then(task, task);
  allocationQueue = next.then(() => undefined, () => undefined);
  return next;
}
async function ensureContainer(key) {
  return withAllocationLock(async () => {
  const name = "aivink-sbx-" + key;
  let container = await inspectContainer(name);
  // Migrate legacy no-network sandboxes while preserving their named workspace volume.
  if (container && container.networkMode === "none") {
    const removed = await docker(["rm", "-f", name], 12_000);
    if (removed.code !== 0) throw new Error("Could not recreate sandbox with network access: " + removed.stderr.slice(0, 300));
    container = null;
  }
  if (container === null) {
    const running = await docker(["ps", "-q", "--filter", "label=aivink.managed=true"]);
    if (running.stdout.trim().split("\n").filter(Boolean).length >= MAX_RUNNING) {
      throw new Error("Sandbox capacity is currently full. Stop another active sandbox or try again shortly.");
    }
    const volume = "aivink-work-" + key;
    const created = await docker([
      "run", "-d", "--name", name,
      "--label", "aivink.managed=true",
      "--label", "aivink.key=" + key,
      "--network", "bridge",
      "--cpus", "1",
      "--memory", "1g",
      "--memory-swap", "1g",
      "--pids-limit", "64",
      "--cap-drop", "ALL",
      "--security-opt", "no-new-privileges:true",
      "--read-only",
      "--tmpfs", "/tmp:rw,nosuid,nodev,noexec,size=128m",
      "--mount", "type=volume,src=" + volume + ",dst=/workspace",
      "--workdir", "/workspace",
      IMAGE, "/bin/sh", "-lc", "while :; do sleep 3600; done"
    ]);
    if (created.code !== 0) throw new Error("Could not create sandbox: " + created.stderr.slice(0, 500));
    container = { status: "running", networkMode: "bridge" };
  } else if (container.status !== "running") {
    const started = await docker(["start", name]);
    if (started.code !== 0) throw new Error("Could not start the existing sandbox: " + started.stderr.slice(0, 300));
  }
  states.set(key, { lastUsed: Date.now() });
  await persist();
  return name;
  });
}
function runCommand(name, command) {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", ["exec", "--workdir", "/workspace", name, "/bin/sh", "-lc", command], {
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let total = 0;
    let truncated = false;
    const collect = target => chunk => {
      const data = chunk.toString("utf8");
      total += Buffer.byteLength(data);
      if (target.value.length < MAX_OUTPUT) {
        const remaining = MAX_OUTPUT - target.value.length;
        if (Buffer.byteLength(data) > remaining) truncated = true;
        target.value += data.slice(0, remaining);
      } else truncated = true;
    };
    const out = { value: "" };
    const err = { value: "" };
    child.stdout.on("data", collect(out));
    child.stderr.on("data", collect(err));
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, COMMAND_TIMEOUT_MS);
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => {
      clearTimeout(timer);
      resolve({ exitCode: timedOut ? 124 : (code ?? 1), stdout: out.value, stderr: err.value, timedOut, truncated, outputBytes: total });
    });
  });
}
async function workspaceSize(name) {
  const result = await docker(["exec", name, "/usr/bin/du", "-sb", "/workspace"], 10_000);
  if (result.code !== 0) return 0;
  const size = Number(result.stdout.trim().split(/\s+/)[0]);
  return Number.isFinite(size) ? size : 0;
}
async function stopContainer(key) {
  const name = "aivink-sbx-" + key;
  await docker(["stop", "-t", "2", name], 8_000);
}
async function reap() {
  const now = Date.now();
  let changed = false;
  for (const [key, state] of states) {
    const age = now - state.lastUsed;
    if (age > EXPIRE_MS) {
      const name = "aivink-sbx-" + key;
      const volume = "aivink-work-" + key;
      await docker(["rm", "-f", name], 12_000).catch(() => {});
      await docker(["volume", "rm", volume], 12_000).catch(() => {});
      states.delete(key);
      changed = true;
    } else if (age > IDLE_MS) {
      await stopContainer(key).catch(() => {});
    }
  }
  if (changed) await persist();
}
await loadState();
setInterval(() => { reap().catch(error => console.error("reaper:", error)); }, 60_000).unref();

const server = http.createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  if (req.method === "GET" && req.url === "/health") return send(200, { ok: true, service: "aivink-sandbox-runner" });
  if (req.method !== "POST" || !["/v1/exec", "/v1/stop"].includes(req.url || "")) return send(404, { error: "Not found." });
  if (!equalSecret((req.headers.authorization || "").replace(/^Bearer\s+/i, ""))) return send(401, { error: "Unauthorized." });
  try {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk.toString("utf8");
      if (raw.length > 20_000) return send(413, { error: "Request too large." });
    }
    const body = JSON.parse(raw || "{}");
    if (!validId(body.userId) || !validId(body.chatId)) return send(400, { error: "Invalid sandbox identity." });
    const key = keyFor(body.userId, body.chatId);
    if (req.url === "/v1/stop") {
      await stopContainer(key);
      states.set(key, { lastUsed: Date.now() });
      await persist();
      return send(200, { ok: true, stopped: true });
    }
    if (typeof body.command !== "string" || !body.command.trim() || body.command.length > 12_000) {
      return send(400, { error: "Command must be non-empty and no longer than 12,000 characters." });
    }
    const name = await ensureContainer(key);
    const result = await runCommand(name, body.command);
    const size = await workspaceSize(name);
    if (size > 2 * 1024 * 1024 * 1024) {
      await docker(["exec", name, "/bin/sh", "-lc", "find /workspace -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +"], 20_000);
      return send(413, { error: "Workspace exceeded the 2 GB limit and was cleared. Reduce the files created by the command." });
    }
    states.set(key, { lastUsed: Date.now() });
    await persist();
    return send(200, { ok: true, ...result, workspaceBytes: size });
  } catch (error) {
    console.error("request failed:", error);
    return send(500, { error: error instanceof Error ? error.message.slice(0, 500) : "Sandbox operation failed." });
  }
});
server.listen(PORT, HOST, () => console.log("Aivink sandbox runner listening on " + HOST + ":" + PORT));

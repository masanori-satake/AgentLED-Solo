// AgentLED-Solo Kiro hook writer.
// Records ONLY state / time / session id / tool name into
// ~/.agent-led/kiro-<session>.json. Prompt bodies and tool arguments are
// never read into the record. Always answers {} so it never approves or
// blocks anything.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

let raw = "";
try { raw = fs.readFileSync(0, "utf8"); } catch {}
let e = {};
try { e = JSON.parse(raw || "{}"); } catch {}

const event = e.hook_event_name || process.argv[2] || "";
const sessionId = e.session_id || e.sessionId || "unknown";
const tool = e.tool_name || e.toolName || undefined;

const STATE = {
  UserPromptSubmit: "working",
  PreToolUse: "working",
  PermissionRequest: "waiting",
  PostToolUse: "working",
  Stop: "completed",
};
const state = STATE[event];
// The hook host may treat stderr as failure: never let an exception
// escape (stack trace on stderr, no "{}" on stdout). On failure, record
// only time/event/message in hook-error.log, like the Copilot writer.
try {
if (state) {
  const dir = path.join(os.homedir(), ".agent-led");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `kiro-${String(sessionId).replace(/[^A-Za-z0-9_-]/g, "_")}.json`);
  let prev = {};
  try { prev = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
  const now = Date.now();
  const rec = {
    agent: "kiro",
    sessionId: String(sessionId),
    state,
    since: prev.state === state && prev.since ? prev.since : now,
    updatedAt: now,
    ...(tool ? { tool: String(tool) } : {}),
    ...(e.cwd ? { label: path.basename(String(e.cwd)) } : {}),
    ...(state === "completed" && prev.since && prev.state !== "completed"
      ? { durationMs: now - prev.since }
      : {}),
  };
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(rec));
  fs.renameSync(tmp, file);
}
} catch (err) {
  try {
    const dir = path.join(os.homedir(), ".agent-led");
    fs.mkdirSync(dir, { recursive: true });
    const errFile = path.join(dir, "hook-error.log");
    try { if (fs.statSync(errFile).size > 65536) fs.writeFileSync(errFile, ""); } catch {}
    const msg = String((err && err.message) || err).slice(0, 200);
    fs.appendFileSync(errFile, `${new Date().toISOString()} ${event} ${msg}\n`);
  } catch {}
}
process.stdout.write("{}");

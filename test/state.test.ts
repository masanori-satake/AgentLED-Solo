import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyCopilotEvent,
  buildDisplay,
  effectiveState,
  COPILOT_COMPLETED_GUARD_MS,
  DEFAULT_OPTIONS,
  type SessionRecord,
} from "../src/state";

const NOW = 1_700_000_000_000;
const rec = (over: Partial<SessionRecord>): SessionRecord => ({
  agent: "kiro",
  sessionId: "sess_x",
  state: "working",
  since: NOW,
  updatedAt: NOW,
  ...over,
});

test("working stays working while events are fresh", () => {
  assert.equal(effectiveState(rec({}), NOW + 60_000), "working");
});

test("missing completion event falls back to idle, then disappears", () => {
  const r = rec({ agent: "copilot" });
  assert.equal(
    effectiveState(r, NOW + DEFAULT_OPTIONS.staleMs + 1),
    "idle",
  );
  assert.equal(
    effectiveState(r, NOW + DEFAULT_OPTIONS.staleMs * 4 + 1),
    null,
  );
});

test("completed lingers, then disappears", () => {
  const r = rec({ state: "completed" });
  assert.equal(effectiveState(r, NOW + 10_000), "completed");
  assert.equal(
    effectiveState(r, NOW + DEFAULT_OPTIONS.completedLingerMs + 1),
    null,
  );
});

test("copilot preToolUse silence is inferred as waiting", () => {
  const r = rec({ agent: "copilot", pendingToolSince: NOW });
  assert.equal(effectiveState(r, NOW + 5_000), "working");
  assert.equal(
    effectiveState(r, NOW + DEFAULT_OPTIONS.copilotWaitingInferMs),
    "waiting",
  );
  // Kiro reports waiting directly; no inference for it.
  const k = rec({ agent: "kiro", pendingToolSince: NOW });
  assert.equal(effectiveState(k, NOW + 60_000), "working");
});

test("overflow caps icons and counts +N, waiting first", () => {
  const records = [
    rec({ sessionId: "a", state: "idle" }),
    rec({ sessionId: "b", state: "working" }),
    rec({ sessionId: "c", state: "waiting" }),
    rec({ sessionId: "d", state: "working" }),
    rec({ sessionId: "e", state: "completed" }),
    rec({ sessionId: "f", state: "error" }),
  ];
  const model = buildDisplay(records, NOW, {
    ...DEFAULT_OPTIONS,
    maxIcons: 4,
  });
  assert.equal(model.shown.length, 4);
  assert.equal(model.overflow, 2);
  assert.equal(model.all.length, 6);
  assert.equal(model.shown[0].state, "waiting");
  assert.equal(model.shown[1].state, "error");
});

test("completed shows fixed duration, never counts up", () => {
  const { displayDurationMs } = require("../src/state");
  const done = { record: rec({ state: "completed", durationMs: 42_000 }), state: "completed" as const };
  assert.equal(displayDurationMs(done, NOW + 5_000), 42_000);
  assert.equal(displayDurationMs(done, NOW + 25_000), 42_000);
  const run = { record: rec({ state: "working" }), state: "working" as const };
  assert.equal(displayDurationMs(run, NOW + 7_000), 7_000);
});

test("agentStop then rename_chat preToolUse stays completed", () => {
  // Real sequence 2026-12-19: hostname run completed, then the internal
  // rename_chat tool fired and stuck the lamp on working.
  const working = rec({
    agent: "copilot",
    sessionId: "s1",
    state: "working",
    tool: "powershell",
  });
  const done = applyCopilotEvent(working, {
    event: "agentStop",
    sessionId: "s1",
    now: NOW + 40_000,
  });
  assert.equal(done?.state, "completed");
  assert.equal(done?.durationMs, 40_000);
  const after = applyCopilotEvent(done, {
    event: "preToolUse",
    sessionId: "s1",
    tool: "rename_chat",
    now: NOW + 42_000,
  });
  assert.equal(after, null); // ignored: completed record stands untouched
  assert.equal(
    effectiveState(done!, NOW + 42_000),
    "completed",
  );
  // rename_chat alone never creates a session either.
  assert.equal(
    applyCopilotEvent(null, {
      event: "preToolUse",
      sessionId: "s2",
      tool: "rename_chat",
      now: NOW,
    }),
    null,
  );
});

test("trailing tool events after agentStop do not revive working, prompt does", () => {
  const done = rec({
    agent: "copilot",
    sessionId: "s1",
    state: "completed",
    durationMs: 40_000,
  });
  assert.equal(
    applyCopilotEvent(done, {
      event: "preToolUse",
      sessionId: "s1",
      tool: "powershell",
      now: NOW + 5_000,
    }),
    null,
  );
  assert.equal(
    applyCopilotEvent(done, {
      event: "postToolUse",
      sessionId: "s1",
      tool: "powershell",
      now: NOW + 5_000,
    }),
    null,
  );
  // A real new request always revives working, even inside the guard.
  const again = applyCopilotEvent(done, {
    event: "userPromptSubmitted",
    sessionId: "s1",
    now: NOW + 6_000,
  });
  assert.equal(again?.state, "working");
  assert.equal(again?.since, NOW + 6_000);
  assert.equal(again?.durationMs, undefined);
  // Past the guard, a tool event is taken as a (prompt-missed) new run.
  const late = applyCopilotEvent(done, {
    event: "preToolUse",
    sessionId: "s1",
    tool: "powershell",
    now: NOW + COPILOT_COMPLETED_GUARD_MS + 1,
  });
  assert.equal(late?.state, "working");
  assert.equal(late?.pendingToolSince, NOW + COPILOT_COMPLETED_GUARD_MS + 1);
});

test("old idle sessions disappear instead of lingering", () => {
  const idle = rec({ agent: "copilot", state: "idle", tool: "powershell" });
  assert.equal(effectiveState(idle, NOW + 10_000), "idle");
  assert.equal(
    effectiveState(idle, NOW + DEFAULT_OPTIONS.idleLingerMs + 1),
    null,
  );
  // The stale-fallback idle also drops shortly after appearing.
  const stuck = rec({ agent: "copilot", state: "working" });
  assert.equal(
    effectiveState(stuck, NOW + DEFAULT_OPTIONS.staleMs + 1),
    "idle",
  );
  assert.equal(
    effectiveState(
      stuck,
      NOW + DEFAULT_OPTIONS.staleMs + DEFAULT_OPTIONS.idleLingerMs + 1,
    ),
    null,
  );
});

import {
  hookOwnership,
  installAction,
  removable,
  withMarker,
} from "../src/hooks";

test("hook config ownership: absent / marked / legacy / foreign", () => {
  assert.equal(hookOwnership(null), "absent");
  assert.equal(installAction(null), "create");
  const marked = JSON.stringify(withMarker({ version: 1, hooks: {} }));
  assert.equal(hookOwnership(marked), "ours");
  assert.equal(installAction(marked), "update");
  assert.equal(removable(marked), true);
  // 0.1.x legacy config: no marker, commands reference our writer.
  const legacy = JSON.stringify({
    version: 1,
    hooks: { agentStop: [{ type: "command", powershell: "powershell -File 'C:\\\\Users\\\\x\\\\.agent-led\\\\hooks\\\\agent-led-hook.ps1' -Event agentStop" }] },
  });
  assert.equal(hookOwnership(legacy), "ours");
  assert.equal(installAction(legacy), "update");
  const legacyKiro = JSON.stringify({
    version: "v1",
    hooks: [{ name: "agent-led-Stop", trigger: "Stop", action: { type: "command", command: 'node "C:\\\\Users\\\\x\\\\.agent-led\\\\hooks\\\\agent-led-hook.cjs" Stop' } }],
  });
  assert.equal(hookOwnership(legacyKiro), "ours");
  // Foreign config and broken JSON are never touched.
  const foreign = JSON.stringify({ version: 1, hooks: { agentStop: [{ type: "command", powershell: "echo hi" }] } });
  assert.equal(hookOwnership(foreign), "foreign");
  assert.equal(installAction(foreign), "skip-foreign");
  assert.equal(removable(foreign), false);
  assert.equal(hookOwnership("{not json"), "foreign");
  assert.equal(removable(null), false);
});

test("copilot event without sessionId never creates a phantom session", () => {
  // Real sequence 2026-12-19: just before the approval prompt, a
  // preToolUse payload without sessionId arrived and a second lamp
  // ("copilot unknown") appeared next to the real session.
  assert.equal(
    applyCopilotEvent(null, {
      event: "preToolUse",
      sessionId: "unknown",
      now: NOW,
    }),
    null,
  );
  assert.equal(
    applyCopilotEvent(null, {
      event: "preToolUse",
      sessionId: "",
      now: NOW,
    }),
    null,
  );
});

test("showAgents auto keeps each editor to its own agent", () => {
  // Hooks/state are shared: without filtering, the Kiro window blinks
  // for Copilot work in VS Code (pointed out 2026-12-19).
  const { agentsToShow, filterByAgents } = require("../src/state");
  assert.deepEqual(agentsToShow("auto", "Kiro"), ["kiro"]);
  assert.deepEqual(agentsToShow("auto", "Visual Studio Code"), ["copilot"]);
  assert.deepEqual(agentsToShow("all", "Kiro"), ["copilot", "kiro", "unknown"]);
  const recs = [
    rec({ agent: "copilot", sessionId: "c1" }),
    rec({ agent: "kiro", sessionId: "k1" }),
  ];
  assert.deepEqual(
    filterByAgents(recs, "auto", "Kiro").map((r: { sessionId: string }) => r.sessionId),
    ["k1"],
  );
  assert.equal(filterByAgents(recs, "all", "Kiro").length, 2);
});

test("completedUntilAck keeps completed lamp; waiting escalates at 3min", () => {
  const { isEscalatedWaiting } = require("../src/state");
  const done = rec({ state: "completed" });
  assert.equal(effectiveState(done, NOW + 10 * 60_000), null);
  assert.equal(
    effectiveState(done, NOW + 10 * 60_000, {
      ...require("../src/state").DEFAULT_OPTIONS,
      completedUntilAck: true,
    }),
    "completed",
  );
  const waiting = { record: rec({ state: "waiting" }), state: "waiting" as const };
  assert.equal(isEscalatedWaiting(waiting, NOW + 2 * 60_000), false);
  assert.equal(isEscalatedWaiting(waiting, NOW + 3 * 60_000), true);
});

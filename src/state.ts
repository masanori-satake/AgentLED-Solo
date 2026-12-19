// Pure state logic (no vscode import) so it can be unit-tested directly.

export type AgentKind = "copilot" | "kiro" | "unknown";
export type LedState = "working" | "waiting" | "completed" | "error" | "idle";

/** One JSON file per session under ~/.agent-led/, written by hook scripts.
 *  Only state / time / session id / tool name are recorded — never prompt
 *  bodies or tool arguments. */
export interface SessionRecord {
  agent: AgentKind;
  sessionId: string;
  state: LedState;
  /** epoch ms when the current state began */
  since: number;
  /** epoch ms of the last hook event */
  updatedAt: number;
  tool?: string;
  /** Copilot only: epoch ms of a preToolUse whose postToolUse has not arrived */
  pendingToolSince?: number;
  /** optional short label (workspace folder name etc.) */
  label?: string;
  /** completed only: how long the finished run took (ms). Displayed as-is;
   *  a stopped session must not count up. */
  durationMs?: number;
}

export interface LedOptions {
  maxIcons: number;
  completedLingerMs: number;
  staleMs: number;
  copilotWaitingInferMs: number;
  /** How long an idle (待機) session stays shown. Short on purpose: an
   *  idle lamp carries no news, and old sessions otherwise pile up
   *  (verified 2026-12-19: a finished session sat at 待機 0秒). */
  idleLingerMs: number;
  /** Keep the completed lamp until the user clicks it (acknowledges),
   *  instead of the timed linger. For returning from away: a completion
   *  that happened while you were gone should still be visible. */
  completedUntilAck?: boolean;
}

export const DEFAULT_OPTIONS: LedOptions = {
  maxIcons: 4,
  completedLingerMs: 30_000,
  staleMs: 15 * 60_000,
  copilotWaitingInferMs: 20_000,
  idleLingerMs: 60_000,
};

const PRIORITY: Record<LedState, number> = {
  waiting: 0,
  error: 1,
  working: 2,
  completed: 3,
  idle: 4,
};

export const STATE_LABEL: Record<LedState, string> = {
  working: "作業中",
  waiting: "承認待ち",
  completed: "完了",
  error: "エラー",
  idle: "待機",
};

/** Effective state at `now`, applying inference and timeouts. Returns null
 *  when the session should no longer be shown at all. */
export function effectiveState(
  rec: SessionRecord,
  now: number,
  opts: LedOptions = DEFAULT_OPTIONS,
): LedState | null {
  const silentMs = now - rec.updatedAt;
  switch (rec.state) {
    case "completed":
      if (opts.completedUntilAck) return "completed";
      // Linger a while, then disappear (duration undecided; configurable).
      return now - rec.since <= opts.completedLingerMs ? "completed" : null;
    case "error":
      return silentMs <= opts.staleMs ? "error" : null;
    case "idle":
      return silentMs <= opts.idleLingerMs ? "idle" : null;
    case "working":
    case "waiting": {
      // Completion events sometimes never arrive (verified with Copilot
      // 2026-12-19): fall back to idle after long silence, show that idle
      // only briefly, then drop so dead sessions do not accumulate.
      if (silentMs > opts.staleMs + opts.idleLingerMs) return null;
      if (silentMs > opts.staleMs) return "idle";
      // Copilot has no approval-wait event: a preToolUse with no matching
      // postToolUse for a while is treated as (inferred) waiting.
      if (
        rec.state === "working" &&
        rec.agent === "copilot" &&
        opts.copilotWaitingInferMs > 0 &&
        rec.pendingToolSince !== undefined &&
        now - rec.pendingToolSince >= opts.copilotWaitingInferMs
      ) {
        return "waiting";
      }
      return rec.state;
    }
  }
}

/** Copilot-internal tools whose pre/postToolUse must not move the lamp.
 *  rename_chat fires after agentStop to title the chat (verified
 *  2026-12-19): treating it as work flipped a completed session back to
 *  作業中 with no following postToolUse/agentStop, so the spinner stuck.
 *  Only tools with that evidence belong here. */
export const COPILOT_INTERNAL_TOOLS: ReadonlySet<string> = new Set([
  "rename_chat",
]);

/** After agentStop, tool events arriving within this window are treated
 *  as trailing bookkeeping, not a new run, and do not revive 作業中.
 *  Matches the completed linger: while the green lamp is up, only a real
 *  userPromptSubmitted starts work again. */
export const COPILOT_COMPLETED_GUARD_MS = 30_000;

const COPILOT_EVENT_STATE: Record<string, LedState> = {
  sessionStart: "idle",
  sessionEnd: "idle",
  userPromptSubmitted: "working",
  preToolUse: "working",
  postToolUse: "working",
  agentStop: "completed",
};

export interface CopilotEventInput {
  event: string;
  sessionId: string;
  tool?: string;
  label?: string;
  now: number;
}

/** Next record for a Copilot hook event, or null to write nothing
 *  (ignored event; the previous record stands untouched, so a completed
 *  lamp keeps its since/durationMs and lingers as intended).
 *  hooks/copilot/agent-led-hook.ps1 mirrors this logic — keep in sync. */
export function applyCopilotEvent(
  prev: SessionRecord | null,
  input: CopilotEventInput,
): SessionRecord | null {
  const state = COPILOT_EVENT_STATE[input.event];
  if (!state) return null;
  // Some Copilot hook payloads arrive without a sessionId (verified
  // 2026-12-19: a preToolUse just before the approval prompt). Writing
  // them under a placeholder id created a second, phantom lamp next to
  // the real session. An event that cannot name its session is ignored.
  if (!input.sessionId || input.sessionId === "unknown") return null;
  const isToolEvent =
    input.event === "preToolUse" || input.event === "postToolUse";
  if (isToolEvent && input.tool && COPILOT_INTERNAL_TOOLS.has(input.tool)) {
    return null;
  }
  if (
    isToolEvent &&
    prev?.state === "completed" &&
    input.now - prev.since <= COPILOT_COMPLETED_GUARD_MS
  ) {
    return null;
  }
  const rec: SessionRecord = {
    agent: "copilot",
    sessionId: input.sessionId,
    state,
    since:
      prev && prev.state === state && prev.since ? prev.since : input.now,
    updatedAt: input.now,
  };
  if (input.tool) rec.tool = input.tool;
  if (input.label) rec.label = input.label;
  else if (prev?.label) rec.label = prev.label;
  if (input.event === "preToolUse") rec.pendingToolSince = input.now;
  if (state === "completed" && prev?.since) {
    rec.durationMs =
      prev.state === "completed" && typeof prev.durationMs === "number"
        ? prev.durationMs
        : input.now - prev.since;
  }
  return rec;
}

export interface DisplaySession {
  record: SessionRecord;
  state: LedState;
}

export interface DisplayModel {
  shown: DisplaySession[];
  overflow: number;
  all: DisplaySession[];
}

/** Sort by attention priority, cap the icon row, count the overflow. */
export function buildDisplay(
  records: SessionRecord[],
  now: number,
  opts: LedOptions = DEFAULT_OPTIONS,
): DisplayModel {
  const all: DisplaySession[] = [];
  for (const record of records) {
    const state = effectiveState(record, now, opts);
    if (state !== null) all.push({ record, state });
  }
  all.sort(
    (a, b) =>
      PRIORITY[a.state] - PRIORITY[b.state] ||
      b.record.updatedAt - a.record.updatedAt,
  );
  const shown = all.slice(0, Math.max(1, opts.maxIcons));
  return { shown, overflow: all.length - shown.length, all };
}

/** Time shown next to a session: running/waiting count up from `since`;
 *  stopped states (completed/error/idle) show the fixed run duration when
 *  the writer recorded one, never a count-up after completion. */
export function displayDurationMs(s: DisplaySession, now: number): number {
  const r = s.record;
  if (s.state === "working" || s.state === "waiting") return now - r.since;
  if (typeof r.durationMs === "number") return r.durationMs;
  return Math.max(0, r.updatedAt - r.since);
}

export function formatElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}秒`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}分${sec % 60}秒`;
  return `${Math.floor(min / 60)}時間${min % 60}分`;
}

export function shortSessionId(id: string): string {
  const bare = id.replace(/^sess_/, "");
  return bare.length > 8 ? bare.slice(0, 8) : bare;
}

export type ShowAgents = "auto" | "all" | "copilot" | "kiro";

/** Which agent's sessions this editor shows. Hooks and state files are
 *  shared across editors, so without filtering the Kiro window blinks
 *  for Copilot work happening in VS Code and vice versa (pointed out
 *  2026-12-19: with both agents in daily use, a lamp moving for work
 *  in the other editor is impossible to make sense of). "auto" shows
 *  only the agent belonging to this editor; "all" restores the
 *  cross-editor view for people who want one lamp row for everything. */
export function agentsToShow(mode: ShowAgents, appName: string): AgentKind[] {
  switch (mode) {
    case "all":
      return ["copilot", "kiro", "unknown"];
    case "copilot":
      return ["copilot"];
    case "kiro":
      return ["kiro"];
    case "auto":
      return /kiro/i.test(appName) ? ["kiro"] : ["copilot"];
  }
}

export function filterByAgents(
  records: SessionRecord[],
  mode: ShowAgents,
  appName: string,
): SessionRecord[] {
  const show = new Set(agentsToShow(mode, appName));
  return records.filter((r) => show.has(r.agent));
}

/** Waiting this long counts as "kept waiting": the lamp escalates
 *  (faster, larger blink) so it registers at the edge of vision.
 *  3 minutes: approval waits are watched for 1-2 minutes, then people
 *  turn to other work (observed 2026-12-19). */
export const WAITING_ESCALATE_MS = 3 * 60_000;

export function isEscalatedWaiting(s: DisplaySession, now: number): boolean {
  return s.state === "waiting" && now - s.record.since >= WAITING_ESCALATE_MS;
}

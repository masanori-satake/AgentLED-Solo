import * as vscode from "vscode";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  agentsToShow,
  buildDisplay,
  filterByAgents,
  isEscalatedWaiting,
  displayDurationMs,
  formatElapsed,
  shortSessionId,
  STATE_LABEL,
  type DisplaySession,
  type LedOptions,
  type LedState,
  type SessionRecord,
  type ShowAgents,
} from "./state";
import { installAction, removable, withMarker, WRITER_FILES } from "./hooks";

const STATE_DIR = path.join(os.homedir(), ".agent-led");
function readOptions(): LedOptions {
  const cfg = vscode.workspace.getConfiguration("agentled");
  return {
    maxIcons: cfg.get<number>("maxLamps", 4),
    completedLingerMs: cfg.get<number>("completedLingerSeconds", 30) * 1000,
    staleMs: cfg.get<number>("idleAfterMinutes", 15) * 60_000,
    copilotWaitingInferMs:
      cfg.get<number>("copilotWaitingInferenceSeconds", 20) * 1000,
    idleLingerMs: cfg.get<number>("idleLingerSeconds", 60) * 1000,
    completedUntilAck: cfg.get<boolean>("completedUntilClick", false),
  };
}

function readRecords(): SessionRecord[] {
  let names: string[];
  try {
    names = fs.readdirSync(STATE_DIR);
  } catch {
    return [];
  }
  const records: SessionRecord[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    try {
      const raw = fs.readFileSync(path.join(STATE_DIR, name), "utf8");
      // PowerShell 5.1 Set-Content -Encoding utf8 writes a BOM; JSON.parse
      // rejects it, which hid every Copilot session (verified 2026-12-19).
      const rec = JSON.parse(raw.replace(/^\uFEFF/, "")) as SessionRecord;
      if (rec && typeof rec.sessionId === "string" && rec.sessionId !== "unknown" && rec.state) {
        records.push(rec);
      }
    } catch {
      // A half-written or stale file must never break the editor.
    }
  }
  return records;
}

/**
 * Status-bar lamps are emoji in a single item (2026-12-19). Codicon lamps
 * needed one item per lamp for separate colours, which made the spacing
 * too wide, and teal vs green codicons were hard to tell apart. Emoji
 * carry their own clearly separated colours and pack tightly. The white
 * circle and warning sign need the U+FE0F variation selector: without it
 * they render as narrow text glyphs and the status bar jitters while
 * blinking (verified on his PC, 2026-12-19). Frames are stepped by our
 * own timer, so the pulse looks identical in VS Code and Kiro.
 */
const WORKING_FRAMES = ["\u{1F535}", "\u{1FA75}"]; // blue / light blue pulse

function iconFor(state: LedState, frame: number, escalated = false): string {
  switch (state) {
    case "working":
      // 4 frames per step at 150ms = 600ms per step.
      return WORKING_FRAMES[Math.floor(frame / 4) % WORKING_FRAMES.length];
    case "waiting":
      if (escalated) {
        // Kept waiting: faster blink, visible peripherally.
        return frame % 4 < 2 ? "\u{1F7E0}" : "\u26AA\uFE0F";
      }
      // Slow blink: 4 frames on, 4 frames off at 150ms per frame.
      return frame % 8 < 4 ? "\u{1F7E0}" : "\u26AA\uFE0F";
    case "completed":
      return "\u{1F7E2}";
    case "error":
      // Triangle, not a circle: completed vs error must differ by shape,
      // not only by colour (colour-vision differences).
      return "\u26A0\uFE0F";
    case "idle":
      return "\u26AA\uFE0F";
  }
}

/** Plain-text lamp for the QuickPick label, where codicon syntax would
 *  show up literally. Static glyphs: no blinking, so width is not an issue. */
function labelIconFor(state: LedState): string {
  switch (state) {
    case "working":
      return "◐";
    case "waiting":
    case "completed":
      return "●";
    case "error":
      return "▲";
    case "idle":
      return "○";
  }
}

function tooltipLine(s: DisplaySession, now: number): string {
  const r = s.record;
  const name = r.label ?? shortSessionId(r.sessionId);
  const tool = r.tool ? ` / ${r.tool}` : "";
  const inferred =
    s.state === "waiting" && r.state === "working" ? "（推定）" : "";
  const escalated = isEscalatedWaiting(s, now) ? "・長く待っています" : "";
  return `- ${r.agent} ${name}: ${STATE_LABEL[s.state]}${inferred}${escalated}${tool}（${formatElapsed(displayDurationMs(s, now))}）`;
}

/** Are the hook configs + writer scripts in place? A fresh install has
 *  none, and a white lamp alone does not tell the user why nothing moves. */
function hooksInstalled(): boolean {
  const files = [
    path.join(os.homedir(), ".copilot", "hooks", "agent-led.json"),
    path.join(os.homedir(), ".kiro", "hooks", "agent-led.json"),
    path.join(STATE_DIR, "hooks", "agent-led-hook.ps1"),
    path.join(STATE_DIR, "hooks", "agent-led-hook.cjs"),
  ];
  return files.every((f) => fs.existsSync(f));
}

export function activate(context: vscode.ExtensionContext): void {
  const item = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    90,
  );
  item.command = "agentled.showSessions";
  item.name = "AgentLED-Solo";
  context.subscriptions.push(item);

  let frame = 0;
  // Completed lamps the user has clicked away (completedUntilClick).
  // Keyed by session + completion time so a later completion of the
  // same session shows again.
  const acknowledged = new Set<string>();
  const ackKey = (r: SessionRecord) => `${r.sessionId}@${r.since}`;
  let lastModel = buildDisplay([], Date.now(), readOptions());

  const render = () => {
    const now = Date.now();
    const mode = vscode.workspace
      .getConfiguration("agentled")
      .get<ShowAgents>("showAgents", "auto");
    const allRecords = readRecords();
    const records = filterByAgents(allRecords, mode, vscode.env.appName).filter(
      (r) => !(r.state === "completed" && acknowledged.has(ackKey(r))),
    );
    const hiddenCount = buildDisplay(
      allRecords.filter((r) => !records.includes(r)),
      now,
      readOptions(),
    ).all.length;
    const model = buildDisplay(records, now, readOptions());
    lastModel = model;
    if (model.all.length === 0) {
      // Always show one unlit lamp so the extension's presence is visible
      // before any session starts (requested 2026-12-19).
      item.text = "\u26AA\uFE0F";
      item.color = undefined;
      const lines = ["**AgentLED**"];
      if (!hooksInstalled()) {
        lines.push(
          "フックがまだ設置されていません。クリックして「フックを設置」を実行してください。",
        );
      } else {
        const agents = agentsToShow(mode, vscode.env.appName)
          .filter((a) => a !== "unknown")
          .map((a) => (a === "copilot" ? "Copilot" : "Kiro"))
          .join(" / ");
        lines.push(
          `セッションはありません。${agents} で新しいセッションを始めると、ここにランプが出ます。`,
        );
      }
      if (hiddenCount > 0) {
        lines.push(
          `他のエージェントのセッション ${hiddenCount} 件は設定 agentled.showAgents により表示していません。`,
        );
      }
      item.tooltip = new vscode.MarkdownString(lines.join("\n\n"));
      item.show();
      return;
    }
    const escalate = vscode.workspace
      .getConfiguration("agentled")
      .get<boolean>("escalateLongWaiting", true);
    const icons = model.shown
      .map((s) => iconFor(s.state, frame, escalate && isEscalatedWaiting(s, now)))
      .join("");
    item.text = model.overflow > 0 ? `${icons} +${model.overflow}` : icons;
    item.color = undefined;
    const lines = [
      "**AgentLED**",
      ...model.all.map((s) => tooltipLine(s, now)),
    ];
    if (hiddenCount > 0) {
      lines.push(
        `他のエージェントのセッション ${hiddenCount} 件は設定 agentled.showAgents により表示していません。`,
      );
    }
    if (!hooksInstalled()) {
      lines.push("フックが設置されていません（表示は古い記録の可能性があります）。");
    }
    item.tooltip = new vscode.MarkdownString(lines.join("\n\n"));
    item.show();
  };

  render();
  // Poll instead of fs.watch: simple, robust across editors/OSes, and the
  // waiting blink needs a timer anyway.
  const timer = setInterval(() => {
    frame++;
    render();
  }, 150);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("agentled")) render();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("agentled.showSessions", async () => {
      const now = Date.now();
      // Clicking the lamp acknowledges completed sessions: with
      // completedUntilClick they stay until this moment.
      for (const s of lastModel.all) {
        if (s.state === "completed") acknowledged.add(ackKey(s.record));
      }
      if (lastModel.all.length === 0) {
        if (!hooksInstalled()) {
          const choice = await vscode.window.showInformationMessage(
            "AgentLED: フックがまだ設置されていません。設置すると、Copilot / Kiro のセッション状態がランプに出ます。",
            "フックを設置",
          );
          if (choice === "フックを設置") {
            await installHooks(context);
            render();
          }
        } else {
          void vscode.window.showInformationMessage(
            "AgentLED: 表示中のセッションはありません。新しいセッションを始めるとランプが出ます。",
          );
        }
        return;
      }
      const pick = await vscode.window.showQuickPick(
        lastModel.all.map((s) => ({
          label: `${labelIconFor(s.state)} ${s.record.agent} ${s.record.label ?? shortSessionId(s.record.sessionId)}`,
          description: `${STATE_LABEL[s.state]}（${formatElapsed(displayDurationMs(s, now))}）`,
          session: s,
        })),
        { placeHolder: "セッション（選ぶとチャットビューを開きます）" },
      );
      if (pick) {
        // No official "open this session" API for Copilot/Kiro yet
        // (research 2026-12-14); opening the chat view is the current limit.
        await vscode.commands
          .executeCommand("workbench.action.chat.open")
          .then(undefined, () => undefined);
      }
    }),
    vscode.commands.registerCommand("agentled.installHooks", async () => {
      await installHooks(context);
      render();
    }),
    vscode.commands.registerCommand("agentled.uninstallHooks", async () => {
      await uninstallHooks();
      render();
    }),
    vscode.commands.registerCommand("agentled.clearStates", () => {
      try {
        for (const name of fs.readdirSync(STATE_DIR)) {
          if (name.endsWith(".json")) {
            fs.rmSync(path.join(STATE_DIR, name), { force: true });
          }
        }
      } catch {
        /* nothing to clear */
      }
      render();
    }),
  );
}

async function installHooks(context: vscode.ExtensionContext): Promise<void> {
  const hooksDest = path.join(STATE_DIR, "hooks");
  fs.mkdirSync(hooksDest, { recursive: true });
  const srcDir = path.join(context.extensionPath, "hooks");
  const copies: Array<[string, string]> = [
    [path.join(srcDir, "copilot", "agent-led-hook.ps1"), path.join(hooksDest, "agent-led-hook.ps1")],
    [path.join(srcDir, "kiro", "agent-led-hook.cjs"), path.join(hooksDest, "agent-led-hook.cjs")],
  ];
  for (const [src, dest] of copies) {
    fs.copyFileSync(src, dest);
  }

  const results: string[] = [];
  // Create when absent, update when the existing file is ours (marker or
  // legacy writer reference), never touch a foreign file. Updating is
  // what lets writer fixes reach already-installed users.
  const writeOwned = (dest: string, content: string, label: string) => {
    let existing: string | null = null;
    try {
      existing = fs.readFileSync(dest, "utf8");
    } catch {
      existing = null;
    }
    const action = installAction(existing);
    if (action === "skip-foreign") {
      results.push(
        `${label}: 既存ファイルが AgentLED のものではないため書いていません（${dest}）`,
      );
      return;
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, "utf8");
    results.push(
      action === "create"
        ? `${label}: 設置しました（${dest}）`
        : `${label}: 更新しました（${dest}）`,
    );
  };

  const psHook = path.join(hooksDest, "agent-led-hook.ps1");
  const copilotEvents = [
    "sessionStart",
    "sessionEnd",
    "userPromptSubmitted",
    "preToolUse",
    "postToolUse",
    "agentStop",
  ];
  const copilotConfig = withMarker({
    version: 1,
    hooks: Object.fromEntries(
      copilotEvents.map((ev) => [
        ev,
        [
          {
            type: "command",
            // `& '...ps1'` was blocked by execution policy on the test PC and
            // wrote nothing; the Bypass -File form worked (2026-12-19).
            powershell: `powershell -NoProfile -ExecutionPolicy Bypass -File '${psHook}' -Event ${ev}`,
            timeoutSec: 10,
          },
        ],
      ]),
    ),
  });
  writeOwned(
    path.join(os.homedir(), ".copilot", "hooks", "agent-led.json"),
    JSON.stringify(copilotConfig, null, 2) + "\n",
    "Copilot",
  );

  const kiroScript = path.join(hooksDest, "agent-led-hook.cjs");
  const kiroTriggers = [
    "UserPromptSubmit",
    "PreToolUse",
    "PermissionRequest",
    "PostToolUse",
    "Stop",
  ];
  const kiroConfig = withMarker({
    version: "v1",
    hooks: kiroTriggers.map((trigger) => ({
      name: `agent-led-${trigger}`,
      trigger,
      action: {
        type: "command",
        command: `node "${kiroScript}" ${trigger}`,
      },
    })),
  });
  writeOwned(
    path.join(os.homedir(), ".kiro", "hooks", "agent-led.json"),
    JSON.stringify(kiroConfig, null, 2) + "\n",
    "Kiro",
  );

  void vscode.window.showInformationMessage(
    `AgentLED フック設置: ${results.join(" / ")}。新しいセッションから有効です。`,
  );
}

export function deactivate(): void {
  /* subscriptions dispose everything */
}

/** Remove hook configs and writer scripts this extension installed.
 *  Foreign files (no marker, no writer reference) are left untouched.
 *  State files under ~/.agent-led/ are kept; clear them separately. */
async function uninstallHooks(): Promise<void> {
  const results: string[] = [];
  const configs: Array<[string, string]> = [
    [path.join(os.homedir(), ".copilot", "hooks", "agent-led.json"), "Copilot"],
    [path.join(os.homedir(), ".kiro", "hooks", "agent-led.json"), "Kiro"],
  ];
  for (const [dest, label] of configs) {
    let existing: string | null = null;
    try {
      existing = fs.readFileSync(dest, "utf8");
    } catch {
      existing = null;
    }
    if (existing === null) {
      results.push(`${label}: 設定ファイルはありません`);
    } else if (removable(existing)) {
      fs.rmSync(dest, { force: true });
      results.push(`${label}: 設定ファイルを削除しました（${dest}）`);
    } else {
      results.push(
        `${label}: 既存ファイルが AgentLED のものではないため残しました（${dest}）`,
      );
    }
  }
  const hooksDest = path.join(STATE_DIR, "hooks");
  let removedWriters = 0;
  for (const name of WRITER_FILES) {
    const dest = path.join(hooksDest, name);
    if (fs.existsSync(dest)) {
      fs.rmSync(dest, { force: true });
      removedWriters++;
    }
  }
  results.push(`ライター: ${removedWriters} 件削除しました`);
  void vscode.window.showInformationMessage(
    `AgentLED フック取り外し: ${results.join(" / ")}。新しいセッションから有効です。`,
  );
}

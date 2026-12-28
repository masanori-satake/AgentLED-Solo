import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HOOK_MARKER,
  HOOK_MARKER_KEY,
  hookOwnership,
  installAction,
  removable,
  withMarker,
} from "../src/hooks";

test("absent file (null) is absent, created on install, not removable", () => {
  assert.equal(hookOwnership(null), "absent");
  assert.equal(installAction(null), "create");
  assert.equal(removable(null), false);
});

test("marked config is ours, updated on install, removable", () => {
  const marked = JSON.stringify(withMarker({ version: 1, hooks: {} }));
  assert.equal(hookOwnership(marked), "ours");
  assert.equal(installAction(marked), "update");
  assert.equal(removable(marked), true);
});

test("legacy 0.1.x configs referencing writer scripts are ours", () => {
  // 旧形式（0.1.x）の互換性を検証するため、WRITER_FILES 定数ではなく当時のファイル名を固定する。
  const legacyPs1 = JSON.stringify({
    version: 1,
    hooks: {
      agentStop: [
        {
          type: "command",
          powershell: "powershell -File 'C:\\\\Users\\\\x\\\\.agent-led\\\\hooks\\\\agent-led-hook.ps1' -Event agentStop",
        },
      ],
    },
  });
  assert.equal(hookOwnership(legacyPs1), "ours");
  assert.equal(installAction(legacyPs1), "update");
  assert.equal(removable(legacyPs1), true);

  const legacyCjs = JSON.stringify({
    version: "v1",
    hooks: [
      {
        name: "agent-led-Stop",
        trigger: "Stop",
        action: {
          type: "command",
          command: 'node "C:\\\\Users\\\\x\\\\.agent-led\\\\hooks\\\\agent-led-hook.cjs" Stop',
        },
      },
    ],
  });
  assert.equal(hookOwnership(legacyCjs), "ours");
  assert.equal(installAction(legacyCjs), "update");
  assert.equal(removable(legacyCjs), true);
});

test("foreign config without marker or writer script is skipped and not removable", () => {
  const foreign = JSON.stringify({
    version: 1,
    hooks: { agentStop: [{ type: "command", powershell: "echo hi" }] },
  });
  assert.equal(hookOwnership(foreign), "foreign");
  assert.equal(installAction(foreign), "skip-foreign");
  assert.equal(removable(foreign), false);

  const wrongManagedBy = JSON.stringify({
    [HOOK_MARKER_KEY]: { managedBy: "someone-else", schema: 1 },
    version: 1,
  });
  assert.equal(hookOwnership(wrongManagedBy), "foreign");

  const nonObjectMarker = JSON.stringify({
    [HOOK_MARKER_KEY]: "agentled-solo",
    version: 1,
  });
  assert.equal(hookOwnership(nonObjectMarker), "foreign");

  assert.equal(hookOwnership("null"), "foreign");
  assert.equal(hookOwnership("123"), "foreign");
  assert.equal(hookOwnership('"hello"'), "foreign");
});

test("unparseable JSON is treated as foreign and never touched", () => {
  for (const raw of ["{not json", "", "   ", "// agent-led-hook.ps1 not json"]) {
    assert.equal(hookOwnership(raw), "foreign");
    assert.equal(installAction(raw), "skip-foreign");
    assert.equal(removable(raw), false);
  }
});

test("JSON with UTF-8 BOM is parsed for ownership", () => {
  const markedBom = `\uFEFF${JSON.stringify(withMarker({ version: 1, hooks: {} }))}`;
  assert.equal(hookOwnership(markedBom), "ours");
  assert.equal(installAction(markedBom), "update");
  assert.equal(removable(markedBom), true);

  // 旧形式（0.1.x）の互換性を検証するため、当時のファイル名を固定する。
  const legacyBom = `\uFEFF${JSON.stringify({
    version: 1,
    command: "node agent-led-hook.cjs",
  })}`;
  assert.equal(hookOwnership(legacyBom), "ours");
  assert.equal(installAction(legacyBom), "update");
  assert.equal(removable(legacyBom), true);

  const foreignBom = `\uFEFF${JSON.stringify({ version: 1, hooks: {} })}`;
  assert.equal(hookOwnership(foreignBom), "foreign");
  assert.equal(installAction(foreignBom), "skip-foreign");
  assert.equal(removable(foreignBom), false);
});

test("withMarker adds marker without mutating the original object", () => {
  const original: Record<string, unknown> = { version: 1, hooks: { agentStop: [] } };
  const result = withMarker(original);

  assert.notEqual(result, original);
  assert.equal(HOOK_MARKER_KEY in original, false);
  assert.deepEqual(original, { version: 1, hooks: { agentStop: [] } });
  assert.deepEqual(result[HOOK_MARKER_KEY], HOOK_MARKER);
  assert.notEqual(result[HOOK_MARKER_KEY], HOOK_MARKER);
  assert.equal(result.version, 1);
  assert.deepEqual(result.hooks, { agentStop: [] });
});

// Hook config ownership logic (no vscode import) so it can be unit-tested.
//
// Install must be able to UPDATE configs this extension wrote earlier
// (writer fixes have to reach installed users), but must never touch a
// file someone else wrote. Ownership is decided by an explicit marker
// written into new configs, with a legacy fallback: configs written by
// 0.1.x have no marker but reference our writer scripts by name.

export const HOOK_MARKER_KEY = "_agentled";
export const HOOK_MARKER = {
  managedBy: "agentled-solo",
  schema: 1,
} as const;

/** Writer script file names this extension installs under ~/.agent-led/hooks/. */
export const WRITER_FILES = ["agent-led-hook.ps1", "agent-led-hook.cjs"] as const;

export type HookOwnership = "absent" | "ours" | "foreign";

/** Decide whether an existing hook config file is ours to update/remove.
 *  `content` is the file text, or null when the file does not exist. */
export function hookOwnership(content: string | null): HookOwnership {
  if (content === null) return "absent";
  let parsed: unknown;
  try {
    parsed = JSON.parse(content.replace(/^\uFEFF/, ""));
  } catch {
    return "foreign"; // unparseable: not something we wrote; leave it alone
  }
  if (parsed && typeof parsed === "object") {
    const marker = (parsed as Record<string, unknown>)[HOOK_MARKER_KEY];
    if (
      marker &&
      typeof marker === "object" &&
      (marker as Record<string, unknown>).managedBy === HOOK_MARKER.managedBy
    ) {
      return "ours";
    }
  }
  // Legacy (0.1.x) configs: no marker, but every command points at our
  // writer script. A foreign config that merely mentions the name in a
  // comment could false-positive; the dedicated file name agent-led.json
  // plus the script reference makes that acceptable, and updating only
  // rewrites that one file.
  if (WRITER_FILES.some((name) => content.includes(name))) return "ours";
  return "foreign";
}

export type InstallAction = "create" | "update" | "skip-foreign";

/** What install should do with one hook config file. */
export function installAction(content: string | null): InstallAction {
  switch (hookOwnership(content)) {
    case "absent":
      return "create";
    case "ours":
      return "update";
    case "foreign":
      return "skip-foreign";
  }
}

/** Whether uninstall may delete this hook config file. */
export function removable(content: string | null): boolean {
  return hookOwnership(content) === "ours";
}

/** Stamp the ownership marker into a config object before writing it. */
export function withMarker<T extends Record<string, unknown>>(config: T): T {
  return { [HOOK_MARKER_KEY]: { ...HOOK_MARKER }, ...config };
}

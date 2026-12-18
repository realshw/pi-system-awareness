import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

/** Runs execFile as a promise; detection commands must not block the event loop. */
export const exec = promisify(execFile);

/** Returns true on native Windows; WSL reports linux and is treated as Linux. */
export function isWindows(): boolean {
  return process.platform === "win32";
}

export async function succeeds(file: string, args: string[]): Promise<boolean> {
  try {
    await exec(file, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads merged global and project settings; a trusted project's `awareness.scratch` overrides the
 * user value and changes where the agent writes scratch files.
 */
export function scratchSetting(pi: ExtensionAPI): unknown {
  const group = (pi.getSettings() as Record<string, unknown>).awareness;
  return typeof group === "object" && group !== null ? (group as Record<string, unknown>).scratch : undefined;
}

export function warn(ctx: ExtensionContext, message: string) {
  if (ctx.hasUI) {
    ctx.ui.notify(message, "warning");
  } else {
    process.stderr.write(`awareness: ${message}\n`);
  }
}

export function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

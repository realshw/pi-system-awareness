import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { isWindows, succeeds, warn } from "./shared.ts";

const SESSION = "cowork";
const AGENT_DIR = getAgentDir();
const BASH_SCRIPT = join(AGENT_DIR, "new-tmux-session.sh");
const PWSH_SCRIPT = join(AGENT_DIR, "new-tmux-session.ps1");
const MUX = isWindows() ? "psmux" : "tmux";
const SHELL = isWindows() ? "pwsh" : "bash";

function creation(mux: string): { file: string; args: string[]; script?: string } {
  if (isWindows() && existsSync(PWSH_SCRIPT)) {
    return {
      file: SHELL,
      args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", PWSH_SCRIPT],
      script: PWSH_SCRIPT,
    };
  }

  // Run the POSIX script with bash; it needs neither a shebang nor an executable bit.
  if (!isWindows() && existsSync(BASH_SCRIPT)) {
    return { file: SHELL, args: [BASH_SCRIPT], script: BASH_SCRIPT };
  }

  return { file: mux, args: ["new-session", "-d", "-s", SESSION] };
}

async function ensureSession(ctx: ExtensionContext): Promise<string | undefined> {
  if (!(await succeeds(MUX, ["-V"]))) {
    warn(ctx, `Skipping tmux: ${MUX} is not on PATH.`);
    return undefined;
  }

  if (await succeeds(MUX, ["has-session", "-t", SESSION])) {
    return MUX;
  }

  const { file, args, script } = creation(MUX);
  // A script that will not run gets its own warning; any other creation failure falls through to the
  // session check below.
  if (!(await succeeds(file, args)) && script) {
    warn(ctx, `Cannot run ${script}.`);
    return undefined;
  }

  if (await succeeds(MUX, ["has-session", "-t", SESSION])) {
    return MUX;
  }

  warn(ctx, `Cannot create ${MUX} session "${SESSION}".`);
  return undefined;
}

export async function prepareAwarenessTmux(ctx: ExtensionContext): Promise<string[] | undefined> {
  const mux = await ensureSession(ctx);
  if (!mux) {
    return undefined;
  }

  return [
    `Use ${mux} session "${SESSION}" for background and interactive shell work.`,
    `Check what is running in a ${mux} pane before sending keys; it can run any program.`,
  ];
}

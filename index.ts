import { execFile } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";

type Guidelines = string[];
type Prepare = () => Guidelines | undefined | Promise<Guidelines | undefined>;

/** Runs execFile as a promise; detection commands must not block the event loop. */
const exec = promisify(execFile);

/** Returns true on native Windows; WSL reports linux and is treated as Linux. */
function isWindows(): boolean {
  return process.platform === "win32";
}

async function succeeds(file: string, args: string[]): Promise<boolean> {
  try {
    await exec(file, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

async function guidelineIfAvailable(file: string, args: string[], text: string): Promise<string | undefined> {
  return (await succeeds(file, args)) ? text : undefined;
}

function warn(ctx: ExtensionContext, message: string) {
  if (ctx.hasUI) {
    ctx.ui.notify(message, "warning");
  } else {
    process.stderr.write(`awareness: ${message}\n`);
  }
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Reads merged global and project settings; a trusted project's `awareness.scratch` overrides the
 * user value and changes where the agent writes scratch files.
 */
function scratchSetting(pi: ExtensionAPI): unknown {
  const group = (pi.getSettings() as Record<string, unknown>).awareness;
  return typeof group === "object" && group !== null ? (group as Record<string, unknown>).scratch : undefined;
}

function isTermux(): boolean {
  return Boolean(process.env.TERMUX_VERSION);
}

function parseOsRelease(text: string): string {
  const fields = new Map<string, string>();
  for (const line of text.split("\n")) {
    const match = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (match) {
      fields.set(match[1], match[2].replace(/^["']|["']$/g, ""));
    }
  }

  const pretty = fields.get("PRETTY_NAME");
  if (pretty) {
    return pretty;
  }

  const name = fields.get("NAME");
  if (!name) {
    throw new Error("/etc/os-release has no NAME.");
  }
  const version = fields.get("VERSION_ID");
  return version ? `${name} ${version}` : name;
}

async function detectDistro(): Promise<string> {
  return parseOsRelease(await readFile("/etc/os-release", "utf8"));
}

async function elevation(windows: boolean, termux: boolean): Promise<string | undefined> {
  if (windows) {
    return guidelineIfAvailable("gsudo", ["--version"], "Use gsudo directly for privileged commands.");
  }

  if (termux) {
    return guidelineIfAvailable(
      "su",
      ["-c", "true"],
      "Use su -c '<command>' for privileged commands; this phone is rooted.",
    );
  }

  return guidelineIfAvailable(
    "sudo",
    ["-n", "true"],
    "Use sudo directly for privileged commands; it is passwordless here.",
  );
}

async function systemGuidelines(): Promise<Guidelines> {
  const windows = isWindows();
  // Windows and Android lack /etc/os-release.
  const termux = isTermux();
  const os = windows ? "Windows" : termux ? "Termux on Android" : await detectDistro();

  const device = termux ? "phone" : windows ? "PC" : "machine";

  const guidelines = [`Use this ${device}'s native package manager and filesystem layout (${os}).`];

  if (windows) {
    guidelines.push("Use PowerShell commands to change the registry; they work even when Registry Editor is disabled.");
  }

  if (!windows) {
    const mktemp = await guidelineIfAvailable(
      "mktemp",
      ["-u", "-t", "awareness.XXXXXX"],
      "Use mktemp to create temporary files or directories.",
    );
    if (mktemp) {
      guidelines.push(mktemp);
    }
  }

  const elevate = await elevation(windows, termux);
  if (elevate) {
    guidelines.push(elevate);
  }

  return guidelines;
}

const SCRATCH_SETTING = "awareness.scratch";

function scratchGuidelines(ctx: ExtensionContext, value: unknown): Guidelines | undefined {
  if (typeof value !== "string" || value.trim() === "") {
    warn(ctx, `No "${SCRATCH_SETTING}" setting; set an absolute path in settings.json.`);
    return undefined;
  }

  const candidate = value.trim();
  // Also rejects a Windows path on this platform; creating one here would leave a directory
  // named like the path in whatever working directory the agent happens to run.
  if (!isAbsolute(candidate)) {
    warn(ctx, `Ignoring ${SCRATCH_SETTING} "${candidate}": not an absolute path on this platform.`);
    return undefined;
  }

  try {
    mkdirSync(candidate, { recursive: true });
  } catch (error) {
    warn(ctx, `Cannot create ${SCRATCH_SETTING} "${candidate}": ${reason(error)}`);
    return undefined;
  }

  return [
    `Use ${candidate} for scratch and temporary work files.`,
    `Create a separate subdirectory under ${candidate} for each task.`,
    `Access existing scratch files under ${candidate} only when the user asks.`,
  ];
}

const SESSION = "cowork";
const AGENT_DIR = getAgentDir();
const BASH_SCRIPT = join(AGENT_DIR, "new-tmux-session.sh");
const PWSH_SCRIPT = join(AGENT_DIR, "new-tmux-session.ps1");
const MUX = isWindows() ? "psmux" : "tmux";
const SHELL = isWindows() ? "pwsh" : "bash";

function sessionCreation(mux: string): { file: string; args: string[]; script?: string } {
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

  const { file, args, script } = sessionCreation(MUX);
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

async function tmuxGuidelines(ctx: ExtensionContext): Promise<Guidelines | undefined> {
  const mux = await ensureSession(ctx);
  if (!mux) {
    return undefined;
  }

  return [
    `Use ${mux} session "${SESSION}" for background and interactive shell work.`,
    `Check what is running in a ${mux} pane before sending keys; it can run any program.`,
  ];
}

function dateGuidelines(now = new Date()): Guidelines {
  const date = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(now);

  const timeZone = new Intl.DateTimeFormat("en-US", { timeZoneName: "short" })
    .formatToParts(now)
    .find((part) => part.type === "timeZoneName")?.value;

  return [`The current date is ${date}${timeZone ? ` (${timeZone})` : ""}.`];
}

async function detectAll(pi: ExtensionAPI, ctx: ExtensionContext): Promise<Guidelines> {
  const checks: [label: string, prepare: Prepare][] = [
    ["awareness.system", () => systemGuidelines()],
    ["awareness.scratch", () => scratchGuidelines(ctx, scratchSetting(pi))],
    ["awareness.tmux", () => tmuxGuidelines(ctx)],
    ["awareness.date", () => dateGuidelines()],
  ];

  const results = await Promise.all(
    checks.map(async ([label, prepare]) => {
      try {
        return await prepare();
      } catch (error) {
        warn(ctx, `Cannot read ${label}: ${reason(error)}`);
        return undefined;
      }
    }),
  );
  return results.flatMap((guidelines) => guidelines ?? []);
}

export default function (pi: ExtensionAPI) {
  // Detection, including the date, is cached for this loaded instance so the system prompt stays
  // stable for prompt caching.
  let ready: Promise<Guidelines> | undefined;

  pi.on("before_agent_start", async (event, ctx) => {
    ready ??= detectAll(pi, ctx);
    const guidelines = await ready;
    if (guidelines.length > 0) {
      event.systemPromptOptions.promptGuidelines.push(...guidelines);
    }
  });
}

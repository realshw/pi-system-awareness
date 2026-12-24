import { readFile } from "node:fs/promises";
import { isWindows, succeeds } from "./shared.ts";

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

async function guideline(file: string, args: string[], text: string): Promise<string | undefined> {
  return (await succeeds(file, args)) ? text : undefined;
}

async function elevation(windows: boolean, termux: boolean): Promise<string | undefined> {
  if (windows) {
    return guideline("gsudo", ["--version"], "Use gsudo directly for privileged commands.");
  }

  if (termux) {
    return guideline("su", ["-c", "true"], "Use su -c '<command>' for privileged commands; this phone is rooted.");
  }

  return guideline("sudo", ["-n", "true"], "Use sudo directly for privileged commands; it is passwordless here.");
}

export async function prepareAwarenessSystem(): Promise<string[] | undefined> {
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
    const mktemp = await guideline(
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

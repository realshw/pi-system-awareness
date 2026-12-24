import { mkdirSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { reason, warn } from "./shared.ts";

const SETTING = "awareness.scratch";

export function prepareAwarenessScratch(ctx: ExtensionContext, value: unknown): string[] | undefined {
  if (typeof value !== "string" || value.trim() === "") {
    warn(ctx, `No "${SETTING}" setting; set an absolute path in settings.json.`);
    return undefined;
  }

  const candidate = value.trim();
  // Also rejects a Windows path on this platform; creating one here would leave a directory
  // named like the path in whatever working directory the agent happens to run.
  if (!isAbsolute(candidate)) {
    warn(ctx, `Ignoring ${SETTING} "${candidate}": not an absolute path on this platform.`);
    return undefined;
  }

  try {
    mkdirSync(candidate, { recursive: true });
  } catch (error) {
    warn(ctx, `Cannot create ${SETTING} "${candidate}": ${reason(error)}`);
    return undefined;
  }

  return [
    `Use ${candidate} for scratch and temporary work files.`,
    `Create a separate subdirectory under ${candidate} for each task.`,
  ];
}

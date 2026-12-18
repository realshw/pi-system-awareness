import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { prepareAwarenessDate } from "./awareness-date.ts";
import { prepareAwarenessScratch } from "./awareness-scratch.ts";
import { prepareAwarenessSystem } from "./awareness-system.ts";
import { prepareAwarenessTmux } from "./awareness-tmux.ts";
import { reason, scratchSetting, warn } from "./shared.ts";

type Prepare = () => string[] | undefined | Promise<string[] | undefined>;

async function detectAll(pi: ExtensionAPI, ctx: ExtensionContext): Promise<string[]> {
  const run = async (label: string, prepare: Prepare) => {
    try {
      return await prepare();
    } catch (error) {
      warn(ctx, `Cannot read ${label}: ${reason(error)}`);
      return undefined;
    }
  };

  const results = await Promise.all([
    run("awareness.system", () => prepareAwarenessSystem()),
    run("awareness.scratch", () => prepareAwarenessScratch(ctx, scratchSetting(pi))),
    run("awareness.tmux", () => prepareAwarenessTmux(ctx)),
    run("awareness.date", () => prepareAwarenessDate()),
  ]);
  return results.flatMap((guidelines) => guidelines ?? []);
}

export default function (pi: ExtensionAPI) {
  // Detection, including the date, is cached for this loaded instance so the system prompt stays
  // stable for prompt caching.
  let ready: Promise<string[]> | undefined;

  pi.on("before_agent_start", async (event, ctx) => {
    ready ??= detectAll(pi, ctx);
    const guidelines = await ready;
    if (guidelines.length > 0) {
      event.systemPromptOptions.promptGuidelines.push(...guidelines);
    }
  });
}

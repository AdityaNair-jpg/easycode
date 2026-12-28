import { setTimeout as sleep } from "node:timers/promises";
import { APICallError, type LanguageModel } from "ai";

// Per-minute limits clear within a minute. Anything longer is a daily or a
// spending limit, where waiting doesn't help.
const MAX_WAIT_SECONDS = 70;
const MAX_WAITS = 8;
// So that agents that hit the limit together don't all come back together
const MAX_SPREAD_MS = 3_000;

// How long the provider asks to wait, or null when waiting won't help
export function getWaitSeconds(error: unknown): number | null {
  if (!APICallError.isInstance(error) || error.statusCode !== 429) return null;

  const body = `${error.message} ${error.responseBody ?? ""}`;
  if (/per ?day/i.test(body)) return null;

  const hint =
    error.responseHeaders?.["retry-after"] ??
    // Gemini only says it in the message
    body.match(/retry in ([\d.]+)s/i)?.[1];
  const seconds = hint === undefined ? NaN : Number(hint);
  return seconds >= 0 && seconds <= MAX_WAIT_SECONDS ? seconds : null;
};

// The SDK gives up on a rate limit after a few seconds. A free Gemini key
// allows 15 requests a minute, which a team of agents uses up right away.
export function waitOutRateLimits(
  model: LanguageModel,
  // Gets the time it goes on, and null once it does
  onPause: (until: number | null) => Promise<void>,
): LanguageModel {
  if (typeof model === "string") return model;

  const callModel = async (options: { abortSignal?: AbortSignal }) => {
    for (let waits = 0; ; waits++) {
      try {
        const result = await model.doStream(options as never);
        if (waits > 0) await onPause(null);
        return result;
      } catch (error) {
        const seconds = getWaitSeconds(error);
        if (seconds === null || waits === MAX_WAITS) throw error;

        const waitMs = seconds * 1000 + Math.random() * MAX_SPREAD_MS;
        await onPause(Date.now() + waitMs);
        await sleep(waitMs, undefined, { signal: options.abortSignal });
      }
    }
  };

  return new Proxy(model, {
    get: (target, key) => {
      if (key === "doStream") return callModel;
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
};

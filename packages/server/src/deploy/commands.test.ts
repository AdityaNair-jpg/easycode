import { describe, expect, test } from "bun:test";
import { answerApproval, openApproval } from "./approvals";
import { getRunningCommands, startCommand, stopCommand, waitForCommand } from "./commands";
import { deployEnvironment } from "./environment";

const cwd = import.meta.dirname;
const start = (command: string, sessionId = "a") => {
  const started = startCommand({ sessionId, command, cwd });
  if ("error" in started) throw new Error(started.error);
  return started.id;
};

describe("commands", () => {
  test("report output and exit code", async () => {
    const id = start("echo out; echo err >&2; exit 3");
    const report = await waitForCommand({ sessionId: "a", id, seconds: 20 });
    expect(report).toMatchObject({ status: "finished", exitCode: 3 });
    expect(report?.output).toContain("out");
    expect(report?.output).toContain("err");
  }, 30_000);

  test("outlast the wait, and can be checked again", async () => {
    const id = start("echo begin; sleep 3; echo end");
    expect(await waitForCommand({ sessionId: "a", id, seconds: 1 })).toMatchObject({ status: "running" });
    expect(getRunningCommands("a").map((command) => command.id)).toContain(id);
    const report = await waitForCommand({ sessionId: "a", id, seconds: 20 });
    expect(report).toMatchObject({ status: "finished", exitCode: 0 });
    expect(report?.output).toContain("end");
  }, 30_000);

  test("keep running when the reply is interrupted", async () => {
    const id = start("sleep 3; echo survived");
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    const report = await waitForCommand({ sessionId: "a", id, seconds: 20, signal: controller.signal });
    expect(report?.status).toBe("running");
    expect((await waitForCommand({ sessionId: "a", id, seconds: 20 }))?.output).toContain("survived");
  }, 30_000);

  test("stop together with what they started", async () => {
    const id = start("sleep 60 & sleep 60; echo never");
    await waitForCommand({ sessionId: "a", id, seconds: 1 });
    const report = await stopCommand("a", id);
    expect(report?.status).toBe("finished");
    expect(report?.output).not.toContain("never");
    expect(report!.seconds).toBeLessThan(25);
  }, 40_000);

  test("belong to one session", async () => {
    const id = start("sleep 1");
    expect(await waitForCommand({ sessionId: "b", id, seconds: 0 })).toBeNull();
    expect(await stopCommand("b", id)).toBeNull();
    expect(getRunningCommands("b")).toEqual([]);
    await waitForCommand({ sessionId: "a", id, seconds: 20 });
  }, 30_000);

  test("keep the end of long output", async () => {
    const id = start("for i in $(seq 1 60000); do echo line $i; done; echo last");
    const report = await waitForCommand({ sessionId: "a", id, seconds: 25 });
    expect(report?.output).toContain("last");
    expect(report?.output).toContain("earlier characters left out");
    expect(report!.output.length).toBeLessThan(17_000);
  }, 30_000);

  test("don't see easyCode's own variables", () => {
    const env = deployEnvironment({ DATABASE_URL: "easycode's", CLERK_SECRET_KEY: "x", HOME: "/home/me" });
    expect(env.HOME).toBe("/home/me");
    // Only checkable where easyCode has a .env
    if (process.env.CLERK_SECRET_KEY) {
      expect(env.DATABASE_URL).toBeUndefined();
      expect(env.CLERK_SECRET_KEY).toBeUndefined();
    }
  });
});

describe("approvals", () => {
  test("resolve with the user's answer, once", async () => {
    const { approvalId, answer } = openApproval("a");
    expect(answerApproval("a", approvalId, true)).toBe(true);
    expect(await answer).toBe(true);
    expect(answerApproval("a", approvalId, true)).toBe(false);
  });

  test("can't be answered from another session", async () => {
    const { approvalId, answer } = openApproval("a");
    expect(answerApproval("b", approvalId, true)).toBe(false);
    answerApproval("a", approvalId, false);
    expect(await answer).toBe(false);
  });

  test("count as refused when the reply is interrupted", async () => {
    const controller = new AbortController();
    const { approvalId, answer } = openApproval("a", controller.signal);
    controller.abort();
    expect(await answer).toBe(false);
    expect(answerApproval("a", approvalId, true)).toBe(false);
    expect(await openApproval("a", controller.signal).answer).toBe(false);
  });
});

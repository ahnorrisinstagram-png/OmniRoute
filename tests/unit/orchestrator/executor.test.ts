import test from "node:test";
import assert from "node:assert/strict";
import { createPlan, addSteps, getPlan, listSteps } from "../../../src/lib/db/orchestrator.ts";
import { runPlan, type OrchestratorDeps } from "../../../src/lib/orchestrator/executor.ts";

function makeDeps(overrides: Partial<OrchestratorDeps> = {}): OrchestratorDeps {
  return {
    runCompletion: async (_model, prompt) => ({ content: `completed: ${prompt}` }),
    runSkill: async (skillName) => ({ skill: skillName, ok: true }),
    runMcpTool: async (serverId, toolName) => ({ serverId, toolName, ok: true }),
    ...overrides,
  };
}

test("runPlan executes every step in order and marks the plan completed", async () => {
  const plan = createPlan({ goal: "test goal", model: "m" });
  addSteps(plan.id, [
    { description: "step 1", actionType: "completion", input: { prompt: "a" } },
    { description: "step 2", actionType: "skill", actionRef: "web_search", input: { q: "x" } },
    { description: "step 3", actionType: "mcp_tool", actionRef: "srv-1:echo", input: {} },
  ]);

  const result = await runPlan(plan.id, makeDeps());

  assert.equal(result.status, "completed");
  assert.equal(result.completedSteps, 3);
  assert.equal(result.totalSteps, 3);
  assert.equal(getPlan(plan.id).status, "completed");

  const steps = listSteps(plan.id);
  assert.ok(steps.every((s) => s.status === "completed"));
  assert.deepEqual(steps[1].output, { skill: "web_search", ok: true });
  assert.deepEqual(steps[2].output, { serverId: "srv-1", toolName: "echo", ok: true });
});

test("runPlan stops at the first failing step and marks the plan failed", async () => {
  const plan = createPlan({ goal: "test goal", model: "m" });
  addSteps(plan.id, [
    { description: "step 1", actionType: "completion" },
    { description: "step 2 (fails)", actionType: "skill", actionRef: "broken_skill" },
    { description: "step 3 (never runs)", actionType: "completion" },
  ]);

  const deps = makeDeps({
    runSkill: async () => {
      throw new Error("skill exploded");
    },
  });

  const result = await runPlan(plan.id, deps);

  assert.equal(result.status, "failed");
  assert.equal(result.completedSteps, 1);
  assert.equal(result.failedStepId, listSteps(plan.id)[1].id);
  assert.equal(getPlan(plan.id).status, "failed");
  assert.match(getPlan(plan.id).errorMessage ?? "", /skill exploded/);

  const steps = listSteps(plan.id);
  assert.equal(steps[0].status, "completed");
  assert.equal(steps[1].status, "failed");
  assert.equal(steps[2].status, "pending"); // never reached
});

test("runPlan resumes from the first pending step on a second call", async () => {
  const plan = createPlan({ goal: "test goal", model: "m" });
  addSteps(plan.id, [
    { description: "step 1", actionType: "completion" },
    { description: "step 2", actionType: "completion" },
  ]);

  let calls = 0;
  const countingDeps = makeDeps({
    runCompletion: async () => {
      calls++;
      return { content: "ok" };
    },
  });

  // First run fails on step 2.
  const failingDeps: OrchestratorDeps = {
    ...countingDeps,
    runCompletion: async (model, prompt) => {
      calls++;
      if (calls === 2) throw new Error("transient failure");
      return { content: "ok" };
    },
  };
  const first = await runPlan(plan.id, failingDeps);
  assert.equal(first.status, "failed");
  assert.equal(calls, 2);

  // Re-run with working deps: step 1 (already completed) must NOT re-execute.
  const second = await runPlan(plan.id, countingDeps);
  assert.equal(second.status, "completed");
  assert.equal(calls, 3); // only step 2 re-ran, not step 1 again
});

test("runPlan throws for an unknown plan id", async () => {
  await assert.rejects(() => runPlan("does-not-exist", makeDeps()), /Plan not found/);
});

test("runPlan on an already-completed plan is a no-op that reports completed", async () => {
  const plan = createPlan({ goal: "test goal", model: "m" });
  addSteps(plan.id, [{ description: "step 1", actionType: "completion" }]);

  await runPlan(plan.id, makeDeps());
  const result = await runPlan(plan.id, makeDeps());

  assert.equal(result.status, "completed");
});

test("runPlan throws when an mcp_tool step has a malformed actionRef", async () => {
  const plan = createPlan({ goal: "test goal", model: "m" });
  addSteps(plan.id, [
    { description: "bad ref", actionType: "mcp_tool", actionRef: "no-colon-here" },
  ]);

  const result = await runPlan(plan.id, makeDeps());
  assert.equal(result.status, "failed");
  assert.match(getPlan(plan.id).errorMessage ?? "", /invalid actionRef/);
});

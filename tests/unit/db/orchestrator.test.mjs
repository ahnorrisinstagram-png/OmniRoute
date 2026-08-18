import { test } from "node:test";
import assert from "node:assert";

test("orchestrator DB module exports expected functions", async () => {
  const mod = await import("../../../src/lib/db/orchestrator.ts");
  assert.equal(typeof mod.createPlan, "function");
  assert.equal(typeof mod.addSteps, "function");
  assert.equal(typeof mod.getPlan, "function");
  assert.equal(typeof mod.listPlans, "function");
  assert.equal(typeof mod.listSteps, "function");
  assert.equal(typeof mod.updatePlanStatus, "function");
  assert.equal(typeof mod.updateStepStatus, "function");
});

test("createPlan + addSteps + listSteps round-trip", async () => {
  const { createPlan, addSteps, listSteps, getPlan } =
    await import("../../../src/lib/db/orchestrator.ts");

  const plan = createPlan({ goal: "write a haiku", model: "gpt-4o-mini", apiKeyId: "key-1" });
  assert.equal(plan.status, "pending");
  assert.equal(plan.goal, "write a haiku");

  const steps = addSteps(plan.id, [
    {
      description: "draft the haiku",
      actionType: "completion",
      input: { prompt: "write a haiku" },
    },
    { description: "polish it", actionType: "completion", input: { prompt: "polish" } },
  ]);
  assert.equal(steps.length, 2);
  assert.equal(steps[0].stepIndex, 0);
  assert.equal(steps[1].stepIndex, 1);

  const loaded = listSteps(plan.id);
  assert.equal(loaded.length, 2);
  assert.deepEqual(
    loaded.map((s) => s.status),
    ["pending", "pending"]
  );

  assert.deepEqual(getPlan(plan.id), plan);
  assert.equal(getPlan("does-not-exist"), null);
});

test("updatePlanStatus and updateStepStatus persist changes", async () => {
  const { createPlan, addSteps, listSteps, getPlan, updatePlanStatus, updateStepStatus } =
    await import("../../../src/lib/db/orchestrator.ts");

  const plan = createPlan({ goal: "goal", model: "m" });
  const [step] = addSteps(plan.id, [{ description: "d", actionType: "completion" }]);

  updateStepStatus(step.id, "completed", { output: { content: "done" } });
  const [reloaded] = listSteps(plan.id);
  assert.equal(reloaded.status, "completed");
  assert.deepEqual(reloaded.output, { content: "done" });

  updatePlanStatus(plan.id, "completed");
  assert.equal(getPlan(plan.id).status, "completed");
});

test("listPlans filters by apiKeyId and respects limit", async () => {
  const { createPlan, listPlans } = await import("../../../src/lib/db/orchestrator.ts");

  createPlan({ goal: "a", model: "m", apiKeyId: "filter-key" });
  createPlan({ goal: "b", model: "m", apiKeyId: "filter-key" });
  createPlan({ goal: "c", model: "m", apiKeyId: "other-key" });

  const filtered = listPlans("filter-key", 50);
  assert.ok(filtered.every((p) => p.apiKeyId === "filter-key"));
  assert.ok(filtered.length >= 2);

  const limited = listPlans("filter-key", 1);
  assert.equal(limited.length, 1);
});

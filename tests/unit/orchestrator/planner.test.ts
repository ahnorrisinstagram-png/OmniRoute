import test from "node:test";
import assert from "node:assert/strict";
import { buildPlannerPrompt, parsePlanResponse } from "../../../src/lib/orchestrator/planner.ts";

test("buildPlannerPrompt embeds the goal", () => {
  const prompt = buildPlannerPrompt("ship the release notes");
  assert.match(prompt, /=== GOAL ===\nship the release notes/);
});

test("parsePlanResponse parses a bare JSON array", () => {
  const text = JSON.stringify([
    { description: "step one", actionType: "completion", input: { prompt: "hi" } },
  ]);
  const steps = parsePlanResponse(text);
  assert.equal(steps.length, 1);
  assert.equal(steps[0].description, "step one");
  assert.equal(steps[0].actionType, "completion");
});

test("parsePlanResponse parses a fenced JSON array with surrounding prose", () => {
  const text = [
    "Here is the plan:",
    "```json",
    JSON.stringify([{ description: "d", actionType: "skill", actionRef: "web_search" }]),
    "```",
    "Let me know if you want changes.",
  ].join("\n");
  const steps = parsePlanResponse(text);
  assert.equal(steps.length, 1);
  assert.equal(steps[0].actionType, "skill");
  assert.equal(steps[0].actionRef, "web_search");
});

test("parsePlanResponse drops invalid entries but keeps valid ones", () => {
  const text = JSON.stringify([
    { description: "valid", actionType: "completion" },
    { actionType: "completion" }, // missing description
    { description: "bad type", actionType: "not-a-real-type" },
  ]);
  const steps = parsePlanResponse(text);
  assert.equal(steps.length, 1);
  assert.equal(steps[0].description, "valid");
});

test("parsePlanResponse throws when there is no JSON array at all", () => {
  assert.throws(
    () => parsePlanResponse("I refuse to make a plan."),
    /did not contain a JSON array/
  );
});

test("parsePlanResponse throws on malformed JSON", () => {
  assert.throws(() => parsePlanResponse("[{not valid json}]"), /malformed JSON/);
});

test("parsePlanResponse throws when every entry is invalid", () => {
  const text = JSON.stringify([{ foo: "bar" }]);
  assert.throws(() => parsePlanResponse(text), /no valid steps/);
});

test("parsePlanResponse throws when the JSON is an object, not an array", () => {
  const text = JSON.stringify({ description: "not an array" });
  assert.throws(() => parsePlanResponse(text), /not contain a JSON array/);
});

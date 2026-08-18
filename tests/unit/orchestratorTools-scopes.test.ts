import test from "node:test";
import assert from "node:assert/strict";

import { evaluateToolScopes } from "../../open-sse/mcp-server/scopeEnforcement.ts";

test("orchestrator tools — enforcement disabled allows any", () => {
  const result = evaluateToolScopes("omniroute_orchestrator_create_plan", [], false);
  assert.equal(result.allowed, true);
});

test("orchestrator tools — write:orchestrator required for create_plan/run/cancel_plan", () => {
  for (const name of [
    "omniroute_orchestrator_create_plan",
    "omniroute_orchestrator_run",
    "omniroute_orchestrator_cancel_plan",
  ]) {
    const denied = evaluateToolScopes(name, ["read:orchestrator"], true, ["write:orchestrator"]);
    assert.equal(denied.allowed, false, `${name} should require write:orchestrator`);

    const allowed = evaluateToolScopes(name, ["write:orchestrator"], true, ["write:orchestrator"]);
    assert.equal(allowed.allowed, true, `${name} should be allowed with write:orchestrator`);
  }
});

test("orchestrator tools — read:orchestrator required for get_plan/list_plans", () => {
  for (const name of ["omniroute_orchestrator_get_plan", "omniroute_orchestrator_list_plans"]) {
    const denied = evaluateToolScopes(name, ["write:orchestrator"], true, ["read:orchestrator"]);
    assert.equal(denied.allowed, false, `${name} should require read:orchestrator`);

    const allowed = evaluateToolScopes(name, ["read:orchestrator"], true, ["read:orchestrator"]);
    assert.equal(allowed.allowed, true, `${name} should be allowed with read:orchestrator`);
  }
});

test("orchestrator tools — wildcard * grants everything", () => {
  const result = evaluateToolScopes("omniroute_orchestrator_run", ["*"], true, [
    "write:orchestrator",
  ]);
  assert.equal(result.allowed, true);
});

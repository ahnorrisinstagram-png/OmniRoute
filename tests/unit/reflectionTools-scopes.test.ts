import test from "node:test";
import assert from "node:assert/strict";

import { evaluateToolScopes } from "../../open-sse/mcp-server/scopeEnforcement.ts";

test("reflection tool — enforcement disabled allows any", () => {
  const result = evaluateToolScopes("omniroute_reflect", [], false);
  assert.equal(result.allowed, true);
});

test("reflection tool — execute:completions required", () => {
  const denied = evaluateToolScopes("omniroute_reflect", ["read:health"], true, [
    "execute:completions",
  ]);
  assert.equal(denied.allowed, false);
  assert.ok(denied.missing.includes("execute:completions"));

  const allowed = evaluateToolScopes("omniroute_reflect", ["execute:completions"], true, [
    "execute:completions",
  ]);
  assert.equal(allowed.allowed, true);
});

test("reflection tool — wildcard execute:* covers execute:completions", () => {
  const result = evaluateToolScopes("omniroute_reflect", ["execute:*"], true, [
    "execute:completions",
  ]);
  assert.equal(result.allowed, true);
});

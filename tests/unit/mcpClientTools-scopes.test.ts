import test from "node:test";
import assert from "node:assert/strict";

import { evaluateToolScopes } from "../../open-sse/mcp-server/scopeEnforcement.ts";

test("mcp client tools — enforcement disabled allows any", () => {
  const result = evaluateToolScopes("omniroute_mcp_client_list_servers", [], false);
  assert.equal(result.allowed, true);
});

test("mcp client tools — read:mcp_client required for list_servers", () => {
  const denied = evaluateToolScopes("omniroute_mcp_client_list_servers", ["read:health"], true, [
    "read:mcp_client",
  ]);
  assert.equal(denied.allowed, false);
  assert.ok(denied.missing.includes("read:mcp_client"));

  const allowed = evaluateToolScopes(
    "omniroute_mcp_client_list_servers",
    ["read:mcp_client"],
    true,
    ["read:mcp_client"]
  );
  assert.equal(allowed.allowed, true);
});

test("mcp client tools — wildcard read:* covers read:mcp_client", () => {
  const result = evaluateToolScopes("omniroute_mcp_client_list_tools", ["read:*"], true, [
    "read:mcp_client",
  ]);
  assert.equal(result.allowed, true);
});

test("mcp client tools — write:mcp_client required for add_server/connect/disconnect/remove_server", () => {
  for (const name of [
    "omniroute_mcp_client_add_server",
    "omniroute_mcp_client_connect",
    "omniroute_mcp_client_disconnect",
    "omniroute_mcp_client_remove_server",
  ]) {
    const denied = evaluateToolScopes(name, ["read:mcp_client"], true, ["write:mcp_client"]);
    assert.equal(denied.allowed, false, `${name} should require write:mcp_client`);

    const allowed = evaluateToolScopes(name, ["write:mcp_client"], true, ["write:mcp_client"]);
    assert.equal(allowed.allowed, true, `${name} should be allowed with write:mcp_client`);
  }
});

test("mcp client tools — execute:mcp_client required for call_tool", () => {
  const denied = evaluateToolScopes("omniroute_mcp_client_call_tool", ["write:mcp_client"], true, [
    "execute:mcp_client",
  ]);
  assert.equal(denied.allowed, false);

  const allowed = evaluateToolScopes(
    "omniroute_mcp_client_call_tool",
    ["execute:mcp_client"],
    true,
    ["execute:mcp_client"]
  );
  assert.equal(allowed.allowed, true);
});

test("mcp client tools — wildcard * grants everything", () => {
  const result = evaluateToolScopes("omniroute_mcp_client_call_tool", ["*"], true, [
    "execute:mcp_client",
  ]);
  assert.equal(result.allowed, true);
});

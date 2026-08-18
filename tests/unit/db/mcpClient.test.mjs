import { test } from "node:test";
import assert from "node:assert";

test("mcpClient DB module exports expected functions", async () => {
  const mod = await import("../../../src/lib/db/mcpClient.ts");
  assert.equal(typeof mod.listMcpClientServers, "function");
  assert.equal(typeof mod.getMcpClientServer, "function");
  assert.equal(typeof mod.addMcpClientServer, "function");
  assert.equal(typeof mod.removeMcpClientServer, "function");
  assert.equal(typeof mod.setMcpClientServerEnabled, "function");
});

test("add/list/remove round-trip for a stdio server", async () => {
  const { listMcpClientServers, addMcpClientServer, removeMcpClientServer, getMcpClientServer } =
    await import("../../../src/lib/db/mcpClient.ts");

  const before = listMcpClientServers().length;

  const server = addMcpClientServer({
    name: "test-server",
    transport: "stdio",
    command: "node",
    args: ["fake-mcp-server.js"],
    enabled: true,
  });

  assert.ok(server.id);
  assert.equal(server.name, "test-server");
  assert.equal(listMcpClientServers().length, before + 1);
  assert.deepEqual(getMcpClientServer(server.id), server);

  const removed = removeMcpClientServer(server.id);
  assert.equal(removed, true);
  assert.equal(getMcpClientServer(server.id), null);
  assert.equal(listMcpClientServers().length, before);
});

test("setMcpClientServerEnabled toggles enabled and returns null for unknown id", async () => {
  const { addMcpClientServer, setMcpClientServerEnabled, removeMcpClientServer } =
    await import("../../../src/lib/db/mcpClient.ts");

  const server = addMcpClientServer({
    name: "toggle-server",
    transport: "http",
    url: "https://example.invalid/mcp",
    enabled: true,
  });

  const disabled = setMcpClientServerEnabled(server.id, false);
  assert.equal(disabled.enabled, false);

  const unknown = setMcpClientServerEnabled("does-not-exist", true);
  assert.equal(unknown, null);

  removeMcpClientServer(server.id);
});

test("removeMcpClientServer returns false for unknown id", async () => {
  const { removeMcpClientServer } = await import("../../../src/lib/db/mcpClient.ts");
  assert.equal(removeMcpClientServer("does-not-exist"), false);
});

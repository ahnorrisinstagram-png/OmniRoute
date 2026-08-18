import test from "node:test";
import assert from "node:assert/strict";
import {
  connectMcpClientServer,
  disconnectMcpClientServer,
  isMcpClientServerConnected,
  getMcpClientServerTools,
  callMcpClientTool,
  __setMcpClientFactoryForTests,
  __resetMcpClientManagerForTests,
  McpClientError,
} from "../../../src/lib/mcpClient/manager.ts";
import type { McpClientServerConfig } from "../../../src/lib/mcpClient/types.ts";

const FAKE_TOOLS = [{ name: "echo", description: "Echoes input" }];

function makeFakeFactory() {
  const closeCalls: string[] = [];
  const connectCalls: unknown[] = [];
  return {
    factory: {
      createClient: () => ({
        connect: async (transport: unknown) => {
          connectCalls.push(transport);
        },
        listTools: async () => ({ tools: FAKE_TOOLS }),
        callTool: async (params: { name: string; arguments?: Record<string, unknown> }) => ({
          content: [{ type: "text", text: `called ${params.name}` }],
        }),
        close: async () => {
          closeCalls.push("closed");
        },
      }),
      createStdioTransport: (command: string, args: string[]) => ({ kind: "stdio", command, args }),
      createHttpTransport: (url: string) => ({ kind: "http", url }),
    },
    closeCalls,
    connectCalls,
  };
}

function stdioServer(overrides: Partial<McpClientServerConfig> = {}): McpClientServerConfig {
  return {
    id: "srv-1",
    name: "Test Server",
    transport: "stdio",
    command: "node",
    args: ["server.js"],
    enabled: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

test("connectMcpClientServer connects, discovers tools, and caches the connection", async () => {
  __resetMcpClientManagerForTests();
  const { factory } = makeFakeFactory();
  __setMcpClientFactoryForTests(factory);

  const server = stdioServer();
  const { tools } = await connectMcpClientServer(server);

  assert.deepEqual(tools, FAKE_TOOLS);
  assert.equal(isMcpClientServerConnected(server.id), true);
  assert.deepEqual(getMcpClientServerTools(server.id), FAKE_TOOLS);

  __resetMcpClientManagerForTests();
});

test("connectMcpClientServer is idempotent — second call reuses the cached connection", async () => {
  __resetMcpClientManagerForTests();
  const { factory, connectCalls } = makeFakeFactory();
  __setMcpClientFactoryForTests(factory);

  const server = stdioServer();
  await connectMcpClientServer(server);
  await connectMcpClientServer(server);

  assert.equal(connectCalls.length, 1);

  __resetMcpClientManagerForTests();
});

test("connectMcpClientServer throws when stdio server has no command", async () => {
  __resetMcpClientManagerForTests();
  const { factory } = makeFakeFactory();
  __setMcpClientFactoryForTests(factory);

  const server = stdioServer({ command: undefined });
  await assert.rejects(() => connectMcpClientServer(server), McpClientError);

  __resetMcpClientManagerForTests();
});

test("callMcpClientTool rejects when server is not connected", async () => {
  __resetMcpClientManagerForTests();
  await assert.rejects(() => callMcpClientTool("unknown-server", "echo", {}), McpClientError);
});

test("callMcpClientTool rejects when tool is not exposed by the server", async () => {
  __resetMcpClientManagerForTests();
  const { factory } = makeFakeFactory();
  __setMcpClientFactoryForTests(factory);

  const server = stdioServer();
  await connectMcpClientServer(server);

  await assert.rejects(() => callMcpClientTool(server.id, "not-a-real-tool", {}), McpClientError);

  __resetMcpClientManagerForTests();
});

test("callMcpClientTool forwards to the underlying client for a known tool", async () => {
  __resetMcpClientManagerForTests();
  const { factory } = makeFakeFactory();
  __setMcpClientFactoryForTests(factory);

  const server = stdioServer();
  await connectMcpClientServer(server);

  const result = await callMcpClientTool(server.id, "echo", { text: "hi" });
  assert.deepEqual(result, { content: [{ type: "text", text: "called echo" }] });

  __resetMcpClientManagerForTests();
});

test("disconnectMcpClientServer closes the client and clears cached state", async () => {
  __resetMcpClientManagerForTests();
  const { factory, closeCalls } = makeFakeFactory();
  __setMcpClientFactoryForTests(factory);

  const server = stdioServer();
  await connectMcpClientServer(server);
  const disconnected = await disconnectMcpClientServer(server.id);

  assert.equal(disconnected, true);
  assert.equal(closeCalls.length, 1);
  assert.equal(isMcpClientServerConnected(server.id), false);
  assert.equal(getMcpClientServerTools(server.id), null);

  __resetMcpClientManagerForTests();
});

test("disconnectMcpClientServer returns false for an already-disconnected server", async () => {
  __resetMcpClientManagerForTests();
  const disconnected = await disconnectMcpClientServer("never-connected");
  assert.equal(disconnected, false);
});

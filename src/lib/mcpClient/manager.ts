import type { McpClientServerConfig, McpClientToolInfo } from "./types";

// Minimal shape of the pieces of @modelcontextprotocol/sdk's Client we use, so this
// module can be unit-tested with a fake factory instead of spawning real processes.
export interface McpClientHandle {
  connect(transport: unknown): Promise<void>;
  listTools(): Promise<{ tools: McpClientToolInfo[] }>;
  callTool(params: { name: string; arguments?: Record<string, unknown> }): Promise<unknown>;
  close(): Promise<void>;
}

export interface McpClientFactory {
  createClient(): McpClientHandle;
  createStdioTransport(command: string, args: string[], env?: Record<string, string>): unknown;
  createHttpTransport(url: string, headers?: Record<string, string>): unknown;
}

async function defaultFactory(): Promise<McpClientFactory> {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const { StreamableHTTPClientTransport } =
    await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  return {
    createClient: () =>
      new Client(
        { name: "omniroute-mcp-client", version: "1.0.0" },
        { capabilities: {} }
      ) as unknown as McpClientHandle,
    createStdioTransport: (command, args, env) => {
      const baseEnv: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) {
        if (value !== undefined) baseEnv[key] = value;
      }
      return new StdioClientTransport({
        command,
        args,
        env: env ? { ...baseEnv, ...env } : baseEnv,
      });
    },
    createHttpTransport: (url, headers) =>
      new StreamableHTTPClientTransport(new URL(url), {
        requestInit: headers ? { headers } : undefined,
      }),
  };
}

interface ActiveConnection {
  client: McpClientHandle;
  tools: McpClientToolInfo[];
  connectedAt: string;
}

// One process (dashboard server, MCP stdio process, etc.) keeps its own live
// connections in memory — connections are not shared across processes and do not
// survive a restart. `mcpClientServers` (src/lib/db/mcpClient.ts) is what persists.
const activeConnections = new Map<string, ActiveConnection>();

let factoryOverride: McpClientFactory | null = null;

/** Test-only hook: inject a fake factory instead of the real SDK. */
export function __setMcpClientFactoryForTests(factory: McpClientFactory | null): void {
  factoryOverride = factory;
}

async function getFactory(): Promise<McpClientFactory> {
  return factoryOverride ?? (await defaultFactory());
}

export class McpClientError extends Error {}

export async function connectMcpClientServer(
  config: McpClientServerConfig
): Promise<{ tools: McpClientToolInfo[] }> {
  const existing = activeConnections.get(config.id);
  if (existing) return { tools: existing.tools };

  const factory = await getFactory();
  const client = factory.createClient();

  const transport =
    config.transport === "stdio"
      ? factory.createStdioTransport(requireField(config, "command"), config.args ?? [], config.env)
      : factory.createHttpTransport(requireField(config, "url"), config.headers);

  await client.connect(transport);
  const { tools } = await client.listTools();

  activeConnections.set(config.id, {
    client,
    tools,
    connectedAt: new Date().toISOString(),
  });

  return { tools };
}

function requireField<K extends keyof McpClientServerConfig>(
  config: McpClientServerConfig,
  field: K
): NonNullable<McpClientServerConfig[K]> {
  const value = config[field];
  if (!value) {
    throw new McpClientError(
      `Server "${config.name}" is missing required field "${String(field)}" for transport "${config.transport}"`
    );
  }
  return value as NonNullable<McpClientServerConfig[K]>;
}

export async function disconnectMcpClientServer(serverId: string): Promise<boolean> {
  const conn = activeConnections.get(serverId);
  if (!conn) return false;
  await conn.client.close();
  activeConnections.delete(serverId);
  return true;
}

export function isMcpClientServerConnected(serverId: string): boolean {
  return activeConnections.has(serverId);
}

export function getMcpClientServerTools(serverId: string): McpClientToolInfo[] | null {
  return activeConnections.get(serverId)?.tools ?? null;
}

export async function callMcpClientTool(
  serverId: string,
  toolName: string,
  args: Record<string, unknown>
): Promise<unknown> {
  const conn = activeConnections.get(serverId);
  if (!conn) {
    throw new McpClientError(`Server "${serverId}" is not connected — call connect first`);
  }
  if (!conn.tools.some((t) => t.name === toolName)) {
    throw new McpClientError(`Tool "${toolName}" is not exposed by server "${serverId}"`);
  }
  return conn.client.callTool({ name: toolName, arguments: args });
}

/** Test-only: clear all in-memory connection state between tests. */
export function __resetMcpClientManagerForTests(): void {
  activeConnections.clear();
  factoryOverride = null;
}

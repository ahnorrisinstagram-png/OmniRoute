import { randomUUID } from "node:crypto";
import { getDbInstance } from "./core";
import type { McpClientServerConfig } from "@/lib/mcpClient/types";

const MCP_CLIENT_NAMESPACE = "mcp_client";
const MCP_CLIENT_SERVERS_KEY = "servers";

type KeyValueRow = {
  value?: string;
};

function readServers(): McpClientServerConfig[] {
  try {
    const db = getDbInstance();
    const row = db
      .prepare("SELECT value FROM key_value WHERE namespace = ? AND key = ?")
      .get(MCP_CLIENT_NAMESPACE, MCP_CLIENT_SERVERS_KEY) as KeyValueRow | undefined;
    if (typeof row?.value !== "string") return [];
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? (parsed as McpClientServerConfig[]) : [];
  } catch {
    return [];
  }
}

function writeServers(servers: McpClientServerConfig[]): void {
  const db = getDbInstance();
  db.prepare(
    "INSERT INTO key_value (namespace, key, value) VALUES (?, ?, ?) " +
      "ON CONFLICT(namespace, key) DO UPDATE SET value = excluded.value"
  ).run(MCP_CLIENT_NAMESPACE, MCP_CLIENT_SERVERS_KEY, JSON.stringify(servers));
}

export function listMcpClientServers(): McpClientServerConfig[] {
  return readServers();
}

export function getMcpClientServer(id: string): McpClientServerConfig | null {
  return readServers().find((s) => s.id === id) ?? null;
}

export function addMcpClientServer(
  input: Omit<McpClientServerConfig, "id" | "createdAt" | "updatedAt">
): McpClientServerConfig {
  const now = new Date().toISOString();
  const server: McpClientServerConfig = {
    ...input,
    id: randomUUID(),
    createdAt: now,
    updatedAt: now,
  };
  const servers = readServers();
  servers.push(server);
  writeServers(servers);
  return server;
}

export function removeMcpClientServer(id: string): boolean {
  const servers = readServers();
  const next = servers.filter((s) => s.id !== id);
  if (next.length === servers.length) return false;
  writeServers(next);
  return true;
}

export function setMcpClientServerEnabled(
  id: string,
  enabled: boolean
): McpClientServerConfig | null {
  const servers = readServers();
  const idx = servers.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  servers[idx] = { ...servers[idx], enabled, updatedAt: new Date().toISOString() };
  writeServers(servers);
  return servers[idx];
}

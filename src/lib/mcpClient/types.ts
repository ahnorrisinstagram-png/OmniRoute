export type McpClientTransportKind = "stdio" | "http";

export interface McpClientServerConfig {
  id: string;
  name: string;
  transport: McpClientTransportKind;
  // stdio transport
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  // http transport (Streamable HTTP)
  url?: string;
  headers?: Record<string, string>;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface McpClientToolInfo {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

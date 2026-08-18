import { z } from "zod";
import {
  addMcpClientServer,
  listMcpClientServers,
  getMcpClientServer,
  removeMcpClientServer,
} from "@/lib/db/mcpClient";
import {
  connectMcpClientServer,
  disconnectMcpClientServer,
  isMcpClientServerConnected,
  getMcpClientServerTools,
  callMcpClientTool,
} from "@/lib/mcpClient/manager";

const McpClientAddServerSchema = z
  .object({
    name: z.string().min(1),
    transport: z.enum(["stdio", "http"]),
    command: z.string().optional(),
    args: z.array(z.string()).optional(),
    env: z.record(z.string(), z.string()).optional(),
    url: z.string().url().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => (v.transport === "stdio" ? !!v.command : !!v.url), {
    message: "stdio transport requires 'command'; http transport requires 'url'",
  });

const McpClientServerIdSchema = z.object({ serverId: z.string().min(1) });

const McpClientCallToolSchema = z.object({
  serverId: z.string().min(1),
  toolName: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()).optional(),
});

export const mcpClientTools = {
  omniroute_mcp_client_add_server: {
    name: "omniroute_mcp_client_add_server",
    description:
      "Register an external MCP server OmniRoute can connect to as a client (stdio command or Streamable HTTP url).",
    scopes: ["write:mcp_client"],
    inputSchema: McpClientAddServerSchema,
    handler: async (args: z.infer<typeof McpClientAddServerSchema>) => {
      const server = addMcpClientServer({
        name: args.name,
        transport: args.transport,
        command: args.command,
        args: args.args,
        env: args.env,
        url: args.url,
        headers: args.headers,
        enabled: args.enabled ?? true,
      });
      return { server };
    },
  },

  omniroute_mcp_client_list_servers: {
    name: "omniroute_mcp_client_list_servers",
    description: "List registered external MCP servers and their live connection state.",
    scopes: ["read:mcp_client"],
    inputSchema: z.object({}),
    handler: async () => {
      const servers = listMcpClientServers();
      return {
        servers: servers.map((s) => ({
          ...s,
          connected: isMcpClientServerConnected(s.id),
        })),
      };
    },
  },

  omniroute_mcp_client_remove_server: {
    name: "omniroute_mcp_client_remove_server",
    description: "Remove a registered external MCP server (disconnects it first if live).",
    scopes: ["write:mcp_client"],
    inputSchema: McpClientServerIdSchema,
    handler: async (args: z.infer<typeof McpClientServerIdSchema>) => {
      await disconnectMcpClientServer(args.serverId);
      const removed = removeMcpClientServer(args.serverId);
      return { removed };
    },
  },

  omniroute_mcp_client_connect: {
    name: "omniroute_mcp_client_connect",
    description:
      "Connect to a registered external MCP server and discover its tools (spawns a process for stdio transport).",
    scopes: ["write:mcp_client"],
    inputSchema: McpClientServerIdSchema,
    handler: async (args: z.infer<typeof McpClientServerIdSchema>) => {
      const server = getMcpClientServer(args.serverId);
      if (!server) {
        throw new Error(`MCP client server not found: ${args.serverId}`);
      }
      if (!server.enabled) {
        throw new Error(`MCP client server "${server.name}" is disabled`);
      }
      const { tools } = await connectMcpClientServer(server);
      return { serverId: server.id, tools };
    },
  },

  omniroute_mcp_client_disconnect: {
    name: "omniroute_mcp_client_disconnect",
    description: "Disconnect a live external MCP server connection.",
    scopes: ["write:mcp_client"],
    inputSchema: McpClientServerIdSchema,
    handler: async (args: z.infer<typeof McpClientServerIdSchema>) => {
      const disconnected = await disconnectMcpClientServer(args.serverId);
      return { disconnected };
    },
  },

  omniroute_mcp_client_list_tools: {
    name: "omniroute_mcp_client_list_tools",
    description: "List tools discovered from a connected external MCP server.",
    scopes: ["read:mcp_client"],
    inputSchema: McpClientServerIdSchema,
    handler: async (args: z.infer<typeof McpClientServerIdSchema>) => {
      const tools = getMcpClientServerTools(args.serverId);
      if (tools === null) {
        throw new Error(
          `Server "${args.serverId}" is not connected — call omniroute_mcp_client_connect first`
        );
      }
      return { tools };
    },
  },

  omniroute_mcp_client_call_tool: {
    name: "omniroute_mcp_client_call_tool",
    description: "Call a tool exposed by a connected external MCP server.",
    scopes: ["execute:mcp_client"],
    inputSchema: McpClientCallToolSchema,
    handler: async (args: z.infer<typeof McpClientCallToolSchema>) => {
      const result = await callMcpClientTool(args.serverId, args.toolName, args.arguments ?? {});
      return { result };
    },
  },
};

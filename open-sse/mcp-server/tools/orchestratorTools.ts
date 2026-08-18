/**
 * OmniRoute MCP Orchestrator Tools — plan/execute agent loop.
 *
 * A planner model decomposes a goal into an ordered list of steps (model
 * completion, skill call, or external MCP tool call); an executor runs each
 * step in order and checkpoints its result before moving to the next one.
 *
 * Plan creation and execution are DELIBERATELY separate tool calls — creating
 * a plan never executes anything. This gives an operator or a supervising
 * agent a natural checkpoint to review the step list (and its skill/mcp_tool
 * actionRefs, which are real capability calls) before authorizing
 * `omniroute_orchestrator_run`. The orchestrator does not grant any new
 * capability of its own: every step still goes through the target's existing
 * scope enforcement (skills through skillExecutor, MCP tools through
 * execute:mcp_client) — it only sequences and checkpoints calls that were
 * already independently authorized.
 */
import { z } from "zod";
import {
  createPlan,
  addSteps,
  getPlan,
  listPlans,
  listSteps,
  updatePlanStatus,
} from "@/lib/db/orchestrator";
import { runPlan, type OrchestratorDeps } from "@/lib/orchestrator/executor";
import { buildPlannerPrompt, parsePlanResponse } from "@/lib/orchestrator/planner";
import { skillExecutor } from "@/lib/skills/executor";
import { callMcpClientTool } from "@/lib/mcpClient/manager";
import { logToolCall } from "../audit.ts";
import { getMcpHttpAuthHeadersForInternalFetch } from "../httpAuthContext.ts";
import { resolveOmniRouteBaseUrl } from "../../../src/shared/utils/resolveOmniRouteBaseUrl.ts";

const OMNIROUTE_BASE_URL = resolveOmniRouteBaseUrl();
const OMNIROUTE_API_KEY = process.env.OMNIROUTE_API_KEY || "";

type JsonRecord = Record<string, unknown>;

async function apiFetch(path: string, options: RequestInit = {}): Promise<unknown> {
  const url = `${OMNIROUTE_BASE_URL}${path}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(OMNIROUTE_API_KEY ? { Authorization: `Bearer ${OMNIROUTE_API_KEY}` } : {}),
    ...getMcpHttpAuthHeadersForInternalFetch(),
    ...((options.headers as Record<string, string>) || {}),
  };
  const response = await fetch(url, { ...options, headers, signal: AbortSignal.timeout(120000) });
  if (!response.ok) {
    const text = await response.text().catch(() => "Unknown error");
    throw new Error(`API [${response.status}]: ${text}`);
  }
  return response.json();
}

function toRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" ? (value as JsonRecord) : {};
}

function extractContent(raw: unknown): string {
  const record = toRecord(raw);
  const choices = Array.isArray(record.choices) ? (record.choices as JsonRecord[]) : [];
  const message = toRecord(choices[0]?.message);
  return typeof message.content === "string" ? message.content : "";
}

const liveDeps: OrchestratorDeps = {
  runCompletion: async (model, prompt) => {
    const raw = await apiFetch("/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], stream: false }),
    });
    return { content: extractContent(raw) };
  },
  runSkill: async (skillName, input, apiKeyId) => {
    const execution = await skillExecutor.execute(skillName, input, { apiKeyId });
    if (execution.status !== "success") {
      throw new Error(execution.errorMessage ?? `Skill "${skillName}" did not succeed`);
    }
    return execution.output ?? {};
  },
  runMcpTool: async (serverId, toolName, input) => {
    const result = await callMcpClientTool(serverId, toolName, input);
    return { result };
  },
};

const CreatePlanSchema = z.object({
  goal: z.string().min(1),
  model: z.string().min(1),
  apiKeyId: z.string().optional(),
});

const PlanIdSchema = z.object({ planId: z.string().min(1) });

export const orchestratorTools = {
  omniroute_orchestrator_create_plan: {
    name: "omniroute_orchestrator_create_plan",
    description:
      "Ask a model to decompose a goal into an ordered step list (completion/skill/mcp_tool) and persist it. Does NOT execute the plan — call omniroute_orchestrator_run separately to authorize execution.",
    scopes: ["write:orchestrator"],
    inputSchema: CreatePlanSchema,
    handler: async (args: z.infer<typeof CreatePlanSchema>) => {
      const plannerResponse = extractContent(
        await apiFetch("/v1/chat/completions", {
          method: "POST",
          body: JSON.stringify({
            model: args.model,
            messages: [{ role: "user", content: buildPlannerPrompt(args.goal) }],
            stream: false,
          }),
        })
      );
      const rawSteps = parsePlanResponse(plannerResponse);

      const plan = createPlan({ goal: args.goal, model: args.model, apiKeyId: args.apiKeyId });
      const steps = addSteps(
        plan.id,
        rawSteps.map((s) => ({
          description: s.description,
          actionType: s.actionType,
          actionRef: s.actionRef ?? null,
          input: s.input ?? null,
        }))
      );

      return { plan, steps };
    },
  },

  omniroute_orchestrator_run: {
    name: "omniroute_orchestrator_run",
    description:
      "Execute a plan's pending steps in order, checkpointing after each. Stops at the first failure. Re-running a partially-completed plan resumes from the first pending step.",
    scopes: ["write:orchestrator"],
    inputSchema: PlanIdSchema,
    handler: async (args: z.infer<typeof PlanIdSchema>) => {
      const start = Date.now();
      try {
        const result = await runPlan(args.planId, liveDeps);
        await logToolCall(
          "omniroute_orchestrator_run",
          { planId: args.planId },
          result,
          Date.now() - start,
          true
        );
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await logToolCall(
          "omniroute_orchestrator_run",
          { planId: args.planId },
          null,
          Date.now() - start,
          false,
          msg
        );
        throw err;
      }
    },
  },

  omniroute_orchestrator_get_plan: {
    name: "omniroute_orchestrator_get_plan",
    description: "Get a plan and its steps by id.",
    scopes: ["read:orchestrator"],
    inputSchema: PlanIdSchema,
    handler: async (args: z.infer<typeof PlanIdSchema>) => {
      const plan = getPlan(args.planId);
      if (!plan) {
        throw new Error(`Plan not found: ${args.planId}`);
      }
      return { plan, steps: listSteps(args.planId) };
    },
  },

  omniroute_orchestrator_list_plans: {
    name: "omniroute_orchestrator_list_plans",
    description: "List recent plans, optionally filtered by API key.",
    scopes: ["read:orchestrator"],
    inputSchema: z.object({
      apiKeyId: z.string().optional(),
      limit: z.number().int().positive().max(100).optional(),
    }),
    handler: async (args: { apiKeyId?: string; limit?: number }) => {
      return { plans: listPlans(args.apiKeyId, args.limit ?? 50) };
    },
  },

  omniroute_orchestrator_cancel_plan: {
    name: "omniroute_orchestrator_cancel_plan",
    description:
      "Cancel a plan. Steps already completed are left as-is; remaining steps do not run.",
    scopes: ["write:orchestrator"],
    inputSchema: PlanIdSchema,
    handler: async (args: z.infer<typeof PlanIdSchema>) => {
      const plan = getPlan(args.planId);
      if (!plan) {
        throw new Error(`Plan not found: ${args.planId}`);
      }
      updatePlanStatus(args.planId, "cancelled");
      return { cancelled: true };
    },
  },
};

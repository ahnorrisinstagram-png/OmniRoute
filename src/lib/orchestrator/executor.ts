import {
  getPlan,
  listSteps,
  updatePlanStatus,
  updateStepStatus,
  type OrchestratorStep,
} from "@/lib/db/orchestrator";

export interface OrchestratorDeps {
  runCompletion: (model: string, prompt: string) => Promise<Record<string, unknown>>;
  runSkill: (
    skillName: string,
    input: Record<string, unknown>,
    apiKeyId: string
  ) => Promise<Record<string, unknown>>;
  runMcpTool: (
    serverId: string,
    toolName: string,
    input: Record<string, unknown>
  ) => Promise<Record<string, unknown>>;
}

export class OrchestratorExecutionError extends Error {
  constructor(
    message: string,
    public readonly stepId: string
  ) {
    super(message);
  }
}

function parseMcpActionRef(actionRef: string | null): { serverId: string; toolName: string } {
  if (!actionRef || !actionRef.includes(":")) {
    throw new Error(
      `mcp_tool step has an invalid actionRef: "${actionRef ?? ""}" (expected "serverId:toolName")`
    );
  }
  const [serverId, ...rest] = actionRef.split(":");
  return { serverId, toolName: rest.join(":") };
}

async function executeStep(
  step: OrchestratorStep,
  model: string,
  apiKeyId: string,
  deps: OrchestratorDeps
): Promise<Record<string, unknown>> {
  const input = step.input ?? {};
  switch (step.actionType) {
    case "completion": {
      const prompt = typeof input.prompt === "string" ? input.prompt : step.description;
      return deps.runCompletion(model, prompt);
    }
    case "skill": {
      if (!step.actionRef) {
        throw new Error("skill step is missing actionRef (skill name)");
      }
      return deps.runSkill(step.actionRef, input, apiKeyId);
    }
    case "mcp_tool": {
      const { serverId, toolName } = parseMcpActionRef(step.actionRef);
      return deps.runMcpTool(serverId, toolName, input);
    }
    default:
      throw new Error(`Unknown step actionType: ${step.actionType as string}`);
  }
}

export interface RunPlanResult {
  status: "completed" | "failed";
  completedSteps: number;
  totalSteps: number;
  failedStepId?: string;
}

/**
 * Runs every still-`pending` step in a plan, in order, checkpointing status +
 * output after each one. Stops at the first failure and marks the plan
 * `failed` — no automatic retry (Tier 2). Re-running a plan that already has
 * some `completed` steps resumes from the first pending one, which makes this
 * safe to call again after a crash or a manual retry.
 */
export async function runPlan(planId: string, deps: OrchestratorDeps): Promise<RunPlanResult> {
  const plan = getPlan(planId);
  if (!plan) {
    throw new Error(`Plan not found: ${planId}`);
  }
  if (plan.status === "completed" || plan.status === "cancelled") {
    const steps = listSteps(planId);
    return { status: "completed", completedSteps: steps.length, totalSteps: steps.length };
  }

  updatePlanStatus(planId, "running");
  const steps = listSteps(planId);
  const apiKeyId = plan.apiKeyId ?? "";

  let completedSteps = steps.filter((s) => s.status === "completed").length;

  for (const step of steps) {
    if (step.status === "completed" || step.status === "skipped") continue;

    updateStepStatus(step.id, "running");
    try {
      const output = await executeStep(step, plan.model, apiKeyId, deps);
      updateStepStatus(step.id, "completed", { output });
      completedSteps++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      updateStepStatus(step.id, "failed", { errorMessage: msg });
      updatePlanStatus(planId, "failed", `Step "${step.description}" failed: ${msg}`);
      return { status: "failed", completedSteps, totalSteps: steps.length, failedStepId: step.id };
    }
  }

  updatePlanStatus(planId, "completed");
  return { status: "completed", completedSteps, totalSteps: steps.length };
}

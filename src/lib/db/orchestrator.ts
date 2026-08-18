import { randomUUID } from "node:crypto";
import { getDbInstance } from "./core";

export type OrchestratorPlanStatus = "pending" | "running" | "completed" | "failed" | "cancelled";
export type OrchestratorStepStatus = "pending" | "running" | "completed" | "failed" | "skipped";
export type OrchestratorActionType = "completion" | "skill" | "mcp_tool";

export interface OrchestratorPlan {
  id: string;
  apiKeyId: string | null;
  goal: string;
  status: OrchestratorPlanStatus;
  model: string;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrchestratorStep {
  id: string;
  planId: string;
  stepIndex: number;
  description: string;
  actionType: OrchestratorActionType;
  actionRef: string | null;
  status: OrchestratorStepStatus;
  input: Record<string, unknown> | null;
  output: Record<string, unknown> | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

interface PlanRow {
  id: string;
  api_key_id: string | null;
  goal: string;
  status: string;
  model: string;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

interface StepRow {
  id: string;
  plan_id: string;
  step_index: number;
  description: string;
  action_type: string;
  action_ref: string | null;
  status: string;
  input: string | null;
  output: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

function rowToPlan(row: PlanRow): OrchestratorPlan {
  return {
    id: row.id,
    apiKeyId: row.api_key_id,
    goal: row.goal,
    status: row.status as OrchestratorPlanStatus,
    model: row.model,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToStep(row: StepRow): OrchestratorStep {
  return {
    id: row.id,
    planId: row.plan_id,
    stepIndex: row.step_index,
    description: row.description,
    actionType: row.action_type as OrchestratorActionType,
    actionRef: row.action_ref,
    status: row.status as OrchestratorStepStatus,
    input: row.input ? JSON.parse(row.input) : null,
    output: row.output ? JSON.parse(row.output) : null,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createPlan(input: {
  goal: string;
  model: string;
  apiKeyId?: string | null;
}): OrchestratorPlan {
  const db = getDbInstance();
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    "INSERT INTO orchestrator_plans (id, api_key_id, goal, status, model, error_message, created_at, updated_at) " +
      "VALUES (?, ?, ?, 'pending', ?, NULL, ?, ?)"
  ).run(id, input.apiKeyId ?? null, input.goal, input.model, now, now);
  return {
    id,
    apiKeyId: input.apiKeyId ?? null,
    goal: input.goal,
    status: "pending",
    model: input.model,
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function addSteps(
  planId: string,
  steps: Array<{
    description: string;
    actionType: OrchestratorActionType;
    actionRef?: string | null;
    input?: Record<string, unknown> | null;
  }>
): OrchestratorStep[] {
  const db = getDbInstance();
  const now = new Date().toISOString();
  const insert = db.prepare(
    "INSERT INTO orchestrator_plan_steps " +
      "(id, plan_id, step_index, description, action_type, action_ref, status, input, output, error_message, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, NULL, NULL, ?, ?)"
  );
  const created: OrchestratorStep[] = [];
  steps.forEach((step, index) => {
    const id = randomUUID();
    const inputJson = step.input ? JSON.stringify(step.input) : null;
    insert.run(
      id,
      planId,
      index,
      step.description,
      step.actionType,
      step.actionRef ?? null,
      inputJson,
      now,
      now
    );
    created.push({
      id,
      planId,
      stepIndex: index,
      description: step.description,
      actionType: step.actionType,
      actionRef: step.actionRef ?? null,
      status: "pending",
      input: step.input ?? null,
      output: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    });
  });
  return created;
}

export function getPlan(planId: string): OrchestratorPlan | null {
  const db = getDbInstance();
  const row = db.prepare("SELECT * FROM orchestrator_plans WHERE id = ?").get(planId) as
    PlanRow | undefined;
  return row ? rowToPlan(row) : null;
}

export function listPlans(apiKeyId?: string, limit = 50): OrchestratorPlan[] {
  const db = getDbInstance();
  const rows = apiKeyId
    ? (db
        .prepare(
          "SELECT * FROM orchestrator_plans WHERE api_key_id = ? ORDER BY created_at DESC LIMIT ?"
        )
        .all(apiKeyId, limit) as PlanRow[])
    : (db
        .prepare("SELECT * FROM orchestrator_plans ORDER BY created_at DESC LIMIT ?")
        .all(limit) as PlanRow[]);
  return rows.map(rowToPlan);
}

export function listSteps(planId: string): OrchestratorStep[] {
  const db = getDbInstance();
  const rows = db
    .prepare("SELECT * FROM orchestrator_plan_steps WHERE plan_id = ? ORDER BY step_index ASC")
    .all(planId) as StepRow[];
  return rows.map(rowToStep);
}

export function updatePlanStatus(
  planId: string,
  status: OrchestratorPlanStatus,
  errorMessage?: string | null
): void {
  const db = getDbInstance();
  db.prepare(
    "UPDATE orchestrator_plans SET status = ?, error_message = ?, updated_at = ? WHERE id = ?"
  ).run(status, errorMessage ?? null, new Date().toISOString(), planId);
}

export function updateStepStatus(
  stepId: string,
  status: OrchestratorStepStatus,
  fields?: { output?: Record<string, unknown> | null; errorMessage?: string | null }
): void {
  const db = getDbInstance();
  db.prepare(
    "UPDATE orchestrator_plan_steps SET status = ?, output = ?, error_message = ?, updated_at = ? WHERE id = ?"
  ).run(
    status,
    fields?.output !== undefined ? JSON.stringify(fields.output) : null,
    fields?.errorMessage ?? null,
    new Date().toISOString(),
    stepId
  );
}

-- 155_orchestrator_plans.sql
-- Storage for the plan-execute orchestrator (src/lib/orchestrator/): a planner
-- model decomposes a goal into an ordered list of steps, an executor runs each
-- step (skill call, MCP client tool call, or a plain model completion) and
-- checkpoints its result before moving to the next step. See
-- docs/frameworks/ORCHESTRATOR.md.

CREATE TABLE IF NOT EXISTS orchestrator_plans (
  id TEXT PRIMARY KEY,
  api_key_id TEXT,
  goal TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | running | completed | failed | cancelled
  model TEXT NOT NULL,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orchestrator_plans_api_key ON orchestrator_plans(api_key_id);
CREATE INDEX IF NOT EXISTS idx_orchestrator_plans_status ON orchestrator_plans(status);

CREATE TABLE IF NOT EXISTS orchestrator_plan_steps (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES orchestrator_plans(id) ON DELETE CASCADE,
  step_index INTEGER NOT NULL,
  description TEXT NOT NULL,
  action_type TEXT NOT NULL, -- completion | skill | mcp_tool
  action_ref TEXT, -- skill name, or "serverId:toolName" for mcp_tool, null for completion
  status TEXT NOT NULL DEFAULT 'pending', -- pending | running | completed | failed | skipped
  input TEXT, -- JSON
  output TEXT, -- JSON
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orchestrator_steps_plan ON orchestrator_plan_steps(plan_id, step_index);

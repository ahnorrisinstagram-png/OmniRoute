import { z } from "zod";

export function buildPlannerPrompt(goal: string): string {
  return [
    "Decompose the GOAL below into an ordered list of concrete steps. Each step is EITHER:",
    '  - a model completion: {"description": "...", "actionType": "completion", "input": {"prompt": "..."}}',
    '  - a skill call: {"description": "...", "actionType": "skill", "actionRef": "<skill_name>", "input": {...skill args}}',
    '  - an external MCP tool call: {"description": "...", "actionType": "mcp_tool", "actionRef": "<serverId>:<toolName>", "input": {...tool args}}',
    "",
    "Respond with ONLY a JSON array of steps, no prose, no markdown fence. Keep the plan as short as possible — do not add steps the goal does not need.",
    "",
    "=== GOAL ===",
    goal,
  ].join("\n");
}

const RawStepSchema = z.object({
  description: z.string().min(1),
  actionType: z.enum(["completion", "skill", "mcp_tool"]),
  actionRef: z.string().optional(),
  input: z.record(z.string(), z.unknown()).optional(),
});

export type RawPlanStep = z.infer<typeof RawStepSchema>;

/** Extracts the first JSON array from a model response — models sometimes wrap
 * the array in prose or a markdown fence despite being asked not to. */
function extractJsonArray(text: string): string | null {
  const fenced = text.match(/```(?:json)?\s*(\[[\s\S]*?\])\s*```/i);
  if (fenced) return fenced[1];
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start === -1 || end === -1 || end < start) return null;
  return text.slice(start, end + 1);
}

/** Parses a planner model's response into a validated step list. Steps that
 * don't match the expected shape are dropped rather than failing the whole
 * plan — a partially-followed instruction is still useful. Throws only when
 * NO valid step survives. */
export function parsePlanResponse(text: string): RawPlanStep[] {
  const jsonText = extractJsonArray(text);
  if (!jsonText) {
    throw new Error("Planner response did not contain a JSON array of steps");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Planner response contained malformed JSON");
  }

  if (!Array.isArray(parsed)) {
    throw new Error("Planner response JSON was not an array");
  }

  const steps: RawPlanStep[] = [];
  for (const candidate of parsed) {
    const result = RawStepSchema.safeParse(candidate);
    if (result.success) steps.push(result.data);
  }

  if (steps.length === 0) {
    throw new Error("Planner response contained no valid steps");
  }

  return steps;
}

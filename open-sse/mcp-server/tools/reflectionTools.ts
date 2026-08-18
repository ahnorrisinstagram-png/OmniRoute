/**
 * OmniRoute MCP Reflection Tool — generate -> critique -> (optionally) revise.
 *
 * A cheap quality gate on top of plain routing: answer with the primary model,
 * have a second (usually cheaper) critic model score the answer, and only pay
 * for a revision pass when the critic actually flags a problem. Bounded to a
 * single revision — this is a quality gate, not an open-ended agent loop.
 */
import { z } from "zod";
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
  const response = await fetch(url, { ...options, headers, signal: AbortSignal.timeout(60000) });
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

async function complete(
  model: string,
  messages: Array<{ role: string; content: string }>
): Promise<string> {
  const raw = await apiFetch("/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model, messages, stream: false }),
  });
  return extractContent(raw);
}

export function buildCritiquePrompt(question: string, answer: string): string {
  return [
    "You are a strict reviewer. Judge ONLY the ANSWER below against the QUESTION.",
    "",
    "Score it 0-10 for correctness and completeness, then respond in EXACTLY this format:",
    "SCORE: <0-10>",
    'ISSUES: <one line summary of problems, or "none">',
    "",
    "=== QUESTION ===",
    question,
    "=== ANSWER ===",
    answer,
    "=== END ===",
  ].join("\n");
}

export interface ParsedCritique {
  score: number;
  issues: string;
}

/** Parses the critic's "SCORE: N\nISSUES: ..." response. Defaults to a passing
 * score on unparseable output so a malformed critique never forces a revision. */
export function parseCritique(text: string): ParsedCritique {
  const scoreMatch = text.match(/SCORE:\s*(\d+(?:\.\d+)?)/i);
  const issuesMatch = text.match(/ISSUES:\s*(.+)/i);
  const score = scoreMatch ? Math.max(0, Math.min(10, parseFloat(scoreMatch[1]))) : 10;
  const issues = issuesMatch ? issuesMatch[1].trim() : "none";
  return { score, issues };
}

export function buildRevisionPrompt(question: string, answer: string, issues: string): string {
  return [
    "Revise your previous answer to fix the issues below. Keep everything that was already correct.",
    "Return ONLY the revised answer — no preamble, no meta-commentary about the revision.",
    "",
    "=== ORIGINAL QUESTION ===",
    question,
    "=== PREVIOUS ANSWER ===",
    answer,
    "=== ISSUES TO FIX ===",
    issues,
  ].join("\n");
}

const ReflectSchema = z.object({
  question: z.string().min(1),
  model: z.string().min(1),
  criticModel: z.string().min(1).optional(),
  scoreThreshold: z.number().min(0).max(10).optional(),
});

export const reflectionTools = {
  omniroute_reflect: {
    name: "omniroute_reflect",
    description:
      "Answer a question, have a critic model score the answer, and revise once if the score is below threshold. A cheap quality gate — not an open-ended agent loop.",
    scopes: ["execute:completions"],
    inputSchema: ReflectSchema,
    handler: async (args: z.infer<typeof ReflectSchema>) => {
      const start = Date.now();
      const threshold = args.scoreThreshold ?? 7;
      const criticModel = args.criticModel ?? args.model;

      try {
        const draft = await complete(args.model, [{ role: "user", content: args.question }]);

        const critiqueText = await complete(criticModel, [
          { role: "user", content: buildCritiquePrompt(args.question, draft) },
        ]);
        const critique = parseCritique(critiqueText);

        let finalAnswer = draft;
        let revised = false;
        if (critique.score < threshold && critique.issues.toLowerCase() !== "none") {
          finalAnswer = await complete(args.model, [
            { role: "user", content: buildRevisionPrompt(args.question, draft, critique.issues) },
          ]);
          revised = true;
        }

        const result = {
          answer: finalAnswer,
          revised,
          critique,
          draft: revised ? draft : undefined,
          durationMs: Date.now() - start,
        };

        await logToolCall(
          "omniroute_reflect",
          { model: args.model, criticModel },
          { revised, score: critique.score },
          Date.now() - start,
          true
        );
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await logToolCall(
          "omniroute_reflect",
          { model: args.model },
          null,
          Date.now() - start,
          false,
          msg
        );
        throw err;
      }
    },
  },
};

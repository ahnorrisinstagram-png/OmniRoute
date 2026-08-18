import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCritiquePrompt,
  parseCritique,
  buildRevisionPrompt,
} from "../../../open-sse/mcp-server/tools/reflectionTools.ts";

test("buildCritiquePrompt embeds question and answer", () => {
  const prompt = buildCritiquePrompt("What is 2+2?", "4");
  assert.match(prompt, /What is 2\+2\?/);
  assert.match(prompt, /=== ANSWER ===\n4/);
  assert.match(prompt, /SCORE: <0-10>/);
});

test("parseCritique reads a well-formed SCORE/ISSUES response", () => {
  const result = parseCritique("SCORE: 8\nISSUES: minor wording");
  assert.equal(result.score, 8);
  assert.equal(result.issues, "minor wording");
});

test("parseCritique reads a fractional score", () => {
  const result = parseCritique("SCORE: 6.5\nISSUES: missing edge case");
  assert.equal(result.score, 6.5);
});

test("parseCritique clamps an above-range score to 10", () => {
  assert.equal(parseCritique("SCORE: 15\nISSUES: none").score, 10);
});

test("parseCritique treats a negative score as unparseable (defaults to passing)", () => {
  // The regex only matches non-negative numbers by design — a negative score is
  // not a format the critic prompt asks for, so it falls through to the same
  // safe default as any other malformed response.
  assert.equal(parseCritique("SCORE: -3\nISSUES: none").score, 10);
});

test("parseCritique defaults to a passing score on unparseable output", () => {
  const result = parseCritique("the critic model went off-script and rambled");
  assert.equal(result.score, 10);
  assert.equal(result.issues, "none");
});

test("parseCritique defaults issues to 'none' when ISSUES line is missing", () => {
  const result = parseCritique("SCORE: 9");
  assert.equal(result.score, 9);
  assert.equal(result.issues, "none");
});

test("buildRevisionPrompt embeds question, previous answer, and issues", () => {
  const prompt = buildRevisionPrompt("Q?", "old answer", "factual error in paragraph 2");
  assert.match(prompt, /=== ORIGINAL QUESTION ===\nQ\?/);
  assert.match(prompt, /=== PREVIOUS ANSWER ===\nold answer/);
  assert.match(prompt, /=== ISSUES TO FIX ===\nfactual error in paragraph 2/);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { provenanceFooter, recordProvenance, summarizeCalls, withProvenance } from "../src/lib/provenance";
import { newSession } from "../src/lib/workflow";
import type { CallLog } from "../src/lib/types";

const log: CallLog = {
  id: "call-1", at: "2026-01-01T00:00:00.000Z", stage: "design", provider: "gapgpt", model: "qwen3.6-35b-a3b",
  attempt: 1, durationMs: 12000, status: "success", input: "", output: "", subtask: "design table users",
  usage: { inputTokens: 2500, outputTokens: 4000, reasoningTokens: 3000 }, finishReason: "stop", maxOutputTokens: 8192,
};

test("generation footers name the model, duration and token usage", () => {
  const summary = summarizeCalls([log])!;
  assert.equal(summary.model, "qwen3.6-35b-a3b");
  assert.equal(summary.inputTokens, 2500);
  assert.equal(summary.outputTokens, 4000);
  assert.equal(summary.reasoningTokens, 3000);
  const footer = provenanceFooter(summary);
  assert.match(footer, /qwen3\.6-35b-a3b/);
  assert.match(footer, /12\.0 s/);
  assert.match(footer, /2,500/);
  assert.match(footer, /4,000/);
  assert.match(footer, /design table users/);
});

test("provenance footers are appended once and keep the document body", () => {
  const session = newSession("A clinic network records staff accounts, roles and access history.", { provider: "compatible", model: "qwen3.6-35b-a3b", baseUrl: "https://api.gapgpt.ir/v1" });
  session.artifactProvenance = { "intake.md": { generatedAt: "2026-01-01T00:00:00.000Z", stage: "intake", model: "qwen3.6-35b-a3b", provider: "gapgpt", requests: 1, durationMs: 1000, calls: [] } };
  const once = withProvenance(session, "intake.md", "# Intake\n\nBody text.");
  const twice = withProvenance(session, "intake.md", once);
  assert.equal(once, twice);
  assert.match(once, /Body text\./);
  assert.equal(once.match(/## Generation details/g)?.length, 1);
});

test("provenance keeps a trailing diagram link as the last element", () => {
  const session = newSession("A clinic network records staff accounts, roles and access history.", { provider: "compatible", model: "qwen3.6-35b-a3b", baseUrl: "https://api.gapgpt.ir/v1" });
  session.artifactProvenance = { "conceptual-model.md": { generatedAt: "2026-01-01T00:00:00.000Z", stage: "diagram", model: "qwen3.6-35b-a3b", provider: "gapgpt", requests: 1, durationMs: 1000, calls: [] } };
  const content = "# Conceptual model\n\nBody text.\n\n![Conceptual ER diagram](conceptual-model.png)";
  const once = withProvenance(session, "conceptual-model.md", content);
  const twice = withProvenance(session, "conceptual-model.md", once);
  assert.equal(once, twice);
  assert.ok(once.trimEnd().endsWith("![Conceptual ER diagram](conceptual-model.png)"));
  assert.match(once, /Body text\./);
});

test("recordProvenance attaches the calls made during an action to the artifacts it wrote", () => {
  const session = newSession("A clinic network records staff accounts, roles and access history.", { provider: "compatible", model: "qwen3.6-35b-a3b", baseUrl: "https://api.gapgpt.ir/v1" });
  const startedAt = new Date(Date.now() - 1000).toISOString();
  session.logs.push(log);
  session.artifacts["intake.md"] = { name: "intake.md", content: "# Intake", stage: 1, updatedAt: new Date(Date.now() + 1000).toISOString(), version: 0 };
  recordProvenance(session, 0, startedAt);
  assert.equal(session.artifactProvenance?.["intake.md"]?.model, "qwen3.6-35b-a3b");
  assert.equal(session.artifactProvenance?.["intake.md"]?.outputTokens, 4000);
});

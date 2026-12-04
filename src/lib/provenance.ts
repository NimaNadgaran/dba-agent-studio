import type { ArtifactProvenance, CallLog, ProvenanceCall, Session } from "./types";

const footerHeading = "## Generation details";
const footerMarker = "\n---\n\n## Generation details\n";

const cell = (value: unknown) => String(value ?? "").replaceAll("|", "\\|").replaceAll("\n", " ").trim();
const number = (value: number | undefined) => value === undefined ? "—" : value.toLocaleString("en-US");

export function formatDuration(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)} s`;
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.round((ms % 60000) / 1000);
  return `${minutes} min ${seconds} s`;
}

export function formatStamp(iso: string) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso || "—";
  return date.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

function toProvenanceCall(log: CallLog): ProvenanceCall {
  return {
    at: log.at, stage: log.stage, subtask: log.subtask, provider: log.provider, model: log.model, resolvedModel: log.resolvedModel, attempt: log.attempt,
    status: log.status, durationMs: log.durationMs, inputTokens: log.usage?.inputTokens, outputTokens: log.usage?.outputTokens,
    reasoningTokens: log.usage?.reasoningTokens, finishReason: log.finishReason, maxOutputTokens: log.maxOutputTokens,
    error: log.error ? log.error.slice(0, 400) : undefined,
  };
}

export function summarizeCalls(calls: CallLog[]): ArtifactProvenance | undefined {
  if (!calls.length) return undefined;
  const successful = calls.filter(call => call.status === "success");
  const models = [...new Set(successful.map(call => call.resolvedModel || call.model).filter(Boolean))];
  const sum = (pick: (call: CallLog) => number | undefined) => {
    const values = successful.map(pick).filter((value): value is number => typeof value === "number");
    return values.length ? values.reduce((total, value) => total + value, 0) : undefined;
  };
  return {
    generatedAt: new Date().toISOString(),
    stage: calls[0].stage,
    model: models.join(", ") || calls[0].model,
    provider: calls[0].provider,
    baseUrl: calls[0].baseUrl,
    requests: calls.length,
    durationMs: calls.reduce((total, call) => total + (call.durationMs || 0), 0),
    inputTokens: sum(call => call.usage?.inputTokens),
    outputTokens: sum(call => call.usage?.outputTokens),
    reasoningTokens: sum(call => call.usage?.reasoningTokens),
    calls: calls.map(toProvenanceCall),
  };
}

export function recordProvenance(session: Session, logStart: number, startedAt: string) {
  const summary = summarizeCalls(session.logs.slice(logStart));
  if (!summary) return;
  const next = { ...(session.artifactProvenance ?? {}) };
  for (const artifact of Object.values(session.artifacts)) {
    if (artifact.encoding === "base64") continue;
    if (!artifact.updatedAt || artifact.updatedAt < startedAt) continue;
    next[artifact.name] = summary;
  }
  session.artifactProvenance = next;
}

export function provenanceFooter(provenance: ArtifactProvenance | undefined) {
  if (!provenance) return "";
  const rows: [string, string][] = [
    ["Produced by", provenance.model || "unknown model"],
    ["Provider", provenance.provider + (provenance.baseUrl ? ` · ${provenance.baseUrl}` : "")],
    ["Generated", formatStamp(provenance.generatedAt)],
    ["Requests", String(provenance.requests)],
    ["Total time", formatDuration(provenance.durationMs)],
    ["Input tokens", number(provenance.inputTokens)],
    ["Output tokens", number(provenance.outputTokens)],
    ["Reasoning tokens", number(provenance.reasoningTokens)],
  ];
  const callRows = provenance.calls.map((call, index) => [
    String(index + 1), call.subtask || call.stage, call.resolvedModel || call.model, call.status, formatDuration(call.durationMs),
    number(call.inputTokens), number(call.outputTokens), number(call.reasoningTokens), call.finishReason || "—", call.error || "",
  ]);
  return [
    "---",
    "",
    footerHeading,
    "",
    `| Field | Value |`,
    `| --- | --- |`,
    ...rows.map(([label, value]) => `| ${label} | ${cell(value)} |`),
    "",
    "### Request log",
    "",
    "| # | Task | Model | Status | Time | Input tokens | Output tokens | Reasoning tokens | Finish | Notes |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...callRows.map(row => `| ${row.map(cell).join(" | ")} |`),
  ].join("\n");
}

export function withProvenance(session: Session, name: string, content: string) {
  const footer = provenanceFooter(session.artifactProvenance?.[name]);
  if (!footer) return content;
  const index = content.indexOf(footerMarker);
  let body = (index >= 0 ? content.slice(0, index) : content).replace(/\s+$/, "");
  let image = index >= 0 ? content.slice(index).match(/(!\[[^\]]*\]\([^)]*\))\s*$/)?.[1] ?? "" : "";
  if (!image) {
    const trailing = body.match(/\n+(!\[[^\]]*\]\([^)]*\))$/);
    if (trailing) { image = trailing[1]; body = body.slice(0, body.length - trailing[0].length).replace(/\s+$/, ""); }
  }
  return body + "\n\n" + footer + (image ? "\n\n" + image : "") + "\n";
}

export function applyProvenanceToArtifacts(session: Session) {
  if (!session.artifactProvenance) return;
  for (const artifact of Object.values(session.artifacts)) {
    if (artifact.encoding === "base64") continue;
    artifact.content = withProvenance(session, artifact.name, artifact.content);
  }
}

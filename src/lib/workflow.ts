import { randomUUID } from "node:crypto";
import { z } from "zod";
import { artifact, binaryArtifact, designFileNames, writeChangelog, writeChoice, writeDesign, writeDesignTextParts, writeGenerationLog, writeIntake, writeRequirements, writeValidation } from "./artifacts";
import { demoAnswers, demoBrief, demoChoice, demoDesign, demoFollowups, demoIntake, demoQuestions } from "./demo";
import { generateSQL, mermaidDiagram, validateDesign } from "./design";
import { advanceDesign } from "./design-generation";
import { designDocumentInput, designDocumentNames, designDocumentTitles, designDraftTextOutputs } from "./design-documents";
import { diagramAgentInput, diagramArtifactNames, diagramSchema, validateMermaid } from "./diagram-contract";
import { renderMermaidPng } from "./diagram";
import { callModel, environmentConfig, recordDemo } from "./provider";
import { recordProvenance } from "./provenance";
import { AppError, categories, choiceSchema, designSchema, intakeSchema, type AgentConfigs, type ApiKeys, type Design, type DiagramKind, type ProviderConfig, type Question, type Session, type Stage } from "./types";
import { validateSQL } from "./validation";

export function newSession(description: string, config?: ProviderConfig, agentConfigs?: AgentConfigs): Session {
  const provider = config ?? environmentConfig();
  if (provider.provider === "demo" && agentConfigs && Object.keys(agentConfigs).length) throw new AppError("Offline examples cannot use live agent overrides. Create a live workspace.");
  if (Object.values(agentConfigs ?? {}).some(agent => agent?.provider === "demo")) throw new AppError("Live agents cannot use the offline fixture.");
  const now = new Date().toISOString();
  return { id: randomUUID(), title: provider.provider === "demo" ? "Lumina coworking" : "Untitled workspace", description: provider.provider === "demo" ? demoBrief : description, createdAt: now, updatedAt: now, version: 0, stage: 1, completedStages: [], mode: provider.provider === "demo" ? "demo" : "live", config: provider, agentConfigs, interview: { rounds: [], pending: [], ready: false, summary: "", rationale: "Awaiting initial intake." }, designVersion: 0, artifacts: {}, changes: [], logs: [], validationHistory: [] };
}

function complete(session: Session, stage: Stage, next: Stage) {
  if (!session.completedStages.includes(stage)) session.completedStages.push(stage);
  session.stage = next;
}
function requireState(condition: unknown, message: string): asserts condition { if (!condition) throw new AppError(message, 409); }
function invalidate(session: Session) {
  session.approvedAt = undefined;
  session.validation = undefined;
  for (const name of ["schema.sql", "seed.sql", "validation.md", ...Object.values(diagramArtifactNames).flatMap(item => [item.source, item.image])]) delete session.artifacts[name];
  session.completedStages = session.completedStages.filter(stage => stage < 5);
  session.stage = 5;
}
const context = (session: Session) => ({ brief: session.description, intake: session.intake, interview: session.interview, choice: session.choice, revisions: session.changes, currentBusinessRules: session.design?.businessRules });
const initialQuestions: Question[] = [
  { id: "entities", category: categories[0], question: "What records do you need to keep, and which fields are required?", hint: "Include identifiers and required fields." },
  { id: "relationships", category: categories[1], question: "How are the records linked, and which links are optional?", hint: "For each link, say whether it connects one record or many." },
  { id: "volume", category: categories[2], question: "How much data do you expect now and over time?", hint: "An estimate or ‘unknown’ is fine." },
  { id: "queries", category: categories[3], question: "Which searches, reports, and updates matter most?", hint: "List the most common operations." },
  { id: "transactions", category: categories[4], question: "Can people update the same records at once, and which changes must succeed together?", hint: "Describe what should happen if two updates conflict." },
  { id: "security", category: categories[5], question: "Who can view or change sensitive data, and how long should it be kept?", hint: "Name any known access and retention rules." },
  { id: "rules", category: categories[6], question: "Which rules must the system always enforce?", hint: "Consider uniqueness, allowed values, and deletion rules." },
];

export function saveInterviewDraft(session: Session, answers: Record<string, string>) {
  if (session.stage !== 2 || session.interview.ready) return;
  session.interview.draftAnswers = Object.fromEntries(session.interview.pending
    .filter(question => Object.hasOwn(answers, question.id))
    .map(question => [question.id, answers[question.id]]));
}
const revisedSchema = z.object({ design: designSchema, selected: choiceSchema.shape.selected, summary: z.string().min(10), rationale: z.string().min(30), comparison: choiceSchema.shape.comparison });
function validateChoice(choice: z.infer<typeof choiceSchema>) {
  if (new Set(choice.comparison.map(item => item.dbms)).size !== 4) throw new AppError("DBMS comparison must contain all four distinct options.");
}

export type WorkflowAction = { action: "intake" | "interview" | "selection" | "design" | "design-document" | "revision" | "diagram" | "approve" | "sql" | "config"; answers?: Record<string, string>; request?: string; part?: number; diagram?: DiagramKind; config?: ProviderConfig; apiKey?: string; apiKeys?: ApiKeys; agentConfigs?: AgentConfigs };

export async function draftInterviewAnswers(session: Session, existing: Record<string, string> = {}, apiKeys?: string | ApiKeys): Promise<Record<string, string>> {
  requireState(session.completedStages.includes(1) && !session.interview.ready && session.interview.pending.length, "Complete intake first; automatic answers are only available during an unfinished interview.");
  const questions = session.interview.pending.filter(question => !existing[question.id]?.trim());
  const answers = Object.fromEntries(session.interview.pending.filter(question => existing[question.id]?.trim()).map(question => [question.id, existing[question.id]]));
  if (!questions.length) return answers;
  if (session.mode === "demo") {
    for (const question of questions) answers[question.id] = demoAnswers[question.id] || "Assumption for review: use the simplest approach consistent with the example brief.";
    recordDemo(session, "interview", { phase: "autofill", questions, existingAnswers: existing }, { answers });
    return answers;
  }
  const result = await callModel(session, "interview", z.object({ answers: z.array(z.object({ id: z.string().min(1).max(60), answer: z.string().trim().min(2).max(12000) })).min(1).max(14) }), { phase: "autofill", brief: session.description, questions: questions.map(({ id, question }) => ({ id, question })), existingAnswers: answers, priorAnswers: session.interview.rounds.flatMap(round => Object.values(round.answers)) }, apiKeys, draft => {
    if (draft.answers.length !== questions.length || new Set(draft.answers.map(answer => answer.id)).size !== questions.length || draft.answers.some(answer => !questions.some(question => question.id === answer.id))) throw new AppError("Automatic answers must match each unanswered question exactly once.");
  });
  for (const answer of result.answers) answers[answer.id] = answer.answer;
  return answers;
}

export async function reasonableInterviewAnswers(session: Session, apiKeys?: string | ApiKeys): Promise<Record<string, string>> {
  requireState(session.completedStages.includes(1) && !session.interview.ready && session.interview.pending.length, "Complete intake first; reasonable fill is only available during an unfinished interview.");
  const questions = session.interview.pending;
  if (session.mode === "demo") return Object.fromEntries(questions.map(({ id }) => [id, ""]));
  const result = await callModel(session, "interview", z.object({ answers: z.array(z.object({ id: z.string().min(1).max(60), answered: z.boolean().optional(), answer: z.string().max(12000).default("") })).min(1).max(14) }), { phase: "reasonable-autofill", intake: session.intake, questions: questions.map(({ id, question }) => ({ id, question })) }, apiKeys, draft => {
    if (draft.answers.length !== questions.length || new Set(draft.answers.map(answer => answer.id)).size !== questions.length || draft.answers.some(answer => !questions.some(question => question.id === answer.id)) || draft.answers.some(answer => (answer.answered ?? Boolean(answer.answer.trim())) && answer.answer.trim().length < 2)) throw new AppError("Reasonable answers must match each pending question and leave unanswered questions blank.");
  });
  return Object.fromEntries(result.answers.map(({ id, answered, answer }) => [id, (answered ?? Boolean(answer.trim())) ? answer.trim() : ""]));
}

export async function transition(session: Session, action: WorkflowAction): Promise<Session> {
  const logStart = session.logs.length;
  const startedAt = new Date().toISOString();
  try {
    return await applyTransition(session, action);
  } finally {
    recordProvenance(session, logStart, startedAt);
    writeGenerationLog(session);
  }
}

async function applyTransition(session: Session, action: WorkflowAction): Promise<Session> {
  const demo = session.mode === "demo";
  const apiKey = action.apiKeys ?? action.apiKey;
  if (action.agentConfigs) {
    if (demo || Object.values(action.agentConfigs).some(config => config?.provider === "demo")) throw new AppError("Agent overrides require a live workspace and live providers.");
    session.agentConfigs = {};
  }
  if (action.action === "config") {
    if (!action.config && !action.agentConfigs) throw new AppError("Missing provider configuration.");
    if (action.config) {
      if ((action.config.provider === "demo") !== demo) throw new AppError("Create a new workspace to switch between the example and live AI. This preserves provenance.");
      session.config = action.config;
    }
  } else if (action.action === "intake") {
    requireState(!session.completedStages.includes(1), "Intake is already complete. Create a new workspace for a different brief.");
    if (session.description.trim().length < 30) throw new AppError("Describe your system in at least 30 characters.");
    const intake = demo ? structuredClone(demoIntake) : await callModel(session, "intake", intakeSchema, { description: session.description }, apiKey);
    const initial = { ready: false, questions: demo ? demoQuestions : structuredClone(initialQuestions), rationale: "Confirm the requirements and note any unknowns.", summary: "" };
    if (demo) { recordDemo(session, "intake", session.description, intake); recordDemo(session, "interview", { phase: "initial" }, initial); }
    session.intake = intake;
    session.title = intake.title;
    session.interview.pending = initial.questions;
    session.interview.rationale = initial.rationale;
    writeIntake(session); writeRequirements(session);
    complete(session, 1, 2);
  } else if (action.action === "interview") {
    requireState(session.completedStages.includes(1) && !session.interview.ready && session.interview.pending.length, "Complete intake first, or continue to DBMS selection if the interview is done.");
    const answers = action.answers ?? {};
    for (const question of session.interview.pending) if (!answers[question.id] || answers[question.id].trim().length < 2) throw new AppError(`Please answer: ${question.question}`);
    const round = { questions: session.interview.pending, answers: Object.fromEntries(session.interview.pending.map(question => [question.id, answers[question.id].trim()])), at: new Date().toISOString() };
    const rounds = [...session.interview.rounds, round];
    const ready = rounds.length >= 2;
    const gap = session.intake?.risks[0];
    const questions: Question[] = ready ? [] : demo ? demoFollowups : [{
      id: "confirm_open_requirements", category: categories[6],
      question: "What open requirements or edge cases should the design account for?",
      hint: gap ? `One intake concern: ${gap} Correct it if needed, or say “none”.` : "Correct or clarify earlier answers, or say “none”.",
    }];
    const next = {
      ready, questions,
      rationale: ready ? "Both rounds are recorded. Unspecified details remain open or need documented assumptions." : "Review the remaining gaps and clarify anything the design should account for.",
      summary: rounds.flatMap(item => item.questions.map(question => `${question.category} — ${question.question}\n${item.answers[question.id]}`)).join("\n\n"),
    };
    if (demo) recordDemo(session, "interview", { rounds }, next);
    session.interview = { rounds, pending: next.questions, ready: next.ready, summary: next.summary, rationale: next.rationale };
    writeRequirements(session);
    if (next.ready) complete(session, 2, 3);
  } else if (action.action === "selection") {
    requireState(session.interview.ready && !session.choice, "Finish the interview before choosing a DBMS; use revisions to change an existing choice.");
    const selectionInput = { brief: session.description, requirements: session.interview.summary.slice(0, 6000) };
    const choice = demo ? structuredClone(demoChoice) : await callModel(session, "selection", choiceSchema, selectionInput, apiKey, validateChoice);
    if (demo) recordDemo(session, "selection", context(session), choice);
    session.choice = choice;
    writeChoice(session); complete(session, 3, 4);
  } else if (action.action === "design") {
    requireState(session.choice && !session.design, "Choose a DBMS first; use revisions to update an existing design.");
    if (demo) {
      const design = demoDesign();
      validateDesign(design);
      recordDemo(session, "design", context(session), design);
      session.design = design; session.designVersion = 1;
      writeDesign(session); complete(session, 4, 5);
    } else {
      if (!session.designDraft) delete session.designTextParts;
      const previousTableCount = session.designDraft?.tables.length ?? 0;
      const design = await advanceDesign(session, apiKey);
      if (design || (session.designDraft?.tables.length ?? 0) !== previousTableCount) {
        for (const names of Object.values(diagramArtifactNames)) {
          delete session.artifacts[names.source];
          delete session.artifacts[names.image];
        }
      }
      if (!design) {
        if (session.designDraft) session.designTextParts = designDraftTextOutputs(session.designDraft);
        return session;
      }
      validateDesign(design);
      session.design = design;
      session.designVersion = 1;
      delete session.designDraft;
      session.designTextParts = [];
      writeDesign(session);
      complete(session, 4, 5);
    }
  } else if (action.action === "design-document") {
    requireState(session.design && session.choice, "Finish the design before generating its explanations.");
    const index = action.part;
    requireState(Number.isInteger(index) && index! >= 0 && index! < designDocumentNames.length, "Choose one of the four design documents.");
    const part = index!;
    if (demo) return session;
    const result = await callModel(session, "design", z.object({ content: z.string().trim().min(40).max(6000) }), designDocumentInput(session, part), apiKey, undefined, { prompt: "design-document", label: "document " + designDocumentTitles[part] });
    const output = { name: designDocumentNames[part], title: designDocumentTitles[part], content: result.content };
    session.designTextParts = [...(session.designTextParts ?? []).filter(item => item.name !== output.name), output].sort((a, b) => designDocumentNames.indexOf(a.name) - designDocumentNames.indexOf(b.name));
    writeDesignTextParts(session);
  } else if (action.action === "revision") {
    requireState(session.design && session.choice, "Generate a design before requesting revisions.");
    if (!action.request || action.request.trim().length < 8) throw new AppError("Describe your revision in at least 8 characters.");
    let revision: z.infer<typeof revisedSchema>;
    if (demo) {
      const design = structuredClone(session.design);
      const request = action.request.toLowerCase();
      const target = request.includes("sqlite") ? "SQLite" : request.includes("mysql") || request.includes("mariadb") ? "MySQL" : request.includes("sql server") ? "SQL Server" : request.includes("postgres") ? "PostgreSQL" : undefined;
      if (target) revision = { design, selected: target, summary: `Switched target to ${target}; all logical types, documentation and subsequent SQL regenerate from the canonical model.`, rationale: `The explicit demonstration revision requests ${target}. This overrides the original production recommendation for comparison/testing. Review its concurrency and deployment trade-offs against the confirmed requirements.`, comparison: session.choice.comparison.map(item => ({ ...item, verdict: item.dbms === target ? "Selected by explicit user revision" : "Not selected after user override" })) };
      else if (request.includes("phone")) {
        const members = design.tables.find(table => table.name === "members")!;
        if (members.columns.some(column => column.name === "phone")) throw new AppError("The phone column is already present. Try a DBMS switch, or use live AI for another revision.");
        members.columns.push({ name: "phone", type: "string", nullable: true, description: "Optional member phone number in international format", length: 30 });
        members.rows.forEach((row, index) => { row.phone = index === 1 ? null : `+1-202-555-01${String(index + 10)}`; });
        members.functionalDependencies = members.functionalDependencies.map(dependency => `${dependency}, phone`);
        design.security.push("Member phone numbers are optional private contact details; restrict access and include them in anonymization.");
        revision = { design, selected: session.choice.selected, summary: "Added optional private member phone numbers, realistic/null sample values, updated functional dependencies and privacy handling. All design artifacts regenerate.", rationale: session.choice.rationale, comparison: session.choice.comparison };
      } else throw new AppError("Offline example revisions support ‘Add an optional phone number to members’ or ‘Switch to SQLite / PostgreSQL / MySQL / SQL Server’. Arbitrary natural-language changes require a live model.");
      recordDemo(session, "revision", { request: action.request }, revision);
    } else revision = await callModel(session, "revision", revisedSchema, { ...context(session), design: session.design, request: action.request }, apiKey, result => { validateDesign(result.design); validateChoice({ selected: result.selected, rationale: result.rationale, comparison: result.comparison }); });
    validateDesign(revision.design);
    session.design = revision.design;
    delete session.designTextParts;
    session.choice = { selected: revision.selected, rationale: revision.rationale, comparison: revision.comparison };
    session.designVersion += 1;
    session.changes.push({ version: session.designVersion, at: new Date().toISOString(), request: action.request, summary: revision.summary, files: ["requirements.md", "dbms-choice.md", ...designFileNames, "schema.sql (invalidated)", "seed.sql (invalidated)", "validation.md (invalidated)"] });
    invalidate(session); writeRequirements(session); writeChoice(session); writeDesign(session);
  } else if (action.action === "diagram") {
    requireState(session.choice && (session.design || session.designDraft?.tables.length), "Generate at least one table before drawing a diagram.");
    const diagramDesign = session.design ?? { ...session.designDraft!.plan, tables: session.designDraft!.tables };
    const kind = action.diagram;
    if (!kind || !(kind in diagramArtifactNames)) throw new AppError("Choose the conceptual or logical diagram.");
    const names = diagramArtifactNames[kind];
    let source: string;
    if (demo) {
      source = validateMermaid(mermaidDiagram(diagramDesign, kind === "logical" ? session.choice.selected : undefined, kind));
      recordDemo(session, "diagram", { kind, design: diagramDesign.name }, { mermaid: source });
    } else {
      const result = await callModel(session, "diagram", diagramSchema, diagramAgentInput(diagramDesign, kind, session.choice.selected), apiKey, value => { validateMermaid(value.mermaid); }, { prompt: "diagram", label: "draw " + kind + " diagram" });
      source = validateMermaid(result.mermaid);
    }
    const png = await renderMermaidPng(source);
    artifact(session, names.source, source, 4);
    binaryArtifact(session, names.image, png, "image/png", 4);
    if (session.design) writeDesign(session);
  } else if (action.action === "approve") {
    requireState(session.design && session.choice && !session.approvedAt, "Generate and review the design before approving it.");
    session.approvedAt = new Date().toISOString();
    writeChangelog(session); complete(session, 5, 6);
  } else if (action.action === "sql") {
    requireState(session.design && session.choice && session.approvedAt, "Explicitly approve the current design before SQL generation.");
    const maxAttempts = 3;
    let repaired = false;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const sql = generateSQL(session.design!, session.choice.selected);
      const result = await validateSQL(session.design!, session.choice.selected);
      result.attempts = attempt;
      session.validation = result; session.validationHistory.push(result);
      if (result.status !== "failed") {
        if (repaired) {
          invalidate(session);
          session.validation = result;
          writeDesign(session); writeValidation(session, result);
          break;
        }
        artifact(session, "schema.sql", sql.schema, 6); artifact(session, "seed.sql", sql.seed, 6);
        writeValidation(session, result); complete(session, 6, 6);
        break;
      }
      writeValidation(session, result);
      if (demo || attempt === maxAttempts) break;
      const current = session.design!;
      const tablePatch = designSchema.shape.tables.element.partial().required({ name: true });
      const repairSchema = z.object({ tables: z.array(tablePatch).min(1) });
      type TablePatch = z.infer<typeof tablePatch>;
      const mergeRepair = (tables: TablePatch[]): Design => designSchema.parse({ ...current, tables: current.tables.map(table => ({ ...table, ...tables.find(item => item.name === table.name) })) });
      const errorText = (result.error ?? "").toLowerCase();
      const matches = current.tables.filter(table => errorText.includes(table.name.toLowerCase()) || table.checks.some(check => errorText.includes(check.name.toLowerCase()) || errorText.includes(check.expression.toLowerCase())) || table.indexes.some(index => errorText.includes(index.name.toLowerCase())));
      const targets = matches.length === 1 ? matches : current.tables;
      const fixed = await callModel(session, "repair", repairSchema, { dbms: session.choice.selected, requirements: session.interview.summary.slice(0, 1000), tables: targets, otherTables: current.tables.filter(table => !targets.includes(table)).map(table => ({ name: table.name, primaryKey: table.primaryKey, unique: table.unique, rows: table.rows.map(row => Object.fromEntries([...table.primaryKey, ...table.unique.flat()].map(key => [key, row[key]]))) })), error: result.error, validationAttempt: attempt }, apiKey, candidate => {
        const names = candidate.tables.map(table => table.name);
        if (new Set(names).size !== names.length || names.some(name => !current.tables.some(table => table.name === name))) throw new AppError("Return only distinct existing tables that need repair.");
        if (candidate.tables.some(table => Object.keys(table).length < 2)) throw new AppError("Include at least one changed field for each table.");
        validateDesign(mergeRepair(candidate.tables));
      }, { prompt: "repair", label: "SQL repair" });
      session.design = mergeRepair(fixed.tables); session.designVersion += 1; repaired = true;
      session.changes.push({ version: session.designVersion, at: new Date().toISOString(), request: "Automatic execution-validation repair", summary: `Corrected canonical model after ${result.engine} rejected execution: ${result.error}. Approval invalidated; review is required before exporting SQL.`, files: ["requirements.md", ...designFileNames, "schema.sql (invalidated)", "seed.sql (invalidated)"] });
      invalidate(session); writeRequirements(session); writeDesign(session);
    }
    if (repaired && !session.completedStages.includes(6)) { session.approvedAt = undefined; session.stage = 5; writeChangelog(session); }
  }
  return session;
}

export { demoAnswers };

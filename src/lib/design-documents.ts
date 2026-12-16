import { automaticIndexes, columnDomainChecks, relationshipIsUnique, sqlType } from "./design";
import { diagramArtifactNames } from "./diagram-contract";
import { withProvenance } from "./provenance";
import type { DesignDraft, Session, Table } from "./types";

export const designDocumentNames = ["conceptual-model.md", "logical-schema.md", "normalization.md", "assumptions.md"];
export const designDocumentTitles = ["Conceptual model", "Logical schema", "Normalization analysis", "Assumptions and remaining ambiguity"];

export function designDocumentInput(session: Session, index: number) {
  const design = session.design!;
  const tables = design.tables;
  if (index === 0) return { name: design.name, overview: design.overview, entities: tables.map(table => ({ name: table.name, purpose: table.purpose, attributes: table.columns.slice(0, 16).map(column => column.name), relationships: table.foreignKeys.map(key => `${key.columns.join(", ")} -> ${key.refTable}(${key.refColumns.join(", ")})`) })), businessRules: design.businessRules.slice(0, 10) };
  if (index === 1) return { dbms: session.choice!.selected, tables: tables.map(table => ({ name: table.name, columns: table.columns.map(column => `${column.name} ${sqlType(column, session.choice!.selected)}${column.nullable ? " nullable" : " required"}`), primaryKey: table.primaryKey, unique: table.unique, foreignKeys: table.foreignKeys.map(key => ({ columns: key.columns, table: key.refTable, references: key.refColumns, onDelete: key.onDelete })), checks: table.checks.map(check => check.name + ": " + check.expression), indexes: table.indexes.map(index => ({ name: index.name, columns: index.columns, unique: index.unique })) })) };
  if (index === 2) return { tables: tables.map(table => ({ name: table.name, functionalDependencies: table.functionalDependencies.slice(0, 8), normalization: table.normalization })), denormalizations: design.denormalizations };
  return { assumptions: design.assumptions, businessRules: design.businessRules, security: design.security, pendingQuestions: session.interview.pending.map(question => question.question), deferredAnswers: session.interview.rounds.flatMap(round => round.questions.filter(question => /unknown|not sure|unsure|not decided|later/i.test(round.answers[question.id] ?? "")).map(question => ({ question: question.question, answer: round.answers[question.id] }))) };
}

export function designDraftTextOutputs(draft: DesignDraft) {
  const completed = new Map(draft.tables.map(table => [table.name, table]));
  const status = (name: string) => completed.has(name) ? "generated" : "waiting for its table request";
  const outputs = [
    { name: designDocumentNames[0], title: "Conceptual model", content: ["# Conceptual model (draft)", draft.plan.name, draft.plan.overview, "## Entities", ...draft.plan.tables.map(table => `- **${table.name}** — ${table.purpose} (${status(table.name)}).`), "## Relationships", ...draft.tables.flatMap(table => table.foreignKeys.map(key => `- ${table.name} references ${key.refTable} through ${key.columns.join(", ")}.`))].join("\n\n") },
    { name: designDocumentNames[1], title: "Logical schema", content: ["# Logical schema (draft)", ...draft.plan.tables.map(planned => {
      const table = completed.get(planned.name);
      return table ? `## ${table.name}\n\n${table.purpose}\n\n${table.columns.map(column => `- ${column.name}: ${column.type}${column.nullable ? " (optional)" : " (required)"} — ${column.description}`).join("\n")}\n\nPrimary key: ${table.primaryKey.join(", ")}.` : `## ${planned.name}\n\n${planned.purpose}\n\nWaiting for this table's design request.`;
    })].join("\n\n") },
    { name: designDocumentNames[2], title: "Normalization analysis", content: ["# Normalization analysis (draft)", ...draft.plan.tables.map(planned => {
      const table = completed.get(planned.name);
      return table ? `## ${table.name}\n\nFunctional dependencies: ${table.functionalDependencies.join("; ")}\n\n${table.normalization}` : `## ${planned.name}\n\nWaiting for this table's design request.`;
    })].join("\n\n") },
    { name: designDocumentNames[3], title: "Assumptions and remaining ambiguity", content: ["# Assumptions and remaining ambiguity (draft)", "## Assumptions", paragraphs(draft.plan.assumptions), "## Business rules", paragraphs(draft.plan.businessRules), "## Security", paragraphs(draft.plan.security), "## Deliberate denormalization", paragraphs(draft.plan.denormalizations), `\n${completed.size} of ${draft.plan.tables.length} tables generated.`].join("\n\n") },
  ];
  return outputs;
}

export function deferredDecisionsMarkdown(session: Session) {
  const decisions = [
    ...session.interview.pending.map(question => `- **Deferred — follow-up needed:** ${question.question}`),
    ...(session.design?.assumptions ?? []).map(assumption => `- **Deferred — assumption for review:** ${assumption}`),
  ];
  return decisions.length ? decisions.join("\n") : "- None. No interview follow-ups or unconfirmed design assumptions remain.";
}

function withDiagram(session: Session, markdown: string, kind: "conceptual" | "logical") {
  const names = diagramArtifactNames[kind];
  if (session.artifacts[names.image]?.mime !== "image/png") return markdown;
  return markdown + "\n\n![" + names.label + "](" + names.image + ")";
}

function paragraphs(items: string[], fallback = "None identified.") {
  return items.length ? items.join("\n\n") : fallback;
}

function relationships(table: Table) {
  return table.foreignKeys.map(key => {
    const optional = key.columns.some(name => table.columns.find(column => column.name === name)?.nullable);
    const one = relationshipIsUnique(table, key.columns);
    return "Each " + table.name + " record " + (optional ? "may reference zero or one " : "must reference exactly one ") + key.refTable + " record through " + key.columns.join(", ") + ". Each " + key.refTable + " record can have zero " + (one ? "or one" : "or many") + " related " + table.name + " records. The relationship is " + (one ? "one-to-one" : "many-to-one") + "; parent deletion uses " + key.onDelete + ".";
  });
}

export function designTextOutputs(session: Session): { name: string; title: string; content: string }[] {
  if (!session.design || !session.choice) return [];
  const design = session.design;
  const dbms = session.choice.selected;
  const version = "Design version: " + session.designVersion + ". Target database: " + dbms + ".";
  const conceptual = [
    "Conceptual model: " + design.name, version,
    "This text explains the entity-relationship diagram without requiring an image. Entities represent the things the system records; relationships describe how their records connect.",
    design.overview,
    "Entities", paragraphs(design.tables.map(table => table.name + ": " + table.purpose + "\nAttributes: " + table.columns.map(column => column.name + ": " + column.description).join("; ") + ".")),
    "Relationships and cardinality", paragraphs(design.tables.flatMap(relationships), "There are no cross-entity relationships in this design."),
    "Business rules and enforcement", paragraphs(design.businessRules),
  ].join("\n\n");
  const logical = [
    "Logical schema: " + design.name, version,
    "This text explains the logical schema diagram: each entity becomes a table, attributes become typed columns, and primary and foreign keys identify and connect records. IDs are supplied by the application; automatic ID allocation is not assumed.",
    ...design.tables.map(table => [
      "Table: " + table.name + ". " + table.purpose,
      "Attributes:\n" + table.columns.map(column => column.name + ": " + sqlType(column, dbms) + "; " + (column.nullable ? "optional, NULL allowed" : "required, NULL not allowed") + "; " + column.description + (column.default === undefined ? ". No default value." : ". Default value: " + JSON.stringify(column.default) + ".")).join("\n"),
      "Primary key: " + table.primaryKey.join(", ") + ". This uniquely identifies each record.",
      "Additional unique keys: " + (table.unique.map(names => "(" + names.join(", ") + ")").join("; ") || "none beyond the primary key") + ".",
      "Foreign keys:\n" + paragraphs(table.foreignKeys.map(key => table.name + "(" + key.columns.join(", ") + ") references " + key.refTable + "(" + key.refColumns.join(", ") + "). On parent deletion: " + (dbms === "SQL Server" && key.onDelete === "RESTRICT" ? "NO ACTION" : key.onDelete) + "."), "None."),
      "Row checks:\n" + paragraphs(table.checks.map(check => check.name + ": " + check.expression), "No additional row checks declared."),
      "Compiler-enforced column domains:\n" + paragraphs(columnDomainChecks(table, dbms), "No additional column-domain checks beyond the declared types."),
      "Indexes:\n" + paragraphs([...table.indexes, ...automaticIndexes(table)].map(index => index.name + " on " + index.columns.join(", ") + (index.unique ? "; values must be unique." : "; supports lookups.")), "No additional indexes declared. Primary and unique keys are indexed by the database."),
      "Synthetic sample records: " + table.rows.length + ".",
    ].join("\n\n")),
    "Security and privacy", paragraphs(design.security),
    "Security policies describe architectural requirements. Application authentication, encryption at rest and database role provisioning must be implemented at deployment. The SQL export does not create credentials or privileged users.",
  ].join("\n\n");
  const normalization = [
    "Normalization analysis: " + design.name, version,
    "This text explains the dependency structure behind the schema. First normal form requires atomic attributes and unique rows. Second normal form excludes partial dependencies on part of a composite candidate key. Third normal form excludes non-key transitive dependencies. A surrogate primary key alone does not prove third normal form.",
    ...design.tables.map(table => "Table: " + table.name + "\n\nFunctional dependencies:\n" + table.functionalDependencies.join("\n") + "\n\nNormal-form assessment:\n" + table.normalization),
    "Deliberate denormalization", paragraphs(design.denormalizations, "No deliberate denormalization. Every table is intended to satisfy at least third normal form."),
    "Validation boundary", "Execution checks establish syntax and constraint/sample-data compatibility, not the truth of functional dependencies. A human must confirm the business semantics and normalization claims.",
  ].join("\n\n");
  const assumptions = [
    "Assumptions and remaining ambiguity: " + design.name, version,
    "This text explains the assumptions needed to interpret the model and its relationships. Review these decisions before approving the design; unconfirmed assumptions are not established user requirements.",
    "Deferred decisions", deferredDecisionsMarkdown(session),
    "Operational assumptions",
    "Run the schema and sample data in an existing empty database with suitable CREATE privileges, never directly against production.",
    "All sample records are synthetic. They are not an exhaustive performance, concurrency or security test. Monetary decimal values are illustrative; production applications need exact decimal serialization.",
    "All four explanations and the SQL derive from one canonical design model, included as design.json in the export. Business rules involving multiple rows, authorization or concurrency require the stated application/transaction controls unless an actual database constraint enforces them.",
    session.mode === "demo" ? "This is the labelled offline coworking example, not an AI interpretation of an arbitrary brief." : "This model-generated design requires human domain review before production use.",
  ].join("\n\n");
  return [
    { name: designDocumentNames[0], title: "Conceptual model", content: withDiagram(session, withProvenance(session, designDocumentNames[0], session.designTextParts?.find(part => part.name === designDocumentNames[0])?.content ?? conceptual), "conceptual") },
    { name: designDocumentNames[1], title: "Logical schema", content: withDiagram(session, withProvenance(session, designDocumentNames[1], session.designTextParts?.find(part => part.name === designDocumentNames[1])?.content ?? logical), "logical") },
    { name: designDocumentNames[2], title: "Normalization analysis", content: withProvenance(session, designDocumentNames[2], session.designTextParts?.find(part => part.name === designDocumentNames[2])?.content ?? normalization) },
    { name: designDocumentNames[3], title: "Assumptions and remaining ambiguity", content: withProvenance(session, designDocumentNames[3], session.designTextParts?.find(part => part.name === designDocumentNames[3])?.content ?? assumptions) },
  ];
}

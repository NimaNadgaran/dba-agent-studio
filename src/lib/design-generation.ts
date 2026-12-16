import { createHash } from "node:crypto";
import { z } from "zod";
import { validateDesign } from "./design";
import { callModel } from "./provider";
import { AppError, designPlanSchema, designSchema, type ApiKeys, type Column, type Design, type DesignPlan, type Session, type Table } from "./types";

function validatePlan(plan: DesignPlan) {
  const preceding = new Set<string>();
  for (const table of plan.tables) {
    if (preceding.has(table.name)) throw new AppError("Each planned table must have a distinct name.");
    if (new Set(table.dependsOn).size !== table.dependsOn.length || table.dependsOn.some(parent => !preceding.has(parent))) throw new AppError("List tables in parent-first order. Dependencies must name distinct earlier tables, never the table itself. Avoid circular relationships.");
    preceding.add(table.name);
  }
}

const concurrency = () => Math.max(1, Math.min(6, Math.floor(Number(process.env.LLM_DESIGN_CONCURRENCY) || 4)));

const typeAliases: Record<string, Column["type"]> = {
  int: "integer", serial: "integer", smallint: "integer", tinyint: "integer", number: "decimal", numeric: "decimal",
  money: "decimal", float: "decimal", double: "decimal", real: "decimal", varchar: "string", char: "string",
  character: "string", nvarchar: "string", longtext: "text", mediumtext: "text", datetime: "timestamp",
  "date-time": "timestamp", time: "timestamp", bool: "boolean", object: "json", array: "json",
};
const allowedTypes = new Set<string>(designSchema.shape.tables.element.shape.columns.element.shape.type.options);
const modelTableSchema = designSchema.shape.tables.element.omit({ functionalDependencies: true, normalization: true });

function coerceTable(value: unknown): unknown {
  if (!value || typeof value !== "object" || !("table" in value)) return value;
  const table = (value as { table: unknown }).table;
  if (!table || typeof table !== "object") return value;
  const columns = (table as { columns?: unknown }).columns;
  if (!Array.isArray(columns)) return value;
  for (const column of columns) {
    if (!column || typeof column !== "object") continue;
    const entry = column as Record<string, unknown>;
    const type = typeof entry.type === "string" ? entry.type.trim().toLowerCase() : "";
    entry.type = allowedTypes.has(type) ? type : typeAliases[type] ?? "string";
    if (entry.type !== "string" && entry.type !== "text") delete entry.length;
    if (entry.type !== "decimal") { delete entry.precision; delete entry.scale; }
  }
  return value;
}

function derivedDependencies(table: Pick<Table, "columns" | "primaryKey" | "unique">): string[] {
  const keyText = (key: string[]) => key.join(", ");
  const keys = [keyText(table.primaryKey), ...table.unique.map(keyText)];
  return [...new Set(keys)].map((key, index) => {
    const names = key.split(", ");
    const others = table.columns.map(column => column.name).filter(name => !names.includes(name));
    return `${key}${index ? " (candidate)" : ""} -> ${others.join(", ") || "no non-key attributes"}`;
  });
}

function sanitizeChecks(table: Omit<Table, "functionalDependencies" | "normalization">) {
  table.checks = table.checks.map(check => ({ ...check, expression: check.expression.replace(/\bchar_length\s*\(/gi, "length(").trim() }))
    .filter(check => {
      const unquoted = check.expression.replace(/'(?:''|[^'])*'/g, "''");
      if (/;|--|\/\*|\*\/|\b(select|insert|update|delete|drop|alter|create|exec|execute|pragma|attach|detach|load_extension|pg_|sleep|benchmark)\b/i.test(unquoted)) return false;
      return [...check.expression.matchAll(/\b([a-z_][a-z0-9_]*)\s*\(/gi)].every(match => ["in", "not", "and", "or", "coalesce", "abs", "lower", "upper", "length"].includes(match[1].toLowerCase()));
    });
}

function effectiveValue(row: Record<string, unknown>, column: Column) {
  return Object.hasOwn(row, column.name) ? row[column.name] : column.default ?? null;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function stableUuid(seed: string) {
  const hex = createHash("sha256").update(seed).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function repairUuids(table: Omit<Table, "functionalDependencies" | "normalization">) {
  for (const column of table.columns.filter(item => item.type === "uuid")) {
    for (const row of table.rows as Record<string, unknown>[]) {
      const value = row[column.name];
      if (typeof value === "string" && !uuidPattern.test(value)) row[column.name] = stableUuid(`${table.name}.${column.name}.${value}`);
    }
  }
}

function repairSeedForeignKeys(table: Omit<Table, "functionalDependencies" | "normalization">, parents: Table[]) {
  for (const key of table.foreignKeys) {
    const parent = parents.find(candidate => candidate.name === key.refTable);
    if (!parent) continue;
    const refColumns = key.refColumns.map(name => parent.columns.find(column => column.name === name)).filter((column): column is Column => Boolean(column));
    if (refColumns.length !== key.refColumns.length || !parent.rows.length) continue;
    const parentKeys = parent.rows.map(row => refColumns.map(column => effectiveValue(row as Record<string, unknown>, column)));
    const valid = new Set(parentKeys.map(values => JSON.stringify(values)));
    const used = new Set<string>();
    const sourceColumns = key.columns.map(name => table.columns.find(column => column.name === name)!);
    const invalidRows: Record<string, unknown>[] = [];
    for (const row of table.rows as Record<string, unknown>[]) {
      const current = sourceColumns.map(column => effectiveValue(row, column));
      if (current.some(value => value === null)) continue;
      const signature = JSON.stringify(current);
      if (valid.has(signature) && !used.has(signature)) used.add(signature);
      else if (!valid.has(signature)) invalidRows.push(row);
    }
    let cursor = 0;
    for (const row of invalidRows) {
      const unused = parentKeys.find(values => !used.has(JSON.stringify(values)));
      const values = unused ?? parentKeys[cursor++ % parentKeys.length];
      used.add(JSON.stringify(values));
      values.forEach((value, position) => { row[key.columns[position]] = value; });
    }
  }
}

export function normalizeTable(table: Omit<Table, "functionalDependencies" | "normalization">, parents: Table[] = []): Table {
  sanitizeChecks(table);
  repairUuids(table);
  repairSeedForeignKeys(table, parents);
  repairSeedKeys(table);
  return {
    ...table,
    functionalDependencies: derivedDependencies(table),
    normalization: `${table.name} is assessed from its declared primary key${table.unique.length ? " and candidate unique keys" : ""}: columns are atomic, non-key attributes do not depend on only part of a composite key, and no non-key attribute is derived from another non-key attribute. Business semantics need human review.`,
  };
}

function distinctValue(column: Column, value: unknown, attempt: number): unknown {
  if (column.type === "string" || column.type === "text") {
    const text = String(value);
    const suffix = `-${attempt}`;
    if (text.includes("@") && !text.endsWith(suffix)) {
      const [local, domain] = text.split("@");
      return `${local.slice(0, Math.max(1, (column.length ?? 255) - domain.length - suffix.length - 1))}${suffix}@${domain}`;
    }
    return `${text.slice(0, Math.max(0, (column.length ?? 255) - suffix.length))}${suffix}`;
  }
  if (column.type === "integer" || column.type === "bigint") return typeof value === "number" ? value + attempt : value;
  if (column.type === "decimal") return typeof value === "number" ? value + attempt : value;
  if (column.type === "uuid") {
    const seed = String(value).replace(/-/g, "");
    if (seed.length !== 32) return value;
    return `${seed.slice(0, 20)}${(attempt + 1).toString(16).padStart(12, "0").slice(-12)}`.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  }
  if (column.type === "date" || column.type === "timestamp") {
    const date = new Date(String(value));
    if (!Number.isFinite(date.getTime())) return value;
    date.setUTCDate(date.getUTCDate() + attempt);
    return column.type === "date" ? date.toISOString().slice(0, 10) : date.toISOString();
  }
  return value;
}

function repairSeedKeys(table: Omit<Table, "functionalDependencies" | "normalization">) {
  const keys = [...new Map([table.primaryKey, ...table.unique, ...table.indexes.filter(index => index.unique).map(index => index.columns)].map(key => [JSON.stringify(key), key])).values()];
  const foreignColumns = new Set(table.foreignKeys.flatMap(key => key.columns));
  const seen = new Map<string, Set<string>>();
  for (const row of table.rows) {
    for (const key of keys) {
      const label = key.join(",");
      const signatures = seen.get(label) ?? new Set<string>();
      const signature = JSON.stringify(key.map(name => row[name] ?? null));
      if (signatures.has(signature)) {
        const editable = key.map(name => table.columns.find(column => column.name === name)!).filter(Boolean);
        const column = [...editable].sort((a, b) => Number(foreignColumns.has(a.name)) - Number(foreignColumns.has(b.name)))[0];
        if (column) {
          for (let attempt = 1; attempt < 100; attempt++) {
            const candidate = distinctValue(column, row[column.name], attempt);
            const next = JSON.stringify(key.map(name => name === column.name ? candidate : row[name] ?? null));
            if (!signatures.has(next)) { (row as Record<string, unknown>)[column.name] = candidate; break; }
          }
        }
        const repaired = JSON.stringify(key.map(name => row[name] ?? null));
        if (!signatures.has(repaired)) signatures.add(repaired);
      } else {
        signatures.add(signature);
      }
      seen.set(label, signatures);
    }
  }
}

export async function advanceDesign(session: Session, apiKeys?: string | ApiKeys): Promise<Design | undefined> {
  const summary = session.interview.summary.trim().slice(0, 2400);
  const confirmedAnswers = session.interview.rounds.flatMap(round => round.questions.map(question => ({ question: question.question.slice(0, 160), answer: (round.answers[question.id] ?? "").slice(0, 260) })));
  const requirements = { brief: session.description.slice(0, 700), requirements: summary, ...(!summary ? { confirmedAnswers: confirmedAnswers.slice(0, 8) } : {}), dbms: session.choice?.selected };
  if (!session.designDraft) {
    const plan = await callModel(session, "design", designPlanSchema, {
      brief: session.description.slice(0, 700),
      requirements: summary,
      phase: "plan",
      intake: session.intake ? { summary: session.intake.summary.slice(0, 700), actors: session.intake.actors.slice(0, 6), entities: session.intake.entities.slice(0, 12), processes: session.intake.processes.slice(0, 6), risks: session.intake.risks.slice(0, 6) } : undefined,
      ...(!summary ? { confirmedAnswers: confirmedAnswers.slice(0, 8) } : {}),
      dbms: session.choice?.selected,
    }, apiKeys, validatePlan, { prompt: "design-plan", label: "design plan" });
    session.designDraft = { plan, tables: [] };
    return;
  }
  const draft = session.designDraft;
  const parentContext = (target: DesignPlan["tables"][number], previous: typeof draft.tables) => previous.filter(table => target.dependsOn.includes(table.name)).map(table => {
    const unique = [...table.unique, ...table.indexes.filter(index => index.unique).map(index => index.columns)];
    const keyColumns = new Set([...table.primaryKey, ...unique.flat()]);
    return {
      name: table.name,
      primaryKey: table.primaryKey,
      unique,
      columns: table.columns.filter(column => keyColumns.has(column.name)),
      rows: table.rows.map(row => Object.fromEntries(Object.entries(row).filter(([name]) => keyColumns.has(name)))),
    };
  });
  const buildTable = async (target: DesignPlan["tables"][number], previous: typeof draft.tables) => {
    const result = await callModel(session, "design", z.preprocess(coerceTable, z.object({ table: modelTableSchema })), {
      ...requirements,
      phase: "table",
      plan: {
        businessRules: draft.plan.businessRules.slice(0, 12).map(rule => rule.slice(0, 240)),
        security: draft.plan.security.slice(0, 8).map(rule => rule.slice(0, 200)),
        assumptions: draft.plan.assumptions.slice(0, 8).map(rule => rule.slice(0, 200)),
      },
      target: { name: target.name, purpose: target.purpose, dependsOn: target.dependsOn },
      parents: parentContext(target, previous),
      reservedNames: previous.flatMap(table => [...table.indexes, ...table.checks].map(item => item.name)),
    }, apiKeys, (candidate: { table: Omit<Table, "functionalDependencies" | "normalization"> }) => {
      if (candidate.table.name !== target.name) throw new AppError("Return only the requested table: " + target.name + ".");
      if (candidate.table.foreignKeys.some(key => key.refTable !== target.name && !target.dependsOn.includes(key.refTable))) throw new AppError("Foreign keys may only reference this table or its declared dependencies. Use the supplied parent keys and rows exactly.");
      validateDesign(designSchema.parse({ ...draft.plan, tables: [...previous, normalizeTable(candidate.table, previous)] }));
    }, { prompt: "design-table", label: "design table " + target.name });
    return normalizeTable(result.table, previous);
  };
  let tables = [...draft.tables];
  while (tables.length < draft.plan.tables.length) {
    const built = new Set(tables.map(table => table.name));
    const wave = draft.plan.tables.filter(table => !built.has(table.name) && table.dependsOn.every(parent => built.has(parent))).slice(0, concurrency());
    if (!wave.length) throw new AppError("The saved design plan cannot be completed: its dependency order is circular. Delete the draft and regenerate the plan.", 409);
    const settled = await Promise.allSettled(wave.map(target => buildTable(target, tables)));
    const builtTables = settled.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
    const failure = settled.find(result => result.status === "rejected");
    const byName = new Map([...tables, ...builtTables].map(table => [table.name, table]));
    tables = draft.plan.tables.flatMap(planned => byName.get(planned.name) ?? []);
    session.designDraft = { plan: draft.plan, tables };
    if (failure) throw failure.reason;
    if (tables.length < draft.plan.tables.length) return;
  }
  const design = designSchema.parse({ ...draft.plan, tables });
  validateDesign(design);
  return design;
}

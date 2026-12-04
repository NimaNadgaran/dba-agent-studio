import { z } from "zod";
import { AppError, type Design, type DiagramKind, type Table } from "./types";

export const diagramSchema = z.object({ mermaid: z.string().min(10).max(30000) });

const forbidden = /<script|javascript:|<\/?[a-z][^>]*>|%%\{|\bclick\s|\bclassDef\b|\blinkStyle\b|\bstyle\s+[a-z]/i;

export function validateMermaid(raw: string): string {
  const source = raw.trim().replace(/^```(?:mermaid)?\s*/i, "").replace(/\s*```$/, "").trim();
  if (!/^erDiagram\b/.test(source)) throw new AppError("The diagram agent must return a Mermaid ER diagram beginning with 'erDiagram'.");
  if (source.length > 30000) throw new AppError("The Mermaid diagram is too large to render safely.");
  if (forbidden.test(source)) throw new AppError("The Mermaid diagram contains directives or markup outside a plain ER diagram.");
  if (!/\b[a-z][a-z0-9_]*\s*\{/.test(source) && !/--/.test(source)) throw new AppError("The Mermaid ER diagram declares no entities or relationships.");
  return source;
}

export function diagramColumns(table: Table, kind: DiagramKind) {
  if (kind === "logical") return table.columns;
  return table.columns.filter(column =>
    table.primaryKey.includes(column.name) ||
    table.foreignKeys.some(key => key.columns.includes(column.name))
  );
}

export function diagramAgentInput(design: Design, kind: DiagramKind, dbms: string) {
  return {
    kind,
    dbms,
    design: {
      name: design.name,
      overview: design.overview,
      tables: design.tables.map(table => ({
        name: table.name,
        purpose: table.purpose,
        columns: diagramColumns(table, kind).map(column => ({ name: column.name, type: column.type, nullable: column.nullable })),
        primaryKey: table.primaryKey,
        unique: table.unique,
        foreignKeys: table.foreignKeys.map(key => ({ columns: key.columns, refTable: key.refTable, refColumns: key.refColumns })),
      })),
    },
  };
}

export const diagramArtifactNames: Record<DiagramKind, { source: string; image: string; markdown: string; label: string }> = {
  conceptual: { source: "conceptual-model.mmd", image: "conceptual-model.png", markdown: "conceptual-model.md", label: "Conceptual ER diagram" },
  logical: { source: "logical-schema.mmd", image: "logical-schema.png", markdown: "logical-schema.md", label: "Relational schema diagram" },
};

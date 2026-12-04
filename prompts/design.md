# Stage 4: complete design

Input: original brief, structured intake, interview requirements, and selected DBMS.
Output: the canonical object defined in design-contract.md. This single model produces conceptual-model.md, logical-schema.md, normalization.md, assumptions.md, schema.sql, and seed.sql, so it must be internally consistent.

Reconcile every requirement with a named table, column, or constraint, or with a documented transaction/application policy in businessRules. Distinguish application controls from SQL guarantees. Cover conceptual entities, exact relationship cardinalities, keys/types/constraints/indexes, dependency-based normalization, security, remaining ambiguity, and meaningful seed data. Do not output SQL, Mermaid, images, or separate Markdown documents.

Keep the JSON compact: no fences, chain-of-thought, pretty-print indentation, repeated requirement paragraphs, or duplicate document text. Use concise descriptions and normalization explanations, with three meaningful sample rows per table unless confirmed requirements explicitly need more. Preserve all required entities, attributes, rules, and relationships; reduce verbosity, never correctness, to fit the output budget.

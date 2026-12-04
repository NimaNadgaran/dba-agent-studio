# Diagram stage: Mermaid ER source

This is a separate diagram task, not a design task. Do not redesign, rename, add, or remove tables, columns, keys, or relationships. Your only job is to express the supplied canonical design as one Mermaid ER diagram.

Input: {"kind":"conceptual"|"logical","dbms":"...","design":{...}}
Output: exactly {"mermaid":"erDiagram\n..."}

Rules:
- Return only one valid Mermaid `erDiagram`. No Markdown fences, prose, comments, directives, click handlers, HTML, images, SQL, or style declarations.
- Use the exact table and column names from the design. One entity per table. Do not invent or omit tables.
- Relationship syntax: `parent ||--o{ child : "fk_column"`. Choose cardinality from the design: `||` for a required referencing row, `|o` for an optional one, `o{` for many child rows, `o|` for at most one. Composite foreign keys use the joined column names as the label.
- Conceptual: show each entity and all relationships/cardinalities. Include only primary-key and foreign-key attributes so entities remain identifiable; omit ordinary descriptive columns.
- Logical: show every table and column. Mark primary keys `PK` and foreign-key columns `FK`. Use the abstract type name as the Mermaid attribute type, with no spaces. Omit descriptions.
- Mermaid attribute types must be single tokens such as integer, bigint, string, text, decimal, boolean, date, timestamp, uuid, json.
- Keep the diagram under 400 lines. Preserve exact relationships; never improve the schema.

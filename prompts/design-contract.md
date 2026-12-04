# Canonical design JSON contract

Return exactly one JSON object with this structure. It is the single source for conceptual-model.md, logical-schema.md, normalization.md, assumptions.md, schema.sql, and seed.sql. Do not return those files separately.

{
  "name": "System name",
  "overview": "Architecture summary, at least 30 characters",
  "tables": [{
    "name": "lowercase_snake_case",
    "purpose": "Purpose, at least 10 characters",
    "columns": [{
      "name": "lowercase_snake_case",
      "type": "integer",
      "nullable": false,
      "description": "Meaning of the attribute",
      "length": 255,
      "precision": 12,
      "scale": 2
    }],
    "primaryKey": ["id"],
    "unique": [["email"]],
    "foreignKeys": [{"columns":["parent_id"],"refTable":"parents","refColumns":["id"],"onDelete":"RESTRICT"}],
    "checks": [{"name":"table_named_check","expression":"amount >= 0"}],
    "indexes": [{"name":"table_lookup_idx","columns":["status"],"unique":false}],
    "functionalDependencies": ["id -> all non-key attributes", "email -> id and other attributes"],
    "normalization": "Explicit 1NF, 2NF, and 3NF analysis from actual candidate keys and dependencies, at least 20 characters",
    "rows": [{"id":1,"email":"alex@example.org"},{"id":2,"email":"maya@example.org"},{"id":3,"email":"sam@example.org"}]
  }],
  "assumptions": ["Reviewable assumption or unresolved ambiguity"],
  "businessRules": ["Each user rule and where it is enforced: SQL constraint or application/transaction policy"],
  "security": ["Roles, access boundaries, privacy, retention, and sensitive-data handling"],
  "denormalizations": ["Each deliberate 3NF departure with workload justification and consistency policy; empty when none"]
}

Completeness and model quality
- Cover every confirmed entity, attribute, relationship, cardinality, and business rule. Never compress a domain into a generic records table. Put genuinely unresolved items in assumptions.
- Reach at least 3NF or justify each departure. Base normalization on real candidate keys and dependencies; a surrogate key alone does not prove 3NF. Enumerations are CHECK-constrained columns or lookup tables, and mutable labels are not duplicated as keys.
- Model many-to-many links with an associative table and a composite primary or unique key. Keep FK types and lengths identical to the referenced columns; referenced columns must be a declared primary or unique key. Avoid cyclic FK graphs; model lifecycle links with nullable associations or link tables.
- Use sensible ON DELETE behavior. Do not cascade-delete retained financial or historical evidence. Do not add redundant transitive attributes.

Naming and types
- Identifiers are ASCII lowercase, start with a letter, contain only letters/digits/underscores, and are at most 48 characters. Avoid SQL reserved words. Index and CHECK names must be globally unique.
- Supported types: integer, bigint, string, text, decimal, boolean, date, timestamp, uuid, json. String length defaults to 255; decimal precision/scale default to 12,2. Omit inapplicable fields. A default is a literal scalar or null, never an SQL expression.
- Timestamps are ISO strings, decimals numeric values, booleans JSON booleans, and json values serialized strings. IDs are explicit safe integers or UUID strings; the compiler does not allocate auto-increment IDs. Preserve an explicitly requested date-only field as date.
- Limits: 30 tables, 50 columns per table, 30 sample rows per table.

Keys and constraints
- Every table needs a non-null primary key. Unique keys are arrays of column-name arrays. Every listed array must be present; empty arrays are allowed.
- CHECK expressions use portable scalar predicates on unquoted snake_case columns, with SQL single-quoted strings, comparisons, AND/OR/NOT, IN, IS NULL, arithmetic, and optional COALESCE/ABS/LOWER/UPPER. No subqueries, comments, semicolons, DDL, vendor functions, or procedural SQL. Avoid raw boolean checks; the compiler enforces the boolean domain.
- Rules about overlapping ranges, aggregate balances, capacity across rows, authorization, or concurrent writes belong to documented transaction/locking/application policies. Never claim a row CHECK enforces them.
- Declare indexes for actual query patterns. The compiler automatically adds missing FK indexes.

Seed data (mandatory)
- Use at least three meaningful rows per table (maximum 30). Every row must satisfy types, required fields, lengths, keys, foreign keys, and checks, and parent rows must already exist.
- Use realistic domain values, never test1/test2 or placeholders. Cover every table, junction links, optional relationships, nulls, multiple statuses, boundary cases, distinct people and emails, and sensible timestamp ordering.
- Primary and unique key values must differ in every row. Null differs from an omitted default. Do not manufacture credentials or realistic personal data.

Consistency and dialect behavior
- Cross-check every prose claim against the model. Do not claim a UNIQUE column lacks validation, and do not confuse application validation with database enforcement.
- SQLite enforces VARCHAR(n) through compiler-added length checks. SQL Server cannot use multiple cascade paths. MySQL/MariaDB targets 8.0.16+ with enforced CHECK support.
- Export assumes an existing empty database and emits no privileged CREATE DATABASE or USE statements.

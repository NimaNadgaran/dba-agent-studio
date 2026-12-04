import assert from "node:assert/strict";
import { test } from "node:test";
import { demoDesign } from "../src/lib/demo";
import { generateSQL, mermaidDiagram, orderedTables, sqlLiteral, sqlType, validateDesign } from "../src/lib/design";
import { designSchema, dbmsNames } from "../src/lib/types";
import { validateSQL } from "../src/lib/validation";
import { normalizeTable } from "../src/lib/design-generation";

test("example satisfies canonical schema and integrity rules", () => {
  const design = designSchema.parse(demoDesign());
  assert.doesNotThrow(() => validateDesign(design));
  assert.equal(design.tables.length, 8);
  assert.ok(design.tables.every(table => table.rows.length >= 3));
});

test("seed repair handles duplicate key declarations, keywords inside literals and invalid parent references", () => {
  const users = normalizeTable({
    name: "users", purpose: "Accounts that can sign in and own records", columns: [
      { name: "id", type: "uuid", nullable: false, description: "Account identifier" },
      { name: "email", type: "string", nullable: false, description: "Unique login email" },
    ], primaryKey: ["id"], unique: [["email"]], foreignKeys: [], checks: [], indexes: [{ name: "users_email_idx", columns: ["email"], unique: true }],
    rows: [
      { id: "a1b2c3d4-e5f6-7890-abcd-ef1234567890", email: "a@example.org" },
      { id: "b1b2c3d4-e5f6-7890-abcd-ef1234567890", email: "b@example.org" },
      { id: "c1b2c3d4-e5f6-7890-abcd-ef1234567890", email: "c@example.org" },
    ],
  });
  const doctors = normalizeTable({
    name: "doctors", purpose: "Clinical profiles linked to accounts", columns: [
      { name: "id", type: "uuid", nullable: false, description: "Doctor identifier" },
      { name: "user_id", type: "uuid", nullable: false, description: "Owning account" },
    ], primaryKey: ["id"], unique: [["user_id"]], foreignKeys: [{ columns: ["user_id"], refTable: "users", refColumns: ["id"], onDelete: "RESTRICT" }], checks: [], indexes: [],
    rows: [
      { id: "d1b2c3d4-e5f6-7890-abcd-ef1234567890", user_id: "f1b2c3d4-e5f6-7890-abcd-ef1234567890" },
      { id: "e1b2c3d4-e5f6-7890-abcd-ef1234567890", user_id: "f2b2c3d4-e5f6-7890-abcd-ef1234567890" },
      { id: "f1b2c3d4-e5f6-7890-abcd-ef1234567891", user_id: "f3b2c3d4-e5f6-7890-abcd-ef1234567890" },
    ],
  }, [users]);
  const audit = normalizeTable({
    name: "audit_logs", purpose: "Immutable history of record changes", columns: [
      { name: "id", type: "uuid", nullable: false, description: "Log identifier" },
      { name: "user_id", type: "uuid", nullable: false, description: "Acting account" },
      { name: "action_type", type: "string", nullable: false, description: "Action performed" },
    ], primaryKey: ["id"], unique: [], foreignKeys: [{ columns: ["user_id"], refTable: "users", refColumns: ["id"], onDelete: "RESTRICT" }], indexes: [],
    checks: [{ name: "audit_logs_action_valid", expression: "action_type IN ('VIEW', 'CREATE', 'UPDATE', 'DELETE')" }],
    rows: [
      { id: "01b2c3d4-e5f6-7890-abcd-ef1234567890", user_id: String(users.rows[0].id), action_type: "VIEW" },
      { id: "02b2c3d4-e5f6-7890-abcd-ef1234567890", user_id: String(users.rows[1].id), action_type: "UPDATE" },
      { id: "03b2c3d4-e5f6-7890-abcd-ef1234567890", user_id: String(users.rows[2].id), action_type: "DELETE" },
    ],
  }, [users]);
  const patients = normalizeTable({
    name: "patients", purpose: "People receiving clinical care", columns: [
      { name: "id", type: "uuid", nullable: false, description: "Patient identifier" },
      { name: "email", type: "string", nullable: false, description: "Contact email" },
    ], primaryKey: ["id"], unique: [["email"]], foreignKeys: [], indexes: [],
    checks: [{ name: "patients_email_check", expression: "email IS NOT NULL AND char_length(email) > 0" }],
    rows: [
      { id: "11b2c3d4-e5f6-7890-abcd-ef1234567890", email: "p1@example.org" },
      { id: "12b2c3d4-e5f6-7890-abcd-ef1234567890", email: "p2@example.org" },
      { id: "13b2c3d4-e5f6-7890-abcd-ef1234567890", email: "p3@example.org" },
    ],
  });
  assert.equal(new Set(users.rows.map(row => row.email)).size, 3);
  assert.ok(doctors.rows.every(row => users.rows.some(user => user.id === row.user_id)));
  assert.ok(patients.checks[0].expression.includes("length("));
  const design = designSchema.parse({
    name: "Clinic", overview: "A clinic registry used to verify seed repair behavior.",
    tables: [users, doctors, audit, patients], assumptions: [], businessRules: [], security: [], denormalizations: [],
  });
  assert.doesNotThrow(() => validateDesign(design));
});

test("compiler covers all four dialects with consistent tables and FK ordering", () => {
  const design = demoDesign();
  for (const dbms of dbmsNames) {
    const sql = generateSQL(design, dbms);
    assert.equal((sql.schema.match(/CREATE TABLE /g) || []).length, design.tables.length);
    assert.equal((sql.seed.match(/INSERT INTO /g) || []).length, design.tables.length);
    assert.ok(!sql.schema.includes("DROP DATABASE"));
    if (dbms === "SQL Server") { assert.ok(sql.schema.includes("DATETIME2")); assert.ok(sql.schema.includes("NVARCHAR")); assert.ok(!sql.schema.includes("ON DELETE RESTRICT")); }
    if (dbms === "SQLite") assert.ok(sql.schema.includes("PRAGMA foreign_keys = ON"));
    if (dbms === "MySQL") assert.ok(sql.schema.includes("ENGINE=InnoDB"));
  }
  const order = orderedTables(design).map(table => table.name);
  assert.ok(order.indexOf("members") < order.indexOf("bookings"));
  assert.ok(order.indexOf("amenities") < order.indexOf("space_amenities"));
});

test("real SQLite executes all constraints and every sample row", async () => {
  const result = await validateSQL(demoDesign(), "SQLite");
  assert.equal(result.status, "passed", JSON.stringify(result));
  assert.ok(result.checks.every(check => check.passed));
  assert.ok(result.checks.some(check => check.name === "Foreign key check"));
});

test("real PostgreSQL executes generated schema and seed", { timeout: 120000 }, async () => {
  const result = await validateSQL(demoDesign(), "PostgreSQL");
  assert.equal(result.status, "passed", JSON.stringify(result));
  assert.equal(result.checks.filter(check => check.name.startsWith("Rows:")).length, 8);
});

test("unavailable target engines never claim execution success", async () => {
  for (const dbms of ["MySQL", "SQL Server"] as const) {
    const result = await validateSQL(demoDesign(), dbms);
    assert.equal(result.status, "structural");
    assert.ok(!result.checks.some(check => check.name === "Execute schema.sql"));
  }
});

test("invalid FK parents, duplicate keys and unsafe checks are rejected", () => {
  const orphan = demoDesign(); orphan.tables.find(table => table.name === "bookings")!.rows[0].member_id = 999;
  assert.throws(() => validateDesign(orphan), /no parent/);
  const duplicate = demoDesign(); duplicate.tables[0].rows[1].email = duplicate.tables[0].rows[0].email;
  assert.throws(() => validateDesign(duplicate), /Duplicate seed key/);
  const unsafe = demoDesign(); unsafe.tables[0].checks.push({ name: "unsafe_check", expression: "1=1); DROP TABLE members; --" });
  assert.throws(() => validateDesign(unsafe), /Unsafe check/);
  const functionCall = demoDesign(); functionCall.tables[0].checks.push({ name: "external_check", expression: "dblink_connect('remote') = 1" });
  assert.throws(() => validateDesign(functionCall), /Unsupported CHECK function/);
});

test("null cannot be replaced by a default during structural validation", () => {
  const design = demoDesign(); design.tables[0].columns[1].default = "Fallback"; design.tables[0].rows[0].full_name = null;
  assert.throws(() => validateDesign(design), /missing members.full_name/);
});

test("literals safely preserve apostrophes, Unicode and backslashes", () => {
  assert.equal(sqlLiteral("O'Brien", "PostgreSQL"), "'O''Brien'");
  assert.equal(sqlLiteral("تهران", "SQL Server"), "N'تهران'");
  assert.ok(sqlLiteral("C:\\'a", "MySQL").startsWith("CONVERT(X'"));
  assert.equal(sqlLiteral(false, "PostgreSQL"), "FALSE");
  assert.equal(sqlLiteral(null, "SQLite"), "NULL");
  assert.throws(() => sqlLiteral(Number.NaN, "SQLite"));
});

test("Mermaid contains all canonical tables and relations", () => {
  const design = demoDesign(); const source = mermaidDiagram(design);
  assert.ok(source.startsWith("erDiagram"));
  for (const table of design.tables) { assert.ok(source.includes(`${table.name} {`)); for (const key of table.foreignKeys) { const optional = key.columns.some(name => table.columns.find(column => column.name === name)?.nullable); assert.ok(source.includes(`${key.refTable} ${optional ? "|o" : "||"}--o{ ${table.name}`)); } }
  assert.equal(sqlType({ name: "amount", type: "decimal", nullable: false, description: "Amount" }, "PostgreSQL"), "DECIMAL(12,2)");
});

test("conceptual Mermaid keeps keys while logical Mermaid keeps descriptive columns", () => {
  const design = demoDesign();
  const conceptual = mermaidDiagram(design, undefined, "conceptual");
  const logical = mermaidDiagram(design, "PostgreSQL", "logical");
  assert.ok(conceptual.includes("preferred_space_id"));
  assert.ok(!conceptual.includes("email"));
  assert.ok(logical.includes("email"));
});

test("real execution catches violated business CHECK constraints", async () => {
  const design = demoDesign(); design.tables.find(table => table.name === "spaces")!.rows[0].capacity = -1;
  const result = await validateSQL(design, "SQLite");
  assert.equal(result.status, "failed"); assert.match(result.error || "", /CHECK constraint failed/);
});

test("unique-index relationships render one-to-one consistently with the schema", () => {
  const design = demoDesign();
  const member = design.tables.find(table => table.name === "members")!;
  member.indexes.push({ name: "members_preferred_unique", columns: ["preferred_space_id"], unique: true });
  member.rows.forEach((row, index) => { row.preferred_space_id = index === 0 ? 1 : null; });
  validateDesign(design);
  assert.ok(mermaidDiagram(design).includes('spaces |o--o| members : "preferred_space_id"'));
  assert.ok(generateSQL(design, "SQLite").schema.includes('CREATE UNIQUE INDEX "members_preferred_unique"'));
});

test("multiline model prose stays inside SQL comments", async () => {
  const design = demoDesign();
  design.name = "Synthetic example\nDROP TABLE members;";
  design.tables[0].purpose = "Meaningful members\r\nDROP TABLE spaces;";
  const sql = generateSQL(design, "SQLite");
  assert.ok(sql.schema.includes("\n-- DROP TABLE members;"));
  assert.ok(sql.seed.includes("\n-- DROP TABLE spaces;"));
  assert.equal((await validateSQL(design, "SQLite")).status, "passed");
});

test("SQLite enforces declared string lengths on future writes, not just seed validation", async () => {
  const design = demoDesign();
  design.tables.find(table => table.name === "members")!.columns.push({ name: "phone", type: "string", length: 30, nullable: true, description: "Optional phone number" });
  const { default: initSqlJs } = await import("sql.js");
  const SQLite = await initSqlJs();
  const database = new SQLite.Database();
  try {
    const sql = generateSQL(design, "SQLite"); database.exec(sql.schema); database.exec(sql.seed);
    assert.throws(() => database.run(`UPDATE members SET phone = '${"1".repeat(31)}' WHERE id = 1`), /CHECK constraint failed/);
    assert.doesNotThrow(() => database.run("UPDATE members SET phone = NULL WHERE id = 1"));
  } finally { database.close(); }
});

test("MySQL string defaults use parenthesized expressions", () => {
  const design = demoDesign();
  design.tables[0].columns[1].default = "Example member";
  assert.ok(generateSQL(design, "MySQL").schema.includes("DEFAULT (CONVERT(X'"));
});

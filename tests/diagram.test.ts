import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { demoChoice, demoDesign } from "../src/lib/demo";
import { diagramAgentInput, diagramArtifactNames, diagramSchema, validateMermaid } from "../src/lib/diagram-contract";
import { callModel } from "../src/lib/provider";
import { newSession } from "../src/lib/workflow";

test("diagram contract accepts ER source, strips fences and rejects unsafe or non-ER output", () => {
  const source = validateMermaid("```mermaid\nerDiagram\n  parent ||--o{ child : \"parent_id\"\n```");
  assert.equal(source, "erDiagram\n  parent ||--o{ child : \"parent_id\"");
  assert.throws(() => validateMermaid("flowchart TD\nA-->B"), /beginning with 'erDiagram'/);
  assert.throws(() => validateMermaid("erDiagram\n  a ||--o{ b : \"x\"\n  click a callback"), /directives or markup/);
  assert.throws(() => validateMermaid("erDiagram"), /declares no entities or relationships/);
  assert.equal(validateMermaid("erDiagram\n  a { integer id PK }"), "erDiagram\n  a { integer id PK }");
});

test("diagram input is compact, keeps keys and excludes sample rows", () => {
  const design = demoDesign();
  const input = diagramAgentInput(design, "logical", "PostgreSQL");
  assert.equal(input.kind, "logical");
  assert.equal(input.dbms, "PostgreSQL");
  assert.equal(input.design.tables.length, design.tables.length);
  assert.equal(design.tables[0].rows.length >= 3, true);
  assert.equal(Object.hasOwn(input.design.tables[0], "rows"), false);
  assert.deepEqual(input.design.tables[0].primaryKey, design.tables[0].primaryKey);
  assert.deepEqual(input.design.tables[0].foreignKeys, design.tables[0].foreignKeys.map(key => ({ columns: key.columns, refTable: key.refTable, refColumns: key.refColumns })));
  assert.equal(diagramArtifactNames.conceptual.image, "conceptual-model.png");
  assert.equal(diagramArtifactNames.logical.markdown, "logical-schema.md");
});

test("conceptual input keeps identifying keys while logical input keeps every column", () => {
  const design = demoDesign();
  const conceptual = diagramAgentInput(design, "conceptual", "PostgreSQL");
  const logical = diagramAgentInput(design, "logical", "PostgreSQL");
  const conceptualMembers = conceptual.design.tables.find(table => table.name === "members")!;
  const logicalMembers = logical.design.tables.find(table => table.name === "members")!;
  assert.deepEqual(conceptualMembers.columns.map(column => column.name), ["id", "preferred_space_id"]);
  assert.ok(logicalMembers.columns.some(column => column.name === "email"));
});

test("diagram stage sends its own prompt and never sends the design contract", async () => {
  let systemPrompt = "";
  let userInput = "";
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text);
    systemPrompt = body.messages[0].content;
    userInput = body.messages[1].content;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ model: "mock", choices: [{ message: { content: JSON.stringify({ mermaid: "erDiagram\n  members ||--o{ bookings : \"member_id\"" }) } }] }));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test server address");
  try {
    const session = newSession("Design a wildlife register for rehabilitation staff.", { provider: "compatible", model: "mock", baseUrl: `http://127.0.0.1:${address.port}/v1` });
    session.design = demoDesign();
    session.choice = demoChoice;
    const result = await callModel(
      session,
      "diagram",
      diagramSchema,
      diagramAgentInput(session.design, "conceptual", session.choice.selected),
      "test-key",
      value => { validateMermaid(value.mermaid); },
      { prompt: "diagram", label: "draw conceptual diagram" },
    );
    assert.match(systemPrompt, /Diagram stage: Mermaid ER source/);
    assert.doesNotMatch(systemPrompt, /Canonical design JSON contract/);
    assert.doesNotMatch(systemPrompt, /Stage 4: complete design/);
    assert.equal(result.mermaid, "erDiagram\n  members ||--o{ bookings : \"member_id\"");
    const payload = JSON.parse(userInput);
    assert.equal(payload.data.kind, "conceptual");
    const members = payload.data.design.tables.find((table: { name: string }) => table.name === "members");
    assert.deepEqual(members.columns.map((column: { name: string }) => column.name), ["id", "preferred_space_id"]);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    server.closeAllConnections();
  }
});

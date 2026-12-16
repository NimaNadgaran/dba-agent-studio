import { test, expect } from "@playwright/test";

test("API endpoints handle reads and invalid requests", async ({ request }) => {
  const config = await request.get("/api/config");
  expect(config.status()).toBe(200);
  expect((await config.json()).config).toBeTruthy();

  const prompts = await request.get("/api/prompts");
  expect(prompts.status()).toBe(200);
  expect((await prompts.json()).prompts.length).toBeGreaterThan(0);

  const sessions = await request.get("/api/sessions");
  expect(sessions.status()).toBe(200);
  expect(Array.isArray((await sessions.json()).sessions)).toBeTruthy();

  const malformed = await request.post("/api/sessions", { headers: { "content-type": "application/json" }, data: "{" });
  expect(malformed.status()).toBe(400);
  const oversized = await request.post("/api/sessions", { data: { description: "x".repeat(262145) } });
  expect(oversized.status()).toBe(413);

  const created = await request.post("/api/sessions", { data: { config: { provider: "demo", model: "", baseUrl: "" } } });
  expect(created.status()).toBe(201);
  const session = (await created.json()).session;
  const base = `/api/sessions/${session.id}`;
  expect((await request.get(base)).status()).toBe(200);
  expect((await request.get(`${base}/artifacts/missing.md`)).status()).toBe(404);
  expect((await request.get(`${base}/artifacts/INVALID`)).status()).toBe(400);
  const exported = await request.get(`${base}/export`);
  expect(exported.status()).toBe(200);
  expect(exported.headers()["content-type"]).toContain("application/zip");
  expect((await request.post(base, { data: { action: "database-open", dbms: "SQLite" } })).status()).toBe(409);
  expect((await request.post(base, { data: { action: "unknown", version: session.version } })).status()).toBe(400);
  expect((await request.post("/api/providers", { data: { action: "unknown", config: session.config } })).status()).toBe(400);
});

import { createRequire } from "node:module";
import path from "node:path";
import { promises as fs } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import initSqlJs, { type Database as SqliteDatabase } from "sql.js";
import type { DBMS } from "./types";
import { AppError } from "./types";

type Engine = { dbms: DBMS; database: PGlite | SqliteDatabase; lastUsed: number; uploaded: boolean; expiry?: ReturnType<typeof setTimeout> };
export type QueryResult = { columns: string[]; rows: unknown[][]; command?: string };
const engines = new Map<string, Engine>();
const TTL_MS = 15 * 60_000;

function renewExpiry(id: string, engine: Engine) {
  if (engine.expiry) clearTimeout(engine.expiry);
  engine.expiry = setTimeout(() => { if (engines.get(id) === engine) void closePlayground(id); }, TTL_MS);
  engine.expiry.unref?.();
}

async function makeEngine(dbms: DBMS): Promise<Engine> {
  if (dbms === "PostgreSQL") return { dbms, database: new PGlite(), lastUsed: Date.now(), uploaded: false };
  if (dbms === "SQLite") {
    const require = createRequire(path.join(process.cwd(), "package.json"));
    const wasm = await fs.readFile(require.resolve("sql.js/dist/sql-wasm.wasm"));
    const SQL = await initSqlJs({ wasmBinary: new Uint8Array(wasm).buffer });
    const database = new SQL.Database(); database.run("PRAGMA foreign_keys = ON;");
    return { dbms, database, lastUsed: Date.now(), uploaded: false };
  }
  throw new AppError(`${dbms} needs a local ${dbms} server. This machine currently has no ${dbms} server configured.`, 503);
}

async function dispose(engine: Engine) {
  if (engine.dbms === "PostgreSQL") await (engine.database as PGlite).close();
  else (engine.database as SqliteDatabase).close();
}

export async function openPlayground(id: string, dbms: DBMS) {
  const previous = engines.get(id);
  engines.delete(id);
  if (previous) await dispose(previous);
  const engine = await makeEngine(dbms);
  engines.set(id, engine);
  renewExpiry(id, engine);
  return { dbms, tables: [], uploaded: false, expiresInSeconds: TTL_MS / 1000 };
}

export async function closePlayground(id: string) {
  const engine = engines.get(id);
  engines.delete(id);
  if (engine) { if (engine.expiry) clearTimeout(engine.expiry); await dispose(engine); }
}

function requireEngine(id: string, dbms?: DBMS) {
  const engine = engines.get(id);
  if (!engine || engine.lastUsed + TTL_MS < Date.now()) {
    if (engine) void closePlayground(id);
    throw new AppError("The temporary database expired. Open it again to start with an empty database.", 410);
  }
  if (dbms && engine.dbms !== dbms) throw new AppError("The selected database changed. Open it again.", 409);
  engine.lastUsed = Date.now();
  renewExpiry(id, engine);
  return engine;
}

export async function uploadSql(id: string, dbms: DBMS, schema: string, seed: string) {
  const engine = requireEngine(id, dbms);
  try {
    if (dbms === "PostgreSQL") {
      const database = engine.database as PGlite;
      await database.exec(schema); await database.exec(seed);
    } else {
      const database = engine.database as SqliteDatabase;
      database.exec(schema); database.exec(seed);
    }
    engine.uploaded = true;
    return await inspectDatabase(id);
  } catch (error) {
    await closePlayground(id);
    throw new AppError(`Upload failed; the temporary database was discarded and remains empty. ${(error as Error).message}`);
  }
}

export async function inspectDatabase(id: string) {
  const engine = requireEngine(id);
  let tables: { name: string; rows: number }[];
  if (engine.dbms === "PostgreSQL") {
    const database = engine.database as PGlite;
    const result = await database.query<{ table_name: string }>("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name");
    tables = await Promise.all(result.rows.map(async row => {
      const name = row.table_name.replaceAll('"', '""');
      const count = await database.query<{ count: number }>(`SELECT COUNT(*)::integer AS count FROM "${name}"`);
      return { name: row.table_name, rows: count.rows[0].count };
    }));
  } else {
    const database = engine.database as SqliteDatabase;
    const found = database.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
    tables = (found[0]?.values ?? []).map(([value]) => {
      const name = String(value).replaceAll('"', '""');
      return { name: String(value), rows: Number(database.exec(`SELECT COUNT(*) FROM "${name}"`)[0]?.values[0]?.[0] ?? 0) };
    });
  }
  return { dbms: engine.dbms, tables, uploaded: engine.uploaded, expiresInSeconds: Math.max(0, Math.ceil((engine.lastUsed + TTL_MS - Date.now()) / 1000)) };
}

export async function runQuery(id: string, dbms: DBMS, sql: string): Promise<QueryResult[]> {
  const engine = requireEngine(id, dbms);
  if (!engine.uploaded) throw new AppError("Upload schema.sql and seed.sql before running queries.");
  if (sql.length > 20_000) throw new AppError("Queries are limited to 20,000 characters.");
  if (engine.dbms === "PostgreSQL") {
    const results = await (engine.database as PGlite).query(sql);
    return [{ columns: results.fields.map(field => field.name), rows: results.rows.map(row => results.fields.map(field => (row as Record<string, unknown>)[field.name])), command: "Query completed." }];
  }
  const results = (engine.database as SqliteDatabase).exec(sql);
  return results.map(result => ({ columns: result.columns, rows: result.values, command: "Query" }));
}

export async function cleanupExpiredPlaygrounds() {
  const now = Date.now();
  await Promise.all([...engines].filter(([, engine]) => engine.lastUsed + TTL_MS < now).map(([id]) => closePlayground(id)));
}

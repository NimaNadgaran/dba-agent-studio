import { promises as fs } from "node:fs";
import path from "node:path";
import { normalizeApiKey } from "./provider-catalog";

const dataRoot = () => path.resolve(process.env.DATA_DIR || (process.env.VERCEL ? "/tmp/dba-agent/data" : "data"));
const keyFile = () => path.join(dataRoot(), "provider-key.json");

export type SavedKey = { scope: string; key: string; savedAt: string };

export async function readSavedKey(): Promise<SavedKey | undefined> {
  try {
    const value = JSON.parse(await fs.readFile(keyFile(), "utf8")) as Partial<SavedKey>;
    if (typeof value?.scope === "string" && value.scope && typeof value.key === "string" && value.key) return { scope: value.scope, key: value.key, savedAt: typeof value.savedAt === "string" ? value.savedAt : "" };
  } catch {}
  return undefined;
}

export async function saveKey(scope: string, key: string): Promise<SavedKey | undefined> {
  const normalized = normalizeApiKey(key);
  if (!scope || !normalized) return undefined;
  const saved: SavedKey = { scope, key: normalized, savedAt: new Date().toISOString() };
  await fs.mkdir(dataRoot(), { recursive: true });
  const target = keyFile();
  const temporary = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(saved), { encoding: "utf8", mode: 0o600 });
  await fs.rename(temporary, target);
  return saved;
}

export function keyHint(key: string) {
  return key.length <= 8 ? "saved key" : `saved key ending ${key.slice(-4)}`;
}

export async function savedKeyFor(scope: string): Promise<string | undefined> {
  const saved = await readSavedKey();
  return saved && saved.scope === scope ? saved.key : undefined;
}

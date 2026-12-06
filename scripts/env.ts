import * as fs from "fs";
import * as path from "path";

let loaded = false;

/**
 * Loads `.env` and `.env.local` from the repository root without overriding
 * variables already set in the shell environment.
 */
export function loadRootEnv(rootDir = path.resolve(__dirname, "..")): void {
  if (loaded) return;
  loaded = true;

  for (const filename of [".env", ".env.local"]) {
    const filePath = path.join(rootDir, filename);
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

export function envStr(keys: string | string[], fallback: string): string {
  const list = Array.isArray(keys) ? keys : [keys];
  for (const k of list) {
    const v = process.env[k];
    if (v !== undefined && v.trim() !== "") return v.trim();
  }
  return fallback;
}

export function envNum(keys: string | string[], fallback: number): number {
  const raw = envStr(keys, "");
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");
const backendRoot = path.resolve(here, "../..");

function loadEnvFile(filePath, { override = false } = {}) {
  let text = "";
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch {
    return;
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!key) continue;
    if (!override && process.env[key] != null && process.env[key] !== "") continue;
    process.env[key] = value;
  }
}

loadEnvFile(path.join(repoRoot, ".env"));
loadEnvFile(path.join(backendRoot, ".env"), { override: true });

function resolveControlAmrLogsDirs() {
  const raw = String(process.env.CONTROL_AMR_LOGS_DIR || "").trim();
  const fromEnv = raw
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => path.resolve(part));
  if (fromEnv.length) return fromEnv;
  return [path.resolve(repoRoot, "..", "Control AMR", "logs")];
}

export const env = {
  host: process.env.HOST || "0.0.0.0",
  port: Number(process.env.PORT || 4000),
  jwtSecret: process.env.JWT_SECRET || "aitech-dev-secret",
  db: {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "123456",
    database: process.env.DB_NAME || "ai_amr",
  },
  controlAmrLogsDirs: resolveControlAmrLogsDirs(),
};

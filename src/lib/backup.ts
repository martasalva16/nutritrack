// Backups of the on-device database: to a private GitHub repo (via the Contents API) or to a file.
import { exportDb, importDb, onDbChange } from "@/integrations/supabase/client";

const CFG_KEY = "nutritrack:github";
const LAST_KEY = "nutritrack:last_backup";

export interface GhConfig {
  token: string;
  repo: string; // "owner/name"
  path: string; // file inside the repo
  auto: boolean;
}

export const getGhConfig = (): GhConfig => {
  try {
    return { token: "", repo: "", path: "nutritrack-backup.json", auto: false, ...JSON.parse(localStorage.getItem(CFG_KEY) ?? "{}") };
  } catch {
    return { token: "", repo: "", path: "nutritrack-backup.json", auto: false };
  }
};
export const setGhConfig = (c: GhConfig) => localStorage.setItem(CFG_KEY, JSON.stringify({ ...c, repo: c.repo.trim(), token: c.token.trim() }));
export const getLastBackup = () => localStorage.getItem(LAST_KEY);

const b64encode = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

function headers(cfg: GhConfig, accept = "application/vnd.github+json") {
  return { Authorization: `Bearer ${cfg.token}`, Accept: accept, "X-GitHub-Api-Version": "2022-11-28" };
}
const url = (cfg: GhConfig) => `https://api.github.com/repos/${cfg.repo}/contents/${cfg.path.split("/").map(encodeURIComponent).join("/")}`;

function requireCfg(): GhConfig {
  const cfg = getGhConfig();
  if (!cfg.token || !/^[\w.-]+\/[\w.-]+$/.test(cfg.repo)) throw new Error("Configura el token y el repositorio (usuario/nombre) de GitHub.");
  return cfg;
}

async function explain(res: Response): Promise<never> {
  if (res.status === 401) throw new Error("GitHub rechazó el token (caducado o incorrecto).");
  if (res.status === 403) throw new Error("El token no tiene permiso de escritura en ese repositorio.");
  if (res.status === 404) throw new Error("No encuentro el repositorio o el archivo. Revisa usuario/nombre y los permisos del token.");
  throw new Error(`GitHub respondió ${res.status}`);
}

export async function backupToGitHub(): Promise<void> {
  const cfg = requireCfg();
  let sha: string | undefined;
  const cur = await fetch(url(cfg), { headers: headers(cfg) });
  if (cur.ok) sha = (await cur.json()).sha;
  else if (cur.status !== 404) await explain(cur);
  const res = await fetch(url(cfg), {
    method: "PUT",
    headers: { ...headers(cfg), "Content-Type": "application/json" },
    body: JSON.stringify({ message: `Copia ${new Date().toISOString()}`, content: b64encode(exportDb()), ...(sha ? { sha } : {}) }),
  });
  if (!res.ok) await explain(res);
  localStorage.setItem(LAST_KEY, new Date().toISOString());
}

export async function restoreFromGitHub(): Promise<void> {
  const cfg = requireCfg();
  const res = await fetch(url(cfg), { headers: headers(cfg, "application/vnd.github.raw+json") });
  if (!res.ok) await explain(res);
  importDb(await res.text());
}

export function downloadBackupFile() {
  const blob = new Blob([exportDb()], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `nutritrack-copia-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  localStorage.setItem(LAST_KEY, new Date().toISOString());
}

export async function restoreFromFile(file: File) {
  importDb(await file.text());
}

/** If auto-backup is on, uploads a copy ~20 s after the last change. */
let timer: number | undefined;
export function startAutoBackup() {
  return onDbChange(() => {
    const cfg = getGhConfig();
    if (!cfg.auto || !cfg.token || !cfg.repo) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => backupToGitHub().catch((e) => console.warn("Auto-copia falló:", e)), 20000);
  });
}

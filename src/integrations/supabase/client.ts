// Local, serverless replacement for the Supabase client.
// It exposes the small subset of the Supabase API that the app uses (from().select/insert/update/
// delete/upsert, rpc, auth, storage, functions) but stores everything in this device's localStorage.
// It also reproduces the database triggers (daily_logs totals are recomputed from meals + activity).
import { AiError, runFunction } from "@/lib/gemini";

type Row = Record<string, any>;
type DB = Record<string, Row[]>;

export const LOCAL_USER_ID = "local-user";
export const DB_KEY = "nutritrack:db:v1";

const listeners = new Set<() => void>();
let db: DB | null = null;

const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Defaults a table gives to missing columns on insert (mirrors the old SQL defaults). */
const DEFAULTS: Record<string, () => Row> = {
  account_profiles: () => ({ id: uid(), owner_user_id: LOCAL_USER_ID, is_primary: false, is_premium: true, email: null, created_at: now(), updated_at: now() }),
  profiles: () => ({ id: uid(), onboarded: false, metabolism_pct: 0, created_at: now(), updated_at: now() }),
  meals: () => ({ id: uid(), user_id: LOCAL_USER_ID, log_date: todayLocal(), image_url: null, foods: [], total_kcal: 0, total_protein: 0, total_carbs: 0, total_fat: 0, note: null, created_at: now(), updated_at: now() }),
  default_meals: () => ({ id: uid(), user_id: LOCAL_USER_ID, foods: [], total_kcal: 0, total_protein: 0, total_carbs: 0, total_fat: 0, created_at: now(), updated_at: now() }),
  daily_logs: () => ({ user_id: LOCAL_USER_ID, total_kcal: 0, total_protein: 0, total_carbs: 0, total_fat: 0, meals_count: 0, kcal_target: null, burned_kcal: 0, net_kcal: null, deficit_or_surplus: null, updated_at: now() }),
  daily_activity: () => ({ user_id: LOCAL_USER_ID, steps: 0, steps_kcal: 0, workouts: [], workouts_kcal: 0, total_burned_kcal: 0, updated_at: now() }),
  daily_targets_override: () => ({ steps_goal: 10000, workout_kcal_goal: 200, created_at: now(), updated_at: now() }),
  training_sessions: () => ({ id: uid(), user_id: LOCAL_USER_ID, done: false, hidden: false, kcal_estimated: null, custom_name: null, custom_sets_reps: null, duration_min: null, notes: null, reps_done: null, sets_done: null, weight_kg: null, created_at: now(), updated_at: now() }),
  weight_entries: () => ({ id: uid(), user_id: LOCAL_USER_ID, note: null, created_at: now(), updated_at: now() }),
  user_trials: () => ({ user_id: LOCAL_USER_ID, trial_started_at: now(), photo_analyses_used: 0, created_at: now(), updated_at: now() }),
};

function load(): DB {
  if (db) return db;
  try {
    db = JSON.parse(localStorage.getItem(DB_KEY) ?? "{}") as DB;
  } catch {
    db = {};
  }
  seed(db);
  return db;
}

function persist() {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch (e) {
    console.error("No se pudo guardar en el móvil (¿almacenamiento lleno?)", e);
    throw e;
  }
  listeners.forEach((f) => f());
}

/** First run: create the primary profile (what the old signup trigger did). */
function seed(d: DB) {
  if ((d.account_profiles ?? []).some((p) => p.is_primary)) return;
  const accountId = uid();
  d.account_profiles = [
    ...(d.account_profiles ?? []),
    { ...DEFAULTS.account_profiles(), id: accountId, display_name: "Yo", is_primary: true, is_premium: true },
  ];
  d.profiles = [...(d.profiles ?? []), { ...DEFAULTS.profiles(), id: LOCAL_USER_ID, profile_id: accountId, display_name: "Yo" }];
  d.user_trials = [...(d.user_trials ?? []), { ...DEFAULTS.user_trials(), profile_id: accountId }];
  localStorage.setItem(DB_KEY, JSON.stringify(d));
}

export function onDbChange(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
export const exportDb = () => JSON.stringify({ version: 1, exported_at: now(), db: load() });
export function importDb(json: string) {
  const parsed = JSON.parse(json);
  const data = parsed?.db ?? parsed;
  if (!data || typeof data !== "object" || !Array.isArray(data.account_profiles)) throw new Error("Archivo de copia no válido");
  db = data as DB;
  seed(db);
  persist();
}

// ---------- triggers ----------
function recomputeDailyLog(profileId: string, logDate: string) {
  const d = load();
  const meals = (d.meals ?? []).filter((m) => m.profile_id === profileId && m.log_date === logDate);
  const act = (d.daily_activity ?? []).find((a) => a.profile_id === profileId && a.log_date === logDate);
  const burned = Number(act?.total_burned_kcal ?? 0);
  const prof = (d.profiles ?? []).find((p) => p.profile_id === profileId);
  const wd = new Date(`${logDate}T00:00:00`).getDay();
  const ov = (d.daily_targets_override ?? []).find((o) => o.profile_id === profileId && Number(o.weekday) === wd);
  const target = ov?.kcal_target ?? prof?.kcal_target ?? null;
  const logs = (d.daily_logs ??= []);
  const idx = logs.findIndex((l) => l.profile_id === profileId && l.log_date === logDate);
  if (meals.length === 0 && burned === 0) {
    if (idx >= 0) logs.splice(idx, 1);
    return;
  }
  const sum = (k: string) => meals.reduce((a, m) => a + Number(m[k] ?? 0), 0);
  const kcal = sum("total_kcal");
  const row: Row = {
    ...DEFAULTS.daily_logs(),
    ...(idx >= 0 ? logs[idx] : {}),
    profile_id: profileId,
    log_date: logDate,
    total_kcal: kcal,
    total_protein: sum("total_protein"),
    total_carbs: sum("total_carbs"),
    total_fat: sum("total_fat"),
    meals_count: meals.length,
    kcal_target: target,
    burned_kcal: burned,
    net_kcal: kcal - burned,
    deficit_or_surplus: kcal - burned - Number(target ?? 0),
    updated_at: now(),
  };
  if (idx >= 0) logs[idx] = row;
  else logs.push(row);
}

// ---------- query builder ----------
const cmp = (a: any, b: any) => {
  if (a === b) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === "boolean") a = a ? 1 : 0;
  if (typeof b === "boolean") b = b ? 1 : 0;
  return a < b ? -1 : 1;
};
const looseEq = (a: any, b: any) => (a == null && b == null) || a === b || (a != null && b != null && String(a) === String(b));

class Query implements PromiseLike<any> {
  private op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private filters: Array<(r: Row) => boolean> = [];
  private orders: Array<{ col: string; asc: boolean }> = [];
  private lim?: number;
  private payload: any;
  private onConflict?: string;
  private returning = false;
  private mode: "many" | "single" | "maybe" = "many";
  private head = false;
  private wantCount = false;

  constructor(private table: string) {}

  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    if (this.op === "select") {
      this.head = !!opts?.head;
      this.wantCount = !!opts?.count;
    } else this.returning = true;
    return this;
  }
  insert(v: any) { this.op = "insert"; this.payload = v; return this; }
  update(v: any) { this.op = "update"; this.payload = v; return this; }
  delete() { this.op = "delete"; return this; }
  upsert(v: any, o?: { onConflict?: string }) { this.op = "upsert"; this.payload = v; this.onConflict = o?.onConflict; return this; }
  eq(c: string, v: any) { this.filters.push((r) => looseEq(r[c], v)); return this; }
  neq(c: string, v: any) { this.filters.push((r) => !looseEq(r[c], v)); return this; }
  gt(c: string, v: any) { this.filters.push((r) => cmp(r[c], v) > 0); return this; }
  gte(c: string, v: any) { this.filters.push((r) => cmp(r[c], v) >= 0); return this; }
  lt(c: string, v: any) { this.filters.push((r) => cmp(r[c], v) < 0); return this; }
  lte(c: string, v: any) { this.filters.push((r) => cmp(r[c], v) <= 0); return this; }
  in(c: string, vs: any[]) { this.filters.push((r) => vs.some((v) => looseEq(r[c], v))); return this; }
  is(c: string, v: any) { this.filters.push((r) => (v === null ? r[c] == null : r[c] === v)); return this; }
  like(c: string, pattern: string) {
    const re = new RegExp("^" + pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".") + "$");
    this.filters.push((r) => re.test(String(r[c] ?? "")));
    return this;
  }
  order(col: string, o?: { ascending?: boolean }) { this.orders.push({ col, asc: o?.ascending !== false }); return this; }
  limit(n: number) { this.lim = n; return this; }
  single() { this.mode = "single"; return this; }
  maybeSingle() { this.mode = "maybe"; return this; }

  then<T1 = any, T2 = never>(res?: ((v: any) => T1 | PromiseLike<T1>) | null, rej?: ((e: any) => T2 | PromiseLike<T2>) | null) {
    return Promise.resolve().then(() => this.exec()).then(res, rej);
  }

  private match = (r: Row) => this.filters.every((f) => f(r));

  private finish(rows: Row[], count?: number) {
    let out = rows.map((r) => structuredClone(r));
    if (this.mode === "many") return { data: out, error: null, count: count ?? out.length };
    if (out.length === 0) {
      if (this.mode === "maybe") return { data: null, error: null };
      return { data: null, error: { code: "PGRST116", message: "No rows returned" } };
    }
    return { data: out[0], error: null };
  }

  private exec(): any {
    try {
      const d = load();
      const rows = (d[this.table] ??= []);
      const touched: Array<[string, string]> = [];
      const touch = (r: Row) => {
        if ((this.table === "meals" || this.table === "daily_activity") && r.profile_id && r.log_date) touched.push([r.profile_id, r.log_date]);
      };
      const mk = (input: Row): Row => ({ ...(DEFAULTS[this.table]?.() ?? { id: uid() }), ...input });

      let result: Row[] = [];
      let mutated = false;

      if (this.op === "select") {
        let list = rows.filter(this.match);
        for (const o of [...this.orders].reverse()) list = [...list].sort((a, b) => (o.asc ? 1 : -1) * cmp(a[o.col], b[o.col]));
        const total = list.length;
        if (this.lim != null) list = list.slice(0, this.lim);
        if (this.head) return { data: null, error: null, count: total };
        return this.finish(list, this.wantCount ? total : undefined);
      }

      if (this.op === "insert") {
        const items: Row[] = Array.isArray(this.payload) ? this.payload : [this.payload];
        for (const it of items) {
          const row = mk(it);
          rows.push(row);
          result.push(row);
          touch(row);
        }
        mutated = true;
      } else if (this.op === "upsert") {
        const items: Row[] = Array.isArray(this.payload) ? this.payload : [this.payload];
        const keys = (this.onConflict ?? "id").split(",").map((s) => s.trim());
        for (const it of items) {
          const idx = rows.findIndex((r) => keys.every((k) => it[k] !== undefined && looseEq(r[k], it[k])));
          if (idx >= 0) {
            rows[idx] = { ...rows[idx], ...it, updated_at: now() };
            result.push(rows[idx]);
            touch(rows[idx]);
          } else {
            const row = mk(it);
            rows.push(row);
            result.push(row);
            touch(row);
          }
        }
        mutated = true;
      } else if (this.op === "update") {
        for (let i = 0; i < rows.length; i++) {
          if (!this.match(rows[i])) continue;
          touch(rows[i]); // old key (date may change)
          rows[i] = { ...rows[i], ...this.payload, updated_at: now() };
          touch(rows[i]);
          result.push(rows[i]);
        }
        mutated = true;
      } else if (this.op === "delete") {
        for (let i = rows.length - 1; i >= 0; i--) {
          if (!this.match(rows[i])) continue;
          touch(rows[i]);
          result.push(rows[i]);
          rows.splice(i, 1);
        }
        mutated = true;
      }

      if (mutated) {
        const seen = new Set<string>();
        for (const [p, dt] of touched) {
          const k = p + "|" + dt;
          if (seen.has(k)) continue;
          seen.add(k);
          recomputeDailyLog(p, dt);
        }
        persist();
      }
      if (this.op === "delete") return { data: null, error: null };
      return this.returning ? this.finish(result) : { data: null, error: null };
    } catch (e) {
      return { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
    }
  }
}

// ---------- auth (single local user) ----------
const localUser = {
  id: LOCAL_USER_ID,
  email: "yo@este-movil",
  user_metadata: { full_name: "Yo" },
  app_metadata: {},
  aud: "authenticated",
  created_at: "2026-01-01T00:00:00.000Z",
};
const localSession = { access_token: "local", refresh_token: "local", expires_in: 3600, token_type: "bearer", user: localUser };

export type LocalUser = typeof localUser;
export type LocalSession = typeof localSession;

// ---------- public client ----------
export const supabase = {
  from: (table: string) => new Query(table),

  rpc: async (fn: string, args: Record<string, any> = {}) => {
    if (fn === "create_secondary_profile") {
      const d = load();
      const name = String(args.p_display_name ?? "").trim() || "Nuevo perfil";
      const accountId = uid();
      (d.account_profiles ??= []).push({ ...DEFAULTS.account_profiles(), id: accountId, display_name: name, email: args.p_email ?? null });
      (d.profiles ??= []).push({ ...DEFAULTS.profiles(), profile_id: accountId, display_name: name });
      (d.user_trials ??= []).push({ ...DEFAULTS.user_trials(), profile_id: accountId });
      persist();
      return { data: accountId, error: null };
    }
    return { data: null, error: { message: `RPC desconocida: ${fn}` } };
  },

  auth: {
    getSession: async () => ({ data: { session: localSession }, error: null }),
    onAuthStateChange: (cb: (event: string, session: LocalSession | null) => void) => {
      setTimeout(() => cb("SIGNED_IN", localSession), 0);
      return { data: { subscription: { unsubscribe() {} } } };
    },
    signOut: async () => ({ error: null }),
  },

  // Photos are analysed and then discarded: nothing is stored.
  storage: {
    from: (_bucket: string) => ({
      upload: async (path: string, _file?: unknown, _opts?: unknown) => ({ data: { path }, error: null }),
      createSignedUrl: async (_path: string, _secs: number) => ({ data: null as { signedUrl: string } | null, error: null }),
    }),
  },

  functions: {
    invoke: async (name: string, opts?: { body?: Record<string, any> }) => {
      try {
        const data: any = await runFunction(name, opts?.body ?? {});
        return { data, error: null };
      } catch (e) {
        const status = e instanceof AiError ? e.status : 500;
        const message = e instanceof Error ? e.message : "Error de IA";
        const error = Object.assign(new Error(message), {
          context: new Response(JSON.stringify({ error: message }), { status, headers: { "Content-Type": "application/json" } }),
        });
        return { data: null, error };
      }
    },
  },
};

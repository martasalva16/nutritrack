// Cálculo de gasto energético diario (TDEE) — fisiológicamente transparente.
//
// Principio: el DÉFICIT nunca se calcula contra el objetivo de ingesta.
//   déficit = TDEE - ingeridas
//
// TDEE = TMB (Mifflin-St Jeor) + NEAT base + pasos + entrenos + TEF
//
// - TMB: Mifflin-St Jeor con peso, altura, edad, sexo.
// - NEAT base: 130 kcal (rango 100–150) — cubre actividad mínima cotidiana
//   (levantarse, cocinar, tareas domésticas). Pasos/entrenos se suman aparte.
// - Pasos: kcal/paso calibradas por peso y estatura (misma fórmula que
//   DayActivityEditor). Ya vienen calculadas en daily_activity.steps_kcal.
// - Entrenos: daily_activity.workouts_kcal (incluye cardio y fuerza).
// - TEF: termogénesis por macro (P 25%, C 8%, G 2%). Fallback 10% de kcal.

export type Sex = "male" | "female" | string | null;

export interface EnergyProfile {
  weight: number | null;
  height: number | null;
  age: number | null;
  sex: Sex;
  /** Ajuste metabólico en % sobre la TMB (negativo = metabolismo más lento, ej. hipotiroidismo). */
  metabolism_pct?: number | null;
}

export interface EnergyIntake {
  kcal: number;
  protein: number; // g
  carbs: number;   // g
  fat: number;     // g
}

export interface EnergyActivity {
  steps_kcal: number;
  workouts_kcal: number;
}

export interface EnergyBreakdown {
  bmr: number;
  neat: number;
  steps: number;
  workouts: number;
  tef: number;
  total: number;      // TDEE
  intake: number;     // kcal ingeridas
  deficit: number;    // TDEE - intake (positivo = déficit, negativo = superávit)
}

export const NEAT_BASE_KCAL = 130;

// Ajuste por condición metabólica (tiroides). Rango seguro: −30 % … +10 %.
export const METABOLISM_MIN_PCT = -30;
export const METABOLISM_MAX_PCT = 10;

export function clampMetabolismPct(pct: number | null | undefined): number {
  const v = Number(pct);
  if (!Number.isFinite(v)) return 0;
  return Math.min(METABOLISM_MAX_PCT, Math.max(METABOLISM_MIN_PCT, Math.round(v)));
}

export function computeBMR(p: EnergyProfile): number {
  const w = Number(p.weight) || 0;
  const h = Number(p.height) || 0;
  const a = Number(p.age) || 0;
  if (!w || !h || !a) return 0;
  const male = String(p.sex ?? "").toLowerCase() === "male";
  const bmr = male
    ? 10 * w + 6.25 * h - 5 * a + 5
    : 10 * w + 6.25 * h - 5 * a - 161;
  const pct = clampMetabolismPct(p.metabolism_pct);
  return Math.max(0, Math.round(bmr * (1 + pct / 100)));
}

/**
 * Termogénesis de los alimentos según macros:
 *  Proteína ≈ 25% de sus kcal, Carbs ≈ 8%, Grasas ≈ 2%.
 *  Si no hay macros → fallback 10% de las kcal ingeridas.
 */
export function computeTEF(intake: EnergyIntake): number {
  const kcalFromMacros =
    (Number(intake.protein) || 0) * 4 +
    (Number(intake.carbs) || 0) * 4 +
    (Number(intake.fat) || 0) * 9;

  if (kcalFromMacros <= 0) {
    return Math.round((Number(intake.kcal) || 0) * 0.1);
  }
  const tef =
    (Number(intake.protein) || 0) * 4 * 0.25 +
    (Number(intake.carbs) || 0) * 4 * 0.08 +
    (Number(intake.fat) || 0) * 9 * 0.02;
  return Math.max(0, Math.round(tef));
}

export function computeEnergyBreakdown(opts: {
  profile: EnergyProfile;
  intake: EnergyIntake;
  activity: EnergyActivity;
  includeTEF?: boolean; // default true
  neatBase?: number;    // default 130
}): EnergyBreakdown {
  const bmr = computeBMR(opts.profile);
  const neat = Math.round(opts.neatBase ?? NEAT_BASE_KCAL);
  const steps = Math.round(Number(opts.activity.steps_kcal) || 0);
  const workouts = Math.round(Number(opts.activity.workouts_kcal) || 0);
  const tef = (opts.includeTEF ?? true) ? computeTEF(opts.intake) : 0;
  const total = bmr + neat + steps + workouts + tef;
  const intake = Math.round(Number(opts.intake.kcal) || 0);
  return {
    bmr,
    neat,
    steps,
    workouts,
    tef,
    total,
    intake,
    deficit: total - intake,
  };
}

// ============================================================
// Fase 2 — Predicción de pérdida de grasa y auto-calibración
// ============================================================

// 1 kg de grasa corporal ≈ 7700 kcal.
export const KCAL_PER_KG_FAT = 7700;

export function predictFatChangeKg(deficitKcal: number): number {
  return -deficitKcal / KCAL_PER_KG_FAT; // déficit positivo → pérdida (negativo).
}

export interface WeightPoint {
  date: string;     // YYYY-MM-DD
  weight_kg: number;
}

export interface CalibrationResult {
  status: "insufficient" | "ok";
  days: number;
  actualKgChange: number;      // negativo = pérdida
  predictedKgChange: number;   // según deficit acumulado
  actualKcalPerDay: number;    // deficit real inferido/día
  predictedKcalPerDay: number; // deficit teórico/día
  factor: number;              // multiplicador a aplicar al TDEE (0.8–1.2 típico)
}

/**
 * Compara la variación de peso real con la predicha para inferir un factor
 * de calibración del TDEE. Requiere ≥ 2 pesos con ≥ 7 días de diferencia y
 * al menos 3000 kcal de déficit teórico acumulado.
 */
export function computeCalibration(opts: {
  weights: WeightPoint[];             // ordenados asc o desc, se normaliza
  accumulatedDeficitKcal: number;     // suma de déficits diarios en el rango
  daysInRange: number;                // días cubiertos por accumulatedDeficit
}): CalibrationResult {
  const sorted = [...opts.weights].sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.length < 2) {
    return blankCalibration(opts.daysInRange, opts.accumulatedDeficitKcal);
  }
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const days = daysBetween(first.date, last.date);
  const actualKgChange = Number(last.weight_kg) - Number(first.weight_kg);
  const predictedKgChange = predictFatChangeKg(opts.accumulatedDeficitKcal);
  const predictedKcalPerDay = opts.daysInRange > 0
    ? opts.accumulatedDeficitKcal / opts.daysInRange
    : 0;
  const actualKcalPerDay = days > 0
    ? (-actualKgChange * KCAL_PER_KG_FAT) / days
    : 0;

  if (days < 7 || Math.abs(opts.accumulatedDeficitKcal) < 3000) {
    return { ...blankCalibration(opts.daysInRange, opts.accumulatedDeficitKcal), days, actualKgChange };
  }

  // factor = (deficit real diario + intake diaria) / (deficit teórico + intake diaria)
  // Simplificación equivalente: factor ≈ actualKcalPerDay / predictedKcalPerDay,
  // acotado al rango [0.8, 1.2] para evitar sobreajustes con pocas mediciones.
  const rawFactor = predictedKcalPerDay !== 0 ? actualKcalPerDay / predictedKcalPerDay : 1;
  const factor = clamp(rawFactor, 0.8, 1.2);

  return {
    status: "ok",
    days,
    actualKgChange,
    predictedKgChange,
    actualKcalPerDay,
    predictedKcalPerDay,
    factor,
  };
}

function blankCalibration(daysInRange: number, deficit: number): CalibrationResult {
  return {
    status: "insufficient",
    days: 0,
    actualKgChange: 0,
    predictedKgChange: predictFatChangeKg(deficit),
    actualKcalPerDay: 0,
    predictedKcalPerDay: daysInRange > 0 ? deficit / daysInRange : 0,
    factor: 1,
  };
}

function daysBetween(a: string, b: string): number {
  const ms = new Date(b).getTime() - new Date(a).getTime();
  return Math.max(0, Math.round(ms / 86_400_000));
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Aplica un factor de calibración a la parte metabólica del TDEE
 * (TMB + NEAT + pasos + entrenos). El TEF depende sólo de la ingesta y
 * no se calibra.
 */
export function applyCalibrationToBreakdown(b: EnergyBreakdown, factor: number): EnergyBreakdown {
  if (!factor || factor === 1) return b;
  const metabolic = b.bmr + b.neat + b.steps + b.workouts;
  const adjustedMetabolic = Math.round(metabolic * factor);
  const total = adjustedMetabolic + b.tef;
  return {
    bmr: Math.round(b.bmr * factor),
    neat: Math.round(b.neat * factor),
    steps: Math.round(b.steps * factor),
    workouts: Math.round(b.workouts * factor),
    tef: b.tef,
    total,
    intake: b.intake,
    deficit: total - b.intake,
  };
}


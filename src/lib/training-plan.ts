// Bloques de entrenamiento por grupo muscular.
// El usuario ya no sigue un plan diario detallado: elige el bloque, mete la duración
// total y la intensidad. Calculamos kcal teniendo en cuenta descansos de 90 s entre
// series, peso corporal, altura y grupo muscular trabajado.

export type Intensity = "low" | "medium" | "high";

export interface MuscleBlock {
  key: string;
  name: string;
  description: string;
  /** Multiplicador por masa muscular implicada. */
  muscleFactor: number;
  /** MET medio durante una serie activa. Ajustado por grupo muscular. */
  activeMet: number;
  emoji: string;
}

export const MUSCLE_BLOCKS: MuscleBlock[] = [
  {
    key: "legs",
    name: "Pierna",
    description: "Sentadilla, hip thrust, femoral, cuádriceps",
    muscleFactor: 1.20,
    activeMet: 7.5,
    emoji: "🦵",
  },
  {
    key: "back-arms",
    name: "Espalda y brazos",
    description: "Jalón, remo, bíceps, tríceps",
    muscleFactor: 1.10,
    activeMet: 6.5,
    emoji: "💪",
  },
  {
    key: "metabolic-core",
    name: "Metabólico y core",
    description: "Circuito full-body + abdomen",
    muscleFactor: 1.35,
    activeMet: 7.0,
    emoji: "🔥",
  },
  {
    key: "chest-shoulders",
    name: "Pecho y hombro",
    description: "Press banca, press hombro, elevaciones",
    muscleFactor: 1.00,
    activeMet: 6.0,
    emoji: "🏋️‍♀️",
  },
];

export function getMuscleBlock(key: string): MuscleBlock | null {
  return MUSCLE_BLOCKS.find((b) => b.key === key) ?? null;
}

export function intensityLabel(i: Intensity): string {
  return i === "low" ? "Bajo" : i === "medium" ? "Medio" : "Alto (al fallo)";
}

/**
 * Estimación de kcal para un bloque de fuerza.
 *
 * Modelo:
 *  - En cada minuto trabajamos ~30 s de serie y ~90 s de descanso → fracción activa = 0.25.
 *  - MET durante descanso ~1.5. MET durante serie depende del grupo muscular e intensidad.
 *  - Intensidad: bajo x0.80, medio x1.00, alto (al fallo) x1.20.
 *  - Multiplicador por grupo muscular (más músculo implicado = más gasto).
 *  - Pequeño ajuste por altura (palancas más largas mueven más masa): ±2% por cada 10 cm desde 165 cm.
 *
 * kcal = MET_efectivo × peso_kg × (min / 60) × factor_grupo × factor_altura
 */
export function estimateBlockKcal(params: {
  blockKey: string;
  intensity: Intensity;
  durationMin: number;
  bodyWeightKg: number;
  heightCm?: number | null;
}): number {
  const block = getMuscleBlock(params.blockKey);
  if (!block || !params.durationMin || params.durationMin <= 0) return 0;

  const bw = params.bodyWeightKg && params.bodyWeightKg > 0 ? params.bodyWeightKg : 65;
  const height = params.heightCm && params.heightCm > 0 ? params.heightCm : 165;

  const intensityMult = params.intensity === "low" ? 0.8 : params.intensity === "high" ? 1.2 : 1.0;
  const activeMet = block.activeMet * intensityMult;
  const restMet = 1.5;

  // 30 s de serie + 90 s de descanso → 25 % activo, 75 % descanso.
  const activeFraction = 0.25;
  const effectiveMet = activeMet * activeFraction + restMet * (1 - activeFraction);

  const heightFactor = 1 + ((height - 165) / 10) * 0.02;
  const hours = params.durationMin / 60;

  const kcal = effectiveMet * bw * hours * block.muscleFactor * heightFactor;
  return Math.max(0, Math.round(kcal));
}

// ============= Carrera =============
export type RunMode = "run" | "run-walk";

/**
 * Kcal ACTIVAS de carrera con ecuaciones ACSM (VO2 neto, sin el consumo en reposo):
 *  correr: VO2 = 0.2·v(m/min) ; andar: VO2 = 0.1·v (ml/kg/min)
 *  kcal/min = VO2 × peso / 1000 × 5
 * (Se omite el +3.5 ml/kg/min de reposo: ya está en el metabolismo basal y,
 * si se contara, saldría ~12 % más que las "kcal activas" de un reloj.)
 * En "correr + andar" los minutos andando se cuentan a ~5 km/h y el resto
 * de la distancia se reparte en los minutos de carrera.
 */
export function estimateRunKcal(p: {
  km: number;
  durationMin: number;
  mode: RunMode;
  walkMin?: number;
  bodyWeightKg: number;
}): number {
  const bw = p.bodyWeightKg > 0 ? p.bodyWeightKg : 65;
  if (!p.km || !p.durationMin || p.km <= 0 || p.durationMin <= 0) return 0;
  const walkMin = p.mode === "run-walk" ? Math.min(Math.max(p.walkMin ?? 0, 0), p.durationMin) : 0;
  const walkKm = Math.min((walkMin / 60) * 5, p.km);
  const runMin = p.durationMin - walkMin;
  const runKm = p.km - walkKm;
  const kcalPerMin = (vo2: number) => (vo2 * bw) / 1000 * 5;
  let kcal = 0;
  if (walkMin > 0) kcal += kcalPerMin(0.1 * ((walkKm * 1000) / walkMin)) * walkMin;
  if (runMin > 0 && runKm > 0) kcal += kcalPerMin(0.2 * ((runKm * 1000) / runMin)) * runMin;
  return Math.max(0, Math.round(kcal));
}

export function formatPace(km: number, min: number): string {
  if (!km || !min) return "—";
  const pace = min / km;
  const m = Math.floor(pace);
  const s = Math.round((pace - m) * 60);
  return `${m}:${String(s).padStart(2, "0")} /km`;
}

export function paceIntensity(km: number, min: number): string {
  if (!km || !min) return "—";
  const kmh = km / (min / 60);
  if (kmh < 7.5) return "Suave";
  if (kmh < 10) return "Moderado";
  if (kmh < 12) return "Rápido";
  return "Muy rápido";
}

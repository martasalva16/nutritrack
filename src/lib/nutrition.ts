// Mifflin-St Jeor BMR + activity multipliers + goal adjustment.

export type Sex = "male" | "female";
export type Activity = "low" | "medium" | "high";
export type Goal = "cut" | "maintain" | "bulk";

export interface MacroTargets {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** Opciones de ajuste metabólico (tiroides) sobre la TMB. */
export const METABOLISM_OPTIONS = [
  { v: 0, label: "Normal", desc: "Tiroides estable" },
  { v: -5, label: "Hipotiroidismo leve", desc: "Metabolismo −5%" },
  { v: -10, label: "Hipotiroidismo moderado", desc: "Metabolismo −10%" },
  { v: -15, label: "Hipotiroidismo severo", desc: "Metabolismo −15%" },
] as const;


const ACTIVITY_MULT: Record<Activity, number> = { low: 1.4, medium: 1.65, high: 1.9 };
const GOAL_DELTA: Record<Goal, number> = { cut: -500, maintain: 0, bulk: 350 };

export function computeTargets(opts: {
  weight: number; // kg
  height: number; // cm
  age: number;
  sex: Sex;
  activity: Activity;
  goal: Goal;
  metabolism_pct?: number; // % de ajuste sobre la TMB (negativo = hipotiroidismo)
  protein_per_kg?: number; // g de proteína por kg (por defecto 2)
  fat_pct?: number; // % de las kcal que son grasa (por defecto 25)
}): MacroTargets {
  const { weight, height, age, sex, activity, goal } = opts;
  const bmrBase =
    sex === "male"
      ? 10 * weight + 6.25 * height - 5 * age + 5
      : 10 * weight + 6.25 * height - 5 * age - 161;
  const bmr = Math.round(bmrBase * (1 + (Number(opts.metabolism_pct) || 0) / 100));
  const tdee = bmr * ACTIVITY_MULT[activity];
  const kcal = Math.round(tdee + GOAL_DELTA[goal]);

  return macrosForKcal(kcal, weight, opts.protein_per_kg, opts.fat_pct);
}

export const DEFAULT_PROTEIN_PER_KG = 2;
export const DEFAULT_FAT_PCT = 25;

/** Macros para un objetivo de kcal: proteína por kg, grasa como % de kcal, resto carbohidratos. */
export function macrosForKcal(
  kcal: number,
  weight: number,
  proteinPerKg: number = DEFAULT_PROTEIN_PER_KG,
  fatPct: number = DEFAULT_FAT_PCT,
): MacroTargets {
  const protein = Math.round(weight * (Number(proteinPerKg) || DEFAULT_PROTEIN_PER_KG));
  const fat = Math.round((kcal * ((Number(fatPct) || DEFAULT_FAT_PCT) / 100)) / 9);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { kcal, protein, carbs, fat };
}

export function sumFoods(foods: Array<{ kcal: number; protein: number; carbs: number; fat: number }>) {
  return foods.reduce(
    (acc, f) => ({
      kcal: acc.kcal + (Number(f.kcal) || 0),
      protein: acc.protein + (Number(f.protein) || 0),
      carbs: acc.carbs + (Number(f.carbs) || 0),
      fat: acc.fat + (Number(f.fat) || 0),
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  );
}

export function todayDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

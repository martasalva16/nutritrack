import { parseISO } from "date-fns";
import { supabase } from "@/integrations/supabase/client";

export interface DailyTarget {
  kcal_target: number;
  protein_target: number;
  carbs_target: number;
  fat_target: number;
  steps_goal: number;
  workout_kcal_goal: number;
}

const DEFAULT_STEPS_GOAL = 10000;
const DEFAULT_WORKOUT_KCAL_GOAL = 0;

/** Devuelve el día de la semana Postgres (0=domingo … 6=sábado) para una fecha ISO YYYY-MM-DD. */
export function weekdayOf(dateISO: string): number {
  return parseISO(dateISO).getDay();
}

/**
 * Obtiene los objetivos del día para un perfil:
 *  1) usa la fila de daily_targets_override para ese weekday si existe
 *  2) si no, cae al kcal_target/macros del profile
 */
export async function fetchDailyTarget(
  profileId: string,
  dateISO: string
): Promise<DailyTarget | null> {
  const weekday = weekdayOf(dateISO);
  const [{ data: override }, { data: prof }] = await Promise.all([
    supabase
      .from("daily_targets_override")
      .select("kcal_target, protein_target, carbs_target, fat_target, steps_goal, workout_kcal_goal")
      .eq("profile_id", profileId)
      .eq("weekday", weekday)
      .maybeSingle(),
    supabase
      .from("profiles")
      .select("kcal_target, protein_target, carbs_target, fat_target")
      .eq("profile_id", profileId)
      .maybeSingle(),
  ]);

  if (override) {
    return {
      kcal_target: Number(override.kcal_target),
      protein_target: Number(override.protein_target),
      carbs_target: Number(override.carbs_target),
      fat_target: Number(override.fat_target),
      steps_goal: Number(override.steps_goal),
      workout_kcal_goal: Number(override.workout_kcal_goal),
    };
  }
  if (!prof) return null;
  return {
    kcal_target: Number(prof.kcal_target ?? 2000),
    protein_target: Number(prof.protein_target ?? 140),
    carbs_target: Number(prof.carbs_target ?? 220),
    fat_target: Number(prof.fat_target ?? 60),
    steps_goal: DEFAULT_STEPS_GOAL,
    workout_kcal_goal: DEFAULT_WORKOUT_KCAL_GOAL,
  };
}

/**
 * Obtiene todos los overrides de un perfil, mapeados por weekday (0..6).
 * Útil para calcular por lote (historial, semanas).
 */
export async function fetchDailyTargetMap(
  profileId: string
): Promise<Map<number, DailyTarget>> {
  const map = new Map<number, DailyTarget>();
  const { data } = await supabase
    .from("daily_targets_override")
    .select("weekday, kcal_target, protein_target, carbs_target, fat_target, steps_goal, workout_kcal_goal")
    .eq("profile_id", profileId);
  for (const r of data ?? []) {
    map.set(Number(r.weekday), {
      kcal_target: Number(r.kcal_target),
      protein_target: Number(r.protein_target),
      carbs_target: Number(r.carbs_target),
      fat_target: Number(r.fat_target),
      steps_goal: Number(r.steps_goal),
      workout_kcal_goal: Number(r.workout_kcal_goal),
    });
  }
  return map;
}

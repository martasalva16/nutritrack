import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useActiveProfile } from "@/lib/active-profile";
import { todayDate } from "@/lib/nutrition";
import { Button } from "@/components/ui/button";
import { Settings as SettingsIcon } from "lucide-react";
import { MacroRing } from "@/components/MacroRing";
import { MealCard } from "@/components/MealCard";
import { BottomNav } from "@/components/BottomNav";
import { DayActivityEditor } from "@/components/DayActivityEditor";
import { ProfileSwitcher } from "@/components/ProfileSwitcher";
import { fetchDailyTarget, type DailyTarget } from "@/lib/daily-targets";
import { Dumbbell, Footprints, Flame, Scale, UtensilsCrossed } from "lucide-react";
import { computeEnergyBreakdown, applyCalibrationToBreakdown } from "@/lib/energy";
import { EnergyBreakdownCard } from "@/components/EnergyBreakdownCard";
import { WeightProgressCard } from "@/components/WeightProgressCard";
import { CollapsibleSection } from "@/components/CollapsibleSection";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Hoy — NutriTrack" },
      { name: "description", content: "Tu resumen nutricional de hoy." },
    ],
  }),
  component: Home,
});

interface Profile {
  display_name: string | null;
  onboarded: boolean;
  weight: number | null;
  height: number | null;
  age: number | null;
  sex: string | null;
}
interface DailyLog {
  total_kcal: number;
  total_protein: number;
  total_carbs: number;
  total_fat: number;
  meals_count: number;
  deficit_or_surplus: number | null;
  burned_kcal: number | null;
  net_kcal: number | null;
}
interface Meal {
  id: string;
  image_url: string | null;
  total_kcal: number;
  total_protein: number;
  total_carbs: number;
  total_fat: number;
  foods: any;
  created_at: string;
  log_date: string;
}

function Home() {
  const { user } = useAuth();
  const { activeProfileId, activeProfile, loading: profileLoading } = useActiveProfile();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [target, setTarget] = useState<DailyTarget | null>(null);
  const [log, setLog] = useState<DailyLog | null>(null);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [steps, setSteps] = useState<number>(0);
  const [stepsKcal, setStepsKcal] = useState<number>(0);
  const [workoutKcal, setWorkoutKcal] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [calibrationFactor, setCalibrationFactor] = useState(1);


  const load = async () => {
    if (!user || !activeProfileId) return;
    const today = todayDate();
    const [{ data: p }, { data: l }, { data: m }, { data: act }, t] = await Promise.all([
      supabase.from("profiles").select("display_name, onboarded, weight, height, age, sex, metabolism_pct").eq("profile_id", activeProfileId).maybeSingle(),
      supabase.from("daily_logs").select("total_kcal, total_protein, total_carbs, total_fat, meals_count, deficit_or_surplus, burned_kcal, net_kcal").eq("profile_id", activeProfileId).eq("log_date", today).maybeSingle(),
      supabase.from("meals").select("id, image_url, total_kcal, total_protein, total_carbs, total_fat, foods, created_at, log_date").eq("profile_id", activeProfileId).eq("log_date", today).order("created_at", { ascending: false }),
      supabase.from("daily_activity").select("steps, steps_kcal, workouts_kcal").eq("profile_id", activeProfileId).eq("log_date", today).maybeSingle(),
      fetchDailyTarget(activeProfileId, today),
    ]);
    setProfile(p as Profile | null);
    setTarget(t);
    setLog(l as DailyLog | null);
    setMeals((m as Meal[]) ?? []);
    const a = act as { steps: number | null; steps_kcal: number | null; workouts_kcal: number | null } | null;
    setSteps(Number(a?.steps ?? 0));
    setStepsKcal(Number(a?.steps_kcal ?? 0));
    setWorkoutKcal(Number(a?.workouts_kcal ?? 0));
    setLoading(false);

    if (p && !(p as Profile).onboarded) navigate({ to: "/onboarding" });
    if (!p) navigate({ to: "/onboarding" });
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [user, activeProfileId]);

  if (profileLoading || loading || !profile || !target) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  const totals = {
    kcal: Number(log?.total_kcal ?? 0),
    protein: Number(log?.total_protein ?? 0),
    carbs: Number(log?.total_carbs ?? 0),
    fat: Number(log?.total_fat ?? 0),
  };
  const targets = target;
  // El objetivo diario es solo referencia de ADHERENCIA. El déficit real se
  // calcula en el bloque de Gasto (TDEE − ingeridas), no aquí.
  const remaining = targets.kcal_target - totals.kcal;

  const rawBreakdown = computeEnergyBreakdown({
    profile: {
      weight: profile.weight,
      height: profile.height,
      age: profile.age,
      sex: profile.sex,
      metabolism_pct: (profile as { metabolism_pct?: number | null }).metabolism_pct ?? 0,
    },
    intake: {
      kcal: totals.kcal,
      protein: totals.protein,
      carbs: totals.carbs,
      fat: totals.fat,
    },
    activity: {
      steps_kcal: stepsKcal,
      workouts_kcal: workoutKcal,
    },
  });
  const breakdown = applyCalibrationToBreakdown(rawBreakdown, calibrationFactor);


  return (
    <div className="min-h-screen pb-28">
      <header className="px-5 pt-8 pb-4 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-widest text-muted-foreground">Hoy</p>
          <h1 className="text-2xl font-bold mt-0.5 truncate">Hola, {profile.display_name ?? activeProfile?.display_name ?? "atleta"}</h1>
        </div>
        <ProfileSwitcher />
        <Link
          to="/settings"
          aria-label="Ajustes"
          className="h-10 w-10 rounded-full surface-card flex items-center justify-center shrink-0"
        >
          <SettingsIcon className="h-4 w-4" />
        </Link>
      </header>

      <motion.section
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className="mx-5 surface-card rounded-3xl p-6"
      >
        <div className="flex items-center justify-center">
          <MacroRing
            consumed={totals.kcal}
            target={targets.kcal_target}
          />
        </div>

        <p className="text-center mt-3 text-sm text-muted-foreground">
          Adherencia al objetivo · {remaining >= 0 ? (
            <>quedan <span className="text-foreground font-semibold font-numeric">{Math.round(remaining)}</span> kcal</>
          ) : (
            <>+<span className="text-warning font-semibold font-numeric">{Math.round(-remaining)}</span> kcal</>
          )}
        </p>
        <p className="text-center mt-1 text-[11px] text-muted-foreground">
          Tu déficit real se calcula abajo (gasto − ingeridas).
        </p>

        <div className="grid grid-cols-3 gap-2 mt-6">
          <MacroBar label="Proteína" value={totals.protein} target={targets.protein_target} color="protein" />
          <MacroBar label="Carbs" value={totals.carbs} target={targets.carbs_target} color="carbs" />
          <MacroBar label="Grasa" value={totals.fat} target={targets.fat_target} color="fat" />
        </div>
      </motion.section>

      <div className="px-5 mt-5 space-y-3">
        <CollapsibleSection
          title="Gasto energético"
          subtitle="TMB, NEAT, pasos, entreno y TEF"
          icon={<Flame className="h-4 w-4" />}
          summary={`${Math.round(breakdown.total)} kcal`}
        >
          <EnergyBreakdownCard breakdown={breakdown} />
        </CollapsibleSection>

        <CollapsibleSection
          title="Peso y progreso"
          subtitle="Registro, tendencia y calibración"
          icon={<Scale className="h-4 w-4" />}
        >
          <WeightProgressCard onCalibration={setCalibrationFactor} />
        </CollapsibleSection>

        <CollapsibleSection
          title="Actividad de hoy"
          subtitle="Pasos y objetivos diarios"
          icon={<Footprints className="h-4 w-4" />}
          summary={`${steps.toLocaleString("es-ES")} pasos`}
        >
          <div className="grid grid-cols-2 gap-3 mb-3">
            <GoalCard
              icon={<Footprints className="h-4 w-4" />}
              label="Pasos"
              value={steps}
              goal={targets.steps_goal}
            />
            <GoalCard
              icon={<Dumbbell className="h-4 w-4" />}
              label="Kcal entreno"
              value={Math.round(workoutKcal)}
              goal={targets.workout_kcal_goal}
            />
          </div>
          <DayActivityEditor date={todayDate()} onChanged={load} showWorkouts={false} />
        </CollapsibleSection>

        <Link
          to="/training"
          className="surface-card rounded-2xl p-4 flex items-center gap-3 hover:bg-accent/20 transition-colors"
        >
          <span className="h-9 w-9 rounded-xl bg-primary/10 border border-primary/25 flex items-center justify-center shrink-0">
            <Dumbbell className="h-4 w-4 text-primary" />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-semibold">Entrenamiento</span>
            <span className="block text-xs text-muted-foreground truncate">Registra tu bloque muscular y calcula kcal</span>
          </span>
          <span className="text-primary">→</span>
        </Link>

        <CollapsibleSection
          title="Comidas de hoy"
          subtitle={meals.length === 0 ? "Sin comidas registradas" : `${meals.length} registro${meals.length === 1 ? "" : "s"}`}
          icon={<UtensilsCrossed className="h-4 w-4" />}
          summary={`${Math.round(totals.kcal)} kcal`}
          defaultOpen
        >
          {meals.length === 0 ? (
            <div className="rounded-xl p-6 text-center">
              <p className="text-sm text-muted-foreground">Aún no has registrado ninguna comida.</p>
              <Link to="/add-meal" search={{ date: undefined }} className="inline-block mt-3 text-primary text-sm font-semibold">
                Añadir la primera →
              </Link>
            </div>
          ) : (
            <div className="space-y-2.5">
              {meals.map((m) => <MealCard key={m.id} meal={m} onChanged={load} />)}
            </div>
          )}
        </CollapsibleSection>
      </div>


      <BottomNav active="home" />
    </div>
  );
}

function GoalCard({ icon, label, value, goal }: { icon: React.ReactNode; label: string; value: number; goal: number }) {
  const pct = Math.min(100, goal > 0 ? (value / goal) * 100 : 0);
  const reached = goal > 0 && value >= goal;
  return (
    <div className="surface-card rounded-2xl p-3">
      <div className="flex items-center gap-2">
        <span className={reached ? "text-success" : "text-primary"}>{icon}</span>
        <span className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</span>
      </div>
      <p className="font-numeric font-bold text-xl mt-1">
        {value.toLocaleString("es-ES")}<span className="text-muted-foreground text-xs"> / {goal.toLocaleString("es-ES")}</span>
      </p>
      <div className="mt-1.5 h-1.5 rounded-full bg-muted overflow-hidden">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: reached ? "var(--success)" : "var(--primary)" }} />
      </div>
    </div>
  );
}

function MacroBar({ label, value, target, color }: { label: string; value: number; target: number; color: "protein" | "carbs" | "fat" }) {
  const pct = Math.min(100, target > 0 ? (value / target) * 100 : 0);
  const colorVar = color === "protein" ? "var(--color-protein)" : color === "carbs" ? "var(--color-carbs)" : "var(--color-fat)";
  return (
    <div className="text-center">
      <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</p>
      <p className="font-numeric font-bold text-base mt-1">
        {Math.round(value)}<span className="text-muted-foreground text-xs">/{target}g</span>
      </p>
      <div className="mt-1.5 h-1.5 rounded-full bg-muted overflow-hidden">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="h-full rounded-full"
          style={{ backgroundColor: colorVar }}
        />
      </div>
    </div>
  );
}

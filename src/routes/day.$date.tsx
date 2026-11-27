import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { ArrowLeft, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useActiveProfile } from "@/lib/active-profile";
import { MealCard } from "@/components/MealCard";
import { BottomNav } from "@/components/BottomNav";
import { DayActivityEditor } from "@/components/DayActivityEditor";
import { EnergyBreakdownCard } from "@/components/EnergyBreakdownCard";
import { computeEnergyBreakdown } from "@/lib/energy";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/day/$date")({
  head: ({ params }) => ({ meta: [{ title: `${params.date} — NutriTrack` }] }),
  component: DayView,
});

interface Meal {
  id: string;
  image_url: string | null;
  total_kcal: number;
  total_protein: number;
  total_carbs: number;
  total_fat: number;
  foods: any;
  created_at: string;
}

function DayView() {
  const { date } = Route.useParams();
  const { user } = useAuth();
  const { activeProfileId } = useActiveProfile();
  const navigate = useNavigate();
  const [meals, setMeals] = useState<Meal[]>([]);
  const [loading, setLoading] = useState(true);
  const [burned, setBurned] = useState(0);
  const [stepsKcal, setStepsKcal] = useState(0);
  const [workoutKcal, setWorkoutKcal] = useState(0);
  const [prof, setProf] = useState<{ weight: number | null; height: number | null; age: number | null; sex: string | null; metabolism_pct: number | null }>({
    weight: null, height: null, age: null, sex: null, metabolism_pct: null,
  });
  const [activityKey, setActivityKey] = useState(0);

  const load = async () => {
    if (!user || !activeProfileId) return;
    const [{ data: m }, { data: a }, { data: p }] = await Promise.all([
      supabase
        .from("meals")
        .select("id, image_url, total_kcal, total_protein, total_carbs, total_fat, foods, created_at, log_date")
        .eq("profile_id", activeProfileId)
        .eq("log_date", date)
        .order("created_at", { ascending: true }),
      supabase
        .from("daily_activity")
        .select("total_burned_kcal, steps_kcal, workouts_kcal")
        .eq("profile_id", activeProfileId)
        .eq("log_date", date)
        .maybeSingle(),
      supabase
        .from("profiles")
        .select("weight, height, age, sex, metabolism_pct")
        .eq("profile_id", activeProfileId)
        .maybeSingle(),
    ]);
    setMeals((m as Meal[]) ?? []);
    const act = a as { total_burned_kcal: number | null; steps_kcal: number | null; workouts_kcal: number | null } | null;
    setBurned(Number(act?.total_burned_kcal ?? 0));
    setStepsKcal(Number(act?.steps_kcal ?? 0));
    setWorkoutKcal(Number(act?.workouts_kcal ?? 0));
    if (p) setProf(p as typeof prof);
    setLoading(false);
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [user, date, activityKey, activeProfileId]);

  let parsed: Date | null = null;
  try { parsed = parseISO(date); } catch { parsed = null; }
  const heading = parsed ? format(parsed, "EEEE d 'de' MMMM", { locale: es }) : date;

  const totals = meals.reduce(
    (a, m) => ({
      kcal: a.kcal + Number(m.total_kcal),
      protein: a.protein + Number(m.total_protein),
      carbs: a.carbs + Number(m.total_carbs),
      fat: a.fat + Number(m.total_fat),
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  );

  const breakdown = computeEnergyBreakdown({
    profile: prof,
    intake: { kcal: totals.kcal, protein: totals.protein, carbs: totals.carbs, fat: totals.fat },
    activity: { steps_kcal: stepsKcal, workouts_kcal: workoutKcal },
  });

  return (
    <div className="min-h-screen pb-28">
      <header className="px-5 pt-8 pb-4 flex items-center gap-3">
        <Link to="/history" className="h-10 w-10 rounded-full surface-card flex items-center justify-center">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-widest text-muted-foreground">Día</p>
          <h1 className="text-xl font-bold capitalize truncate">{heading}</h1>
        </div>
      </header>

      <motion.section
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        className="mx-5 surface-card rounded-3xl p-5"
      >
        <div className="grid grid-cols-3 gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Consumido</p>
            <p className="font-numeric text-2xl font-bold mt-1">{Math.round(totals.kcal)}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Quemado</p>
            <p className="font-numeric text-2xl font-bold mt-1 text-primary">{Math.round(burned)}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Neto</p>
            <p className="font-numeric text-2xl font-bold mt-1">{Math.round(totals.kcal - burned)}</p>
          </div>
        </div>
        <div className="flex gap-3 mt-3 text-xs font-numeric">
          <span><span className="text-protein">P</span> {Math.round(totals.protein)}g</span>
          <span><span className="text-carbs">C</span> {Math.round(totals.carbs)}g</span>
          <span><span className="text-fat">F</span> {Math.round(totals.fat)}g</span>
        </div>
      </motion.section>

      <section className="px-5 mt-6">
        <EnergyBreakdownCard breakdown={breakdown} />
      </section>


      <section className="px-5 mt-6">
        <h2 className="text-lg font-bold mb-3">Actividad</h2>
        <DayActivityEditor date={date} onChanged={() => setActivityKey((k) => k + 1)} />
      </section>

      <section className="px-5 mt-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold">Comidas</h2>
          <span className="text-xs text-muted-foreground font-numeric">{meals.length}</span>
        </div>

        {loading ? (
          <div className="flex justify-center py-10">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : meals.length === 0 ? (
          <div className="surface-card rounded-2xl p-8 text-center">
            <div className="text-4xl mb-2">🍽️</div>
            <p className="text-sm text-muted-foreground">No hay comidas registradas en este día.</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {meals.map((m) => <MealCard key={m.id} meal={m} onChanged={load} />)}
          </div>
        )}

        <Button
          onClick={() => navigate({ to: "/add-meal", search: { date } })}
          className="w-full mt-5 h-14 bg-primary text-primary-foreground rounded-2xl font-semibold glow-primary text-base gap-2"
        >
          <Plus className="h-5 w-5" /> Añadir comida a este día
        </Button>
      </section>

      <BottomNav active="history" />
    </div>
  );
}

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Scale, TrendingDown, Plus, Info } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useActiveProfile } from "@/lib/active-profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { format, parseISO, subDays } from "date-fns";
import { es } from "date-fns/locale";
import {
  computeBMR,
  NEAT_BASE_KCAL,
  computeCalibration,
  predictFatChangeKg,
  type WeightPoint,
} from "@/lib/energy";
import { fetchDailyTargetMap, weekdayOf, type DailyTarget } from "@/lib/daily-targets";
import { todayDate } from "@/lib/nutrition";

interface Profile {
  weight: number | null;
  height: number | null;
  age: number | null;
  sex: string | null;
}

interface DailyLogRow {
  log_date: string;
  total_kcal: number;
}
interface ActivityRow {
  log_date: string;
  steps_kcal: number | null;
  workouts_kcal: number | null;
}

const WINDOW_DAYS = 14;

export function WeightProgressCard({
  onCalibration,
}: {
  /** Recibe el factor calculado (1 si no hay datos suficientes). */
  onCalibration?: (factor: number) => void;
}) {
  const { user } = useAuth();
  const { activeProfileId } = useActiveProfile();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [weights, setWeights] = useState<WeightPoint[]>([]);
  const [accumulatedDeficit, setAccumulatedDeficit] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newWeight, setNewWeight] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    if (!user || !activeProfileId) return;
    const since = format(subDays(new Date(), WINDOW_DAYS - 1), "yyyy-MM-dd");
    const [{ data: prof }, { data: wRows }, { data: logs }, { data: acts }, targets] = await Promise.all([
      supabase.from("profiles").select("weight, height, age, sex, metabolism_pct").eq("profile_id", activeProfileId).maybeSingle(),
      supabase.from("weight_entries").select("log_date, weight_kg").eq("profile_id", activeProfileId).order("log_date", { ascending: true }),
      supabase.from("daily_logs").select("log_date, total_kcal").eq("profile_id", activeProfileId).gte("log_date", since),
      supabase.from("daily_activity").select("log_date, steps_kcal, workouts_kcal").eq("profile_id", activeProfileId).gte("log_date", since),
      fetchDailyTargetMap(activeProfileId),
    ]);

    const p = (prof as Profile | null) ?? null;
    setProfile(p);
    const wp: WeightPoint[] = (wRows ?? []).map((r: any) => ({
      date: (r as { log_date: string }).log_date,
      weight_kg: Number((r as { weight_kg: number }).weight_kg),
    }));
    setWeights(wp);

    // Déficit acumulado en la ventana: TDEE − ingeridas por día.
    const bmr = p ? computeBMR(p) : 0;
    const actMap = new Map<string, ActivityRow>();
    for (const a of (acts ?? []) as ActivityRow[]) actMap.set(a.log_date, a);
    const targetMap = targets as Map<number, DailyTarget>;

    let sum = 0;
    for (const l of (logs ?? []) as DailyLogRow[]) {
      const a = actMap.get(l.log_date);
      const stepsK = Number(a?.steps_kcal) || 0;
      const workK = Number(a?.workouts_kcal) || 0;
      const tdee = bmr + NEAT_BASE_KCAL + stepsK + workK;
      // TEF se omite (aprox. ~ constante y ya reduce la incertidumbre).
      sum += tdee - (Number(l.total_kcal) || 0);
      void targetMap; // el déficit se calcula contra el gasto, no contra el objetivo.
    }
    setAccumulatedDeficit(sum);
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [user, activeProfileId]);

  // Filtrar pesos dentro de la ventana; si sólo hay uno más antiguo, usa también el último anterior.
  const windowStart = format(subDays(new Date(), WINDOW_DAYS - 1), "yyyy-MM-dd");
  const windowWeights = weights.filter((w) => w.date >= windowStart);
  const priorAnchor = weights.filter((w) => w.date < windowStart).slice(-1);
  const anchorWeights = [...priorAnchor, ...windowWeights];

  const cal = computeCalibration({
    weights: anchorWeights,
    accumulatedDeficitKcal: accumulatedDeficit,
    daysInRange: WINDOW_DAYS,
  });

  useEffect(() => { onCalibration?.(cal.factor); /* eslint-disable-next-line */ }, [cal.factor]);

  const latest = weights[weights.length - 1];
  const previous = weights[weights.length - 2];
  const shortTermChange = latest && previous ? latest.weight_kg - previous.weight_kg : null;

  const predictedKg = predictFatChangeKg(accumulatedDeficit);

  const saveWeight = async () => {
    if (!user || !activeProfileId) return;
    const val = Number(newWeight.replace(",", "."));
    if (!val || val < 20 || val > 400) {
      toast.error("Introduce un peso válido");
      return;
    }
    setSaving(true);
    const today = todayDate();
    const { error } = await supabase.from("weight_entries").upsert({
      user_id: user.id,
      profile_id: activeProfileId,
      log_date: today,
      weight_kg: val,
    }, { onConflict: "profile_id,log_date" });
    // Actualiza también el peso "actual" en el perfil nutricional.
    if (!error) {
      await supabase.from("profiles").update({ weight: val }).eq("profile_id", activeProfileId);
    }
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Peso registrado");
    setDialogOpen(false);
    setNewWeight("");
    load();
  };

  return (
    <>
      <div className="surface-card rounded-3xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Progreso y calibración</h3>
          </div>
          <button
            onClick={() => { setNewWeight(latest ? String(latest.weight_kg) : (profile?.weight ? String(profile.weight) : "")); setDialogOpen(true); }}
            className="h-8 px-3 rounded-full bg-primary/10 border border-primary/30 text-primary text-[11px] font-semibold flex items-center gap-1"
          >
            <Plus className="h-3 w-3" /> Registrar peso
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-surface-elevated px-3 py-3">
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Peso actual</p>
            <p className="font-numeric text-2xl font-bold mt-0.5">
              {latest ? latest.weight_kg.toFixed(1) : (profile?.weight ?? "—")}
              <span className="text-xs text-muted-foreground ml-1">kg</span>
            </p>
            {latest && (
              <p className="text-[10px] text-muted-foreground mt-0.5">
                {format(parseISO(latest.date), "d MMM", { locale: es })}
                {shortTermChange !== null && (
                  <span className={shortTermChange <= 0 ? "text-success ml-1" : "text-warning ml-1"}>
                    {shortTermChange <= 0 ? "▼" : "▲"} {Math.abs(shortTermChange).toFixed(1)} kg
                  </span>
                )}
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-surface-elevated px-3 py-3">
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Déficit {WINDOW_DAYS}d</p>
            <p className={`font-numeric text-2xl font-bold mt-0.5 ${accumulatedDeficit >= 0 ? "text-success" : "text-warning"}`}>
              {accumulatedDeficit >= 0 ? "−" : "+"}{Math.abs(Math.round(accumulatedDeficit)).toLocaleString("es-ES")}
              <span className="text-xs text-muted-foreground ml-1">kcal</span>
            </p>
            <p className="text-[10px] text-muted-foreground mt-0.5">
              ≈ {predictedKg <= 0 ? "▼" : "▲"} {Math.abs(predictedKg).toFixed(2)} kg grasa
            </p>
          </div>
        </div>

        {cal.status === "ok" ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="mt-4 rounded-2xl bg-primary/5 border border-primary/20 p-3"
          >
            <div className="flex items-center gap-2 mb-1">
              <TrendingDown className="h-3.5 w-3.5 text-primary" />
              <span className="text-[11px] uppercase tracking-widest text-primary font-semibold">
                Calibración activa
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground font-numeric leading-relaxed">
              En {cal.days} días: real <b className="text-foreground">{cal.actualKgChange >= 0 ? "+" : ""}{cal.actualKgChange.toFixed(2)} kg</b>
              {" · "}
              previsto <b className="text-foreground">{cal.predictedKgChange >= 0 ? "+" : ""}{cal.predictedKgChange.toFixed(2)} kg</b>.
            </p>
            <p className="text-[11px] text-muted-foreground font-numeric mt-1">
              Tu gasto real ≈ <b className="text-foreground">{Math.round(cal.actualKcalPerDay).toLocaleString("es-ES")}</b> vs previsto {Math.round(cal.predictedKcalPerDay).toLocaleString("es-ES")} kcal/día.
              Factor aplicado: <b className="text-foreground">×{cal.factor.toFixed(2)}</b>.
            </p>
          </motion.div>
        ) : (
          <div className="mt-4 rounded-2xl bg-surface-elevated p-3 flex items-start gap-2">
            <Info className="h-3.5 w-3.5 text-muted-foreground mt-0.5 shrink-0" />
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Registra tu peso <b>2 veces con al menos 7 días de diferencia</b> para activar la
              auto‑calibración. Ajustará tu gasto real según cómo evolucione tu peso.
            </p>
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Registrar peso de hoy</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              type="number"
              inputMode="decimal"
              step="0.1"
              value={newWeight}
              onChange={(e) => setNewWeight(e.target.value)}
              placeholder="Peso en kg"
              className="h-12 bg-input font-numeric text-lg"
              autoFocus
            />
            <Button onClick={saveWeight} disabled={saving} className="w-full h-12 bg-primary text-primary-foreground rounded-xl font-semibold">
              {saving ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

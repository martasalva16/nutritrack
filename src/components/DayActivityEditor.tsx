import { useEffect, useState } from "react";
import { Footprints, Dumbbell, Plus, Trash2, Save, Sparkles, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useActiveProfile } from "@/lib/active-profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

type Intensity = "low" | "medium" | "high";

interface Workout {
  name: string;
  duration_min: number;
  kcal: number;
  intensity?: Intensity;
}

interface ActivityRow {
  steps: number;
  steps_kcal: number;
  workouts: Workout[];
  workouts_kcal: number;
  total_burned_kcal: number;
}

// Realistic kcal per step based on weight + height (stride length).
// Calibrated so that 55 kg / 163 cm ≈ 30–38 kcal por cada 1000 pasos
// en un paseo a ritmo normal. Escala linealmente con peso y estatura.
// kcal/step ≈ K × weight_kg × stride_m, con stride ≈ height_cm × 0.00414.
function kcalRangePerStep(weightKg: number | null, heightCm: number | null) {
  const w = weightKg && weightKg > 0 ? weightKg : 70;
  const h = heightCm && heightCm > 0 ? heightCm : 170;
  const stride = h * 0.00414; // meters
  const base = 0.0009 * w * stride; // paseo (moderado, ajustado a la baja)
  return { min: base * 0.85, avg: base, max: base * 1.12 };
}
export function computeStepsKcal(steps: number, weightKg: number | null, heightCm: number | null) {
  const { min, max } = kcalRangePerStep(weightKg, heightCm);
  // Use the midpoint of the realistic range — balanced, not max.
  const perStep = (min + max) / 2;
  return Math.round(steps * perStep);
}
function computeStepsKcalRange(steps: number, weightKg: number | null, heightCm: number | null) {
  const { min, max } = kcalRangePerStep(weightKg, heightCm);
  return { min: Math.round(steps * min), max: Math.round(steps * max) };
}

export function DayActivityEditor({ date, onChanged, showWorkouts = true }: { date: string; onChanged?: () => void; showWorkouts?: boolean }) {
  const { user } = useAuth();
  const { activeProfileId } = useActiveProfile();
  const [steps, setSteps] = useState<number>(0);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [runSteps, setRunSteps] = useState<number>(0);
  const [estimatingIdx, setEstimatingIdx] = useState<number | null>(null);
  const [userMetrics, setUserMetrics] = useState<{ weight: number | null; height: number | null; age: number | null; sex: string | null }>({
    weight: null, height: null, age: null, sex: null,
  });

  useEffect(() => {
    if (!user || !activeProfileId) return;
    setLoading(true);
    Promise.all([
      supabase
        .from("daily_activity")
        .select("steps, steps_kcal, workouts, workouts_kcal, total_burned_kcal")
        .eq("profile_id", activeProfileId)
        .eq("log_date", date)
        .maybeSingle(),
      supabase
        .from("profiles")
        .select("weight, height, age, sex")
        .eq("profile_id", activeProfileId)
        .maybeSingle(),
      supabase
        .from("training_sessions")
        .select("notes")
        .eq("profile_id", activeProfileId)
        .eq("log_date", date)
        .eq("exercise_key", "run")
        .maybeSingle(),
    ]).then(([{ data: act }, { data: prof }, { data: runRow }]) => {
      let rs = 0;
      try { rs = Number(JSON.parse((runRow as { notes: string | null } | null)?.notes ?? "{}").steps ?? 0) || 0; } catch { rs = 0; }
      setRunSteps(rs);
      const row = act as ActivityRow | null;
      setSteps(row?.steps ?? 0);
      setWorkouts(Array.isArray(row?.workouts) ? (row!.workouts as Workout[]) : []);
      const p = prof as { weight: number | null; height: number | null; age: number | null; sex: string | null } | null;
      setUserMetrics({
        weight: p?.weight ?? null,
        height: p?.height ?? null,
        age: p?.age ?? null,
        sex: p?.sex ?? null,
      });
      setLoading(false);
      setDirty(false);
    });
  }, [user, date, activeProfileId]);

  const walkSteps = Math.max(0, steps - runSteps);
  const stepsKcal = computeStepsKcal(walkSteps, userMetrics.weight, userMetrics.height);
  const stepsRange = computeStepsKcalRange(walkSteps, userMetrics.weight, userMetrics.height);
  const workoutsKcal = workouts.reduce((s, w) => s + (Number(w.kcal) || 0), 0);
  const totalBurned = stepsKcal + workoutsKcal;

  const updateWorkout = (i: number, patch: Partial<Workout>) => {
    setWorkouts((prev) => prev.map((w, idx) => (idx === i ? { ...w, ...patch } : w)));
    setDirty(true);
  };
  const removeWorkout = (i: number) => {
    setWorkouts((prev) => prev.filter((_, idx) => idx !== i));
    setDirty(true);
  };
  const addWorkout = () => {
    setWorkouts((p) => [...p, { name: "", duration_min: 0, kcal: 0, intensity: "medium" }]);
    setDirty(true);
  };

  const estimateKcal = async (i: number) => {
    const w = workouts[i];
    if (!w.name.trim()) {
      toast.error("Escribe el nombre del ejercicio");
      return;
    }
    if (!w.duration_min || w.duration_min <= 0) {
      toast.error("Indica la duración en minutos");
      return;
    }
    setEstimatingIdx(i);
    try {
      const { data, error } = await supabase.functions.invoke("estimate-workout", {
        body: {
          exercise: w.name,
          duration_min: w.duration_min,
          intensity: w.intensity ?? "medium",
          weight_kg: userMetrics.weight,
          height_cm: userMetrics.height,
          age: userMetrics.age,
          sex: userMetrics.sex,
        },
      });
      if (error) throw error;
      const kcal = Math.round(Number((data as { kcal?: number })?.kcal) || 0);
      if (!kcal) throw new Error("No se pudo calcular");
      updateWorkout(i, { kcal });
      toast.success(`Estimadas ${kcal} kcal`);
    } catch (e) {
      let message = e instanceof Error ? e.message : "Error al estimar";
      let status: number | undefined;
      let serverMessage: string | undefined;
      if (typeof e === "object" && e !== null && "context" in e) {
        const context = (e as { context?: unknown }).context;
        if (context instanceof Response) {
          status = context.status;
          try {
            const details = await context.clone().json() as { error?: string };
            serverMessage = details.error;
          } catch {
            // Conserva el mensaje original si el servidor no devolvió JSON.
          }
        }
      }
      if (status === 429 || status === 503) {
        message = "Gemini está saturado o sin cuota hoy, prueba más tarde";
      } else if (status === 403) {
        message = "App privada: acceso no autorizado";
      } else if (serverMessage) {
        message = serverMessage;
      }
      toast.error(message);
    } finally {
      setEstimatingIdx(null);
    }
  };

  const save = async () => {
    if (!user || !activeProfileId) return;
    setSaving(true);
    try {
      const { error } = await supabase.from("daily_activity").upsert(
        {
          user_id: user.id,
          profile_id: activeProfileId,
          log_date: date,
          steps,
          steps_kcal: stepsKcal,
          workouts: workouts as any,
          workouts_kcal: workoutsKcal,
          total_burned_kcal: totalBurned,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "profile_id,log_date" }
      );
      if (error) throw error;
      toast.success("Actividad guardada");
      setDirty(false);
      onChanged?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="surface-card rounded-2xl p-5 flex justify-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Steps */}
      <section className="surface-card rounded-2xl p-4">
        <div className="flex items-center gap-2 mb-3">
          <Footprints className="h-4 w-4 text-primary" />
          <h3 className="font-semibold text-sm">Pasos del día</h3>
        </div>
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <Label htmlFor="steps" className="text-[10px] uppercase tracking-widest text-muted-foreground">
              Número de pasos
            </Label>
            <Input
              id="steps"
              type="number"
              min={0}
              inputMode="numeric"
              value={steps || ""}
              onChange={(e) => {
                setSteps(Math.max(0, Number(e.target.value) || 0));
                setDirty(true);
              }}
              className="bg-surface-elevated mt-1 font-numeric text-lg h-11"
              placeholder="0"
            />
          </div>
          <div className="text-right">
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground">kcal</p>
            <p className="font-numeric text-2xl font-bold text-primary leading-none mt-2">
              {stepsKcal}
            </p>
            {steps > 0 && (
              <p className="text-[10px] text-muted-foreground font-numeric mt-1">
                rango {stepsRange.min}–{stepsRange.max}
              </p>
            )}
          </div>
        </div>
        {runSteps > 0 && (
          <p className="text-[11px] text-muted-foreground mt-2">
            Se descuentan {runSteps.toLocaleString("es-ES")} pasos de la carrera (ya contados en Correr) → {walkSteps.toLocaleString("es-ES")} pasos andando.
          </p>
        )}
      </section>

      {/* Workouts */}
      {showWorkouts && (
      <section className="surface-card rounded-2xl p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Dumbbell className="h-4 w-4 text-primary" />
            <h3 className="font-semibold text-sm">Entrenamientos</h3>
          </div>
          <p className="font-numeric text-sm">
            <span className="text-primary font-bold">{Math.round(workoutsKcal)}</span>{" "}
            <span className="text-xs text-muted-foreground">kcal</span>
          </p>
        </div>

        {workouts.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-3">
            Sin entrenamientos registrados.
          </p>
        ) : (
          <div className="space-y-2">
            {workouts.map((w, i) => (
              <div key={i} className="rounded-xl bg-surface-elevated p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Input
                    value={w.name}
                    onChange={(e) => updateWorkout(i, { name: e.target.value })}
                    placeholder="Ej. Pesas, correr…"
                    className="bg-background/40 h-9 text-sm flex-1"
                  />
                  <button
                    onClick={() => removeWorkout(i)}
                    className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-destructive"
                    aria-label="Eliminar entrenamiento"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[10px] uppercase tracking-widest text-muted-foreground">
                      Duración (min)
                    </Label>
                    <Input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={w.duration_min || ""}
                      onChange={(e) =>
                        updateWorkout(i, { duration_min: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="bg-background/40 h-9 mt-1 font-numeric text-sm"
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <Label className="text-[10px] uppercase tracking-widest text-muted-foreground">
                      kcal quemadas
                    </Label>
                    <Input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={w.kcal || ""}
                      onChange={(e) =>
                        updateWorkout(i, { kcal: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="bg-background/40 h-9 mt-1 font-numeric text-sm"
                      placeholder="0"
                    />
                  </div>
                </div>
                <div>
                  <Label className="text-[10px] uppercase tracking-widest text-muted-foreground">
                    Intensidad
                  </Label>
                  <div className="grid grid-cols-3 gap-1.5 mt-1">
                    {(["low", "medium", "high"] as Intensity[]).map((lvl) => {
                      const labels: Record<Intensity, string> = { low: "Baja", medium: "Media", high: "Alta" };
                      const active = (w.intensity ?? "medium") === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => updateWorkout(i, { intensity: lvl })}
                          className={`h-8 rounded-lg text-xs font-medium transition ${
                            active
                              ? "bg-primary text-primary-foreground"
                              : "bg-background/40 text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {labels[lvl]}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <Button
                  type="button"
                  onClick={() => estimateKcal(i)}
                  disabled={estimatingIdx === i}
                  variant="outline"
                  className="w-full h-9 rounded-lg text-xs gap-2 bg-background/40"
                >
                  {estimatingIdx === i ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                  )}
                  {estimatingIdx === i ? "Calculando..." : "Calcular kcal con IA"}
                </Button>
              </div>
            ))}
          </div>
        )}

        <Button
          onClick={addWorkout}
          variant="outline"
          className="w-full mt-3 h-10 rounded-xl gap-2 bg-surface-elevated text-sm"
        >
          <Plus className="h-3.5 w-3.5" /> Añadir entrenamiento
        </Button>
      </section>
      )}

      {/* Total + save */}
      <div className="surface-card rounded-2xl p-4 flex items-center justify-between">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Total quemado</p>
          <p className="font-numeric text-2xl font-bold mt-0.5">
            {Math.round(totalBurned)}{" "}
            <span className="text-sm text-muted-foreground">kcal</span>
          </p>
        </div>
        <Button
          onClick={save}
          disabled={saving || !dirty}
          className="h-12 px-5 bg-primary text-primary-foreground rounded-xl font-semibold gap-2"
        >
          <Save className="h-4 w-4" />
          {saving ? "Guardando..." : "Guardar"}
        </Button>
      </div>
    </div>
  );
}

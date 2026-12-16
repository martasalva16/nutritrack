import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { format, parseISO, addDays } from "date-fns";
import { es } from "date-fns/locale";
import { ArrowLeft, ChevronLeft, ChevronRight, Save, Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useActiveProfile } from "@/lib/active-profile";
import { computeStepsKcal } from "@/components/DayActivityEditor";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { todayDate } from "@/lib/nutrition";
import {
  MUSCLE_BLOCKS,
  estimateBlockKcal,
  intensityLabel,
  type Intensity,
  type MuscleBlock,
  estimateRunKcal,
  formatPace,
  paceIntensity,
  type RunMode,
} from "@/lib/training-plan";

interface RunState {
  selected: boolean;
  km: number | "";
  duration_min: number | "";
  mode: RunMode;
  walk_min: number | "";
  steps: number | "";
  kcal_manual: number | "";
}
const emptyRun = (): RunState => ({ selected: false, km: "", duration_min: "", mode: "run", walk_min: "", steps: "", kcal_manual: "" });
const num = (v: number | "") => (typeof v === "number" ? v : 0);

export const Route = createFileRoute("/training")({
  head: () => ({ meta: [{ title: "Entrenamiento — NutriTrack" }] }),
  component: TrainingPage,
});

interface BlockState {
  selected: boolean;
  duration_min: number | "";
  intensity: Intensity;
  kcal: number;
}

const emptyState = (): Record<string, BlockState> =>
  Object.fromEntries(
    MUSCLE_BLOCKS.map((b) => [b.key, { selected: false, duration_min: "", intensity: "medium" as Intensity, kcal: 0 }])
  );

function TrainingPage() {
  const { user } = useAuth();
  const { activeProfileId } = useActiveProfile();
  const [date, setDate] = useState<string>(todayDate());
  const [state, setState] = useState<Record<string, BlockState>>(emptyState);
  const [bodyWeight, setBodyWeight] = useState<number>(65);
  const [height, setHeight] = useState<number | null>(null);
  const [run, setRun] = useState<RunState>(emptyRun);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user || !activeProfileId) return;
    (async () => {
      setLoading(true);
      const [{ data: rows }, { data: prof }] = await Promise.all([
        supabase
          .from("training_sessions")
          .select("exercise_key, duration_min, kcal_estimated, custom_sets_reps, notes")
          .eq("profile_id", activeProfileId)
          .eq("log_date", date),
        supabase
          .from("profiles")
          .select("weight, height")
          .eq("profile_id", activeProfileId)
          .maybeSingle(),
      ]);

      const bw = Number((prof as { weight: number | null } | null)?.weight ?? 65);
      const h = Number((prof as { height: number | null } | null)?.height ?? 0);
      setBodyWeight(bw > 0 ? bw : 65);
      setHeight(h > 0 ? h : null);

      const next = emptyState();
      let nextRun = emptyRun();
      for (const r of (rows as Array<{
        notes?: string | null;
        exercise_key: string;
        duration_min: number | null;
        kcal_estimated: number | null;
        custom_sets_reps: string | null;
      }> | null) ?? []) {
        // Sólo cargamos filas de bloques (exercise_key = `block-<key>`)
        if (r.exercise_key === "run") {
          let d: { km?: number; mode?: RunMode; walk_min?: number; steps?: number; kcal_manual?: number } = {};
          try { d = JSON.parse(r.notes ?? "{}"); } catch { /* ignore */ }
          nextRun = { selected: true, km: d.km ?? "", duration_min: r.duration_min ?? "", mode: d.mode ?? "run", walk_min: d.walk_min ?? "", steps: d.steps ?? "", kcal_manual: d.kcal_manual ?? "" };
          continue;
        }
        const bk = r.exercise_key.startsWith("block-") ? r.exercise_key.replace("block-", "") : null;
        if (!bk || !next[bk]) continue;
        const intensity: Intensity =
          r.custom_sets_reps === "low" || r.custom_sets_reps === "high" ? (r.custom_sets_reps as Intensity) : "medium";
        next[bk] = {
          selected: true,
          duration_min: r.duration_min ?? "",
          intensity,
          kcal: Number(r.kcal_estimated ?? 0),
        };
      }
      setState(next);
      setRun(nextRun);
      setLoading(false);
    })();
  }, [user, activeProfileId, date]);

  const recompute = (blockKey: string, s: BlockState): number => {
    const dur = typeof s.duration_min === "number" ? s.duration_min : 0;
    return estimateBlockKcal({
      blockKey,
      intensity: s.intensity,
      durationMin: dur,
      bodyWeightKg: bodyWeight,
      heightCm: height,
    });
  };

  const updateBlock = (key: string, patch: Partial<BlockState>) => {
    setState((prev) => {
      const merged = { ...prev[key], ...patch };
      merged.kcal = recompute(key, merged);
      return { ...prev, [key]: merged };
    });
  };

  const runKcalAuto = run.selected
    ? estimateRunKcal({ km: num(run.km), durationMin: num(run.duration_min), mode: run.mode, walkMin: num(run.walk_min), bodyWeightKg: bodyWeight })
    : 0;
  const runKcal = run.selected && num(run.kcal_manual) > 0 ? Math.round(num(run.kcal_manual)) : runKcalAuto;
  const totalKcal = useMemo(
    () => Object.values(state).reduce((s, b) => s + (b.selected ? b.kcal : 0), 0) + runKcal,
    [state, runKcal]
  );
  const selectedCount = useMemo(
    () => Object.values(state).filter((b) => b.selected).length + (run.selected ? 1 : 0),
    [state, run.selected]
  );

  const saveAll = async () => {
    if (!user || !activeProfileId) return;
    setSaving(true);
    try {
      // Borrar filas de bloques previas para este día
      await supabase
        .from("training_sessions")
        .delete()
        .eq("profile_id", activeProfileId)
        .eq("log_date", date)
        .like("exercise_key", "block-%");
      await supabase
        .from("training_sessions")
        .delete()
        .eq("profile_id", activeProfileId)
        .eq("log_date", date)
        .eq("exercise_key", "run");
      const runActive = run.selected && num(run.km) > 0 && num(run.duration_min) > 0;
      if (runActive) {
        const { error } = await supabase.from("training_sessions").insert({
          profile_id: activeProfileId,
          user_id: user.id,
          log_date: date,
          exercise_key: "run",
          exercise_name: run.mode === "run" ? "Correr" : "Correr + andar",
          custom_name: run.mode === "run" ? "Correr" : "Correr + andar",
          custom_sets_reps: paceIntensity(num(run.km), num(run.duration_min)),
          hidden: false,
          done: true,
          duration_min: num(run.duration_min),
          kcal_estimated: runKcal,
          notes: JSON.stringify({ km: num(run.km), mode: run.mode, walk_min: num(run.walk_min), steps: num(run.steps), kcal_manual: num(run.kcal_manual) }),
        });
        if (error) throw error;
      }

      const activeBlocks = MUSCLE_BLOCKS.filter((b) => state[b.key].selected && (state[b.key].duration_min || 0) > 0);

      if (activeBlocks.length > 0) {
        const rows = activeBlocks.map((b) => {
          const s = state[b.key];
          return {
            profile_id: activeProfileId,
            user_id: user.id,
            log_date: date,
            exercise_key: `block-${b.key}`,
            exercise_name: b.name,
            custom_name: b.name,
            custom_sets_reps: s.intensity, // guardamos intensidad aquí
            hidden: false,
            done: true,
            weight_kg: null,
            reps_done: null,
            sets_done: null,
            duration_min: typeof s.duration_min === "number" ? s.duration_min : 0,
            kcal_estimated: s.kcal,
          };
        });
        const { error } = await supabase
          .from("training_sessions")
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .upsert(rows as any, { onConflict: "profile_id,log_date,exercise_key" });
        if (error) throw error;
      }

      // Actualizar daily_activity con el total de kcal de entrenamiento
      const totalWorkoutKcal = activeBlocks.reduce((sum, b) => sum + state[b.key].kcal, 0) + (runActive ? runKcal : 0);
      const workoutsPayload: Array<Record<string, unknown>> = activeBlocks.map((b) => ({
        name: b.name,
        duration_min: state[b.key].duration_min || 0,
        kcal: state[b.key].kcal,
        intensity: state[b.key].intensity,
      }));
      if (runActive) {
        workoutsPayload.push({
          name: `${run.mode === "run" ? "Correr" : "Correr + andar"} ${num(run.km)} km`,
          duration_min: num(run.duration_min),
          kcal: runKcal,
          intensity: paceIntensity(num(run.km), num(run.duration_min)),
        });
      }

      const { data: existing } = await supabase
        .from("daily_activity")
        .select("steps, steps_kcal")
        .eq("profile_id", activeProfileId)
        .eq("log_date", date)
        .maybeSingle();
      const steps = Number((existing as { steps: number | null } | null)?.steps ?? 0);
      const steps_kcal = computeStepsKcal(Math.max(0, steps - (runActive ? num(run.steps) : 0)), bodyWeight, height);

      await supabase.from("daily_activity").upsert(
        {
          user_id: user.id,
          profile_id: activeProfileId,
          log_date: date,
          steps,
          steps_kcal,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          workouts: workoutsPayload as any,
          workouts_kcal: totalWorkoutKcal,
          total_burned_kcal: steps_kcal + totalWorkoutKcal,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "profile_id,log_date" }
      );

      toast.success("Entrenamiento guardado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  };

  const parsed = parseISO(date);
  const dayLabel = format(parsed, "EEEE d 'de' MMMM", { locale: es });

  return (
    <div className="min-h-screen pb-32">
      <header className="px-5 pt-8 pb-4 flex items-center gap-3">
        <Link to="/" className="h-10 w-10 rounded-full surface-card flex items-center justify-center">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-widest text-muted-foreground">Entrenamiento</p>
          <h1 className="text-xl font-bold capitalize truncate">{dayLabel}</h1>
        </div>
      </header>

      <div className="px-5">
        <div className="surface-card rounded-2xl p-3 flex items-center justify-between mb-4">
          <button
            onClick={() => setDate(format(addDays(parsed, -1), "yyyy-MM-dd"))}
            className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            onClick={() => setDate(todayDate())}
            className="text-xs uppercase tracking-widest text-primary font-semibold"
          >
            Hoy
          </button>
          <button
            onClick={() => setDate(format(addDays(parsed, 1), "yyyy-MM-dd"))}
            className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="surface-card rounded-2xl p-4 mb-4">
          <p className="text-xs uppercase tracking-widest text-muted-foreground">Cálculo personalizado</p>
          <p className="text-sm mt-1 text-muted-foreground">
            Tiene en cuenta tu peso ({bodyWeight} kg){height ? `, altura (${height} cm)` : ""}, descansos de 90 s entre series
            y el grupo muscular. Marca <span className="text-primary font-semibold">Alto</span> sólo si fuiste al fallo.
          </p>
          <div className="grid grid-cols-2 gap-2 mt-3">
            <Stat label="Bloques" value={String(selectedCount)} />
            <Stat label="Kcal totales" value={String(Math.round(totalKcal))} />
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : (
          <div className="space-y-3">
            {MUSCLE_BLOCKS.map((block) => (
              <BlockCard
                key={block.key}
                block={block}
                state={state[block.key]}
                onToggle={() => updateBlock(block.key, { selected: !state[block.key].selected })}
                onDuration={(v) => updateBlock(block.key, { duration_min: v, selected: true })}
                onIntensity={(i) => updateBlock(block.key, { intensity: i, selected: true })}
              />
            ))}
            <RunCard run={run} kcal={runKcal} auto={runKcalAuto} onChange={(patch) => setRun((r) => ({ ...r, ...patch }))} />
          </div>
        )}
      </div>

      <footer className="fixed bottom-20 left-0 right-0 px-5 pointer-events-none">
        <div className="max-w-md mx-auto pointer-events-auto">
          <Button
            onClick={saveAll}
            disabled={saving}
            className="w-full h-13 bg-primary text-primary-foreground rounded-xl font-semibold glow-primary gap-2"
          >
            <Save className="h-4 w-4" />
            {saving ? "Guardando..." : `Guardar (${Math.round(totalKcal)} kcal)`}
          </Button>
        </div>
      </footer>

      <BottomNav active="training" />
    </div>
  );
}

function BlockCard({
  block,
  state,
  onToggle,
  onDuration,
  onIntensity,
}: {
  block: MuscleBlock;
  state: BlockState;
  onToggle: () => void;
  onDuration: (v: number | "") => void;
  onIntensity: (i: Intensity) => void;
}) {
  const active = state.selected;
  return (
    <div className={`surface-card rounded-2xl p-4 transition ${active ? "ring-1 ring-primary/50" : ""}`}>
      <button onClick={onToggle} className="w-full flex items-center gap-3 text-left">
        <div className="text-3xl">{block.emoji}</div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-sm">{block.name}</p>
          <p className="text-[11px] text-muted-foreground">{block.description}</p>
        </div>
        <div
          className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 transition ${
            active ? "bg-primary text-primary-foreground" : "bg-surface-elevated text-muted-foreground border border-border"
          }`}
        >
          {active && <Check className="h-4 w-4" />}
        </div>
      </button>

      {active && (
        <div className="mt-4 space-y-3">
          <div>
            <Label className="text-[10px] uppercase tracking-widest text-muted-foreground">Duración (min)</Label>
            <Input
              type="number"
              inputMode="numeric"
              placeholder="50"
              value={state.duration_min}
              onChange={(e) => {
                const v = e.target.value;
                onDuration(v === "" ? "" : Math.max(0, Number(v)));
              }}
              className="mt-1 h-10 rounded-xl bg-surface-elevated"
            />
          </div>
          <div>
            <Label className="text-[10px] uppercase tracking-widest text-muted-foreground">Intensidad</Label>
            <div className="grid grid-cols-3 gap-1.5 mt-1">
              {(["low", "medium", "high"] as Intensity[]).map((i) => (
                <button
                  key={i}
                  onClick={() => onIntensity(i)}
                  className={`h-10 rounded-xl text-xs font-semibold transition ${
                    state.intensity === i
                      ? "bg-primary text-primary-foreground"
                      : "bg-surface-elevated text-muted-foreground border border-border"
                  }`}
                >
                  {intensityLabel(i)}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-muted-foreground">Kcal estimadas</span>
            <span className="text-sm font-numeric">
              <span className="text-primary font-bold">{Math.round(state.kcal)}</span>{" "}
              <span className="text-muted-foreground">kcal</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-elevated px-3 py-2 text-center">
      <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</p>
      <p className="font-numeric font-bold text-sm mt-0.5">{value}</p>
    </div>
  );
}

function RunCard({ run, kcal, auto, onChange }: { run: RunState; kcal: number; auto: number; onChange: (p: Partial<RunState>) => void }) {
  const active = run.selected;
  const km = num(run.km);
  const dur = num(run.duration_min);
  const field = (label: string, value: number | "", key: "km" | "duration_min" | "walk_min" | "steps", ph: string, decimal = false) => (
    <div>
      <Label className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</Label>
      <Input
        type="number"
        inputMode={decimal ? "decimal" : "numeric"}
        step={decimal ? "0.1" : "1"}
        placeholder={ph}
        value={value}
        onChange={(e) => onChange({ [key]: e.target.value === "" ? "" : Math.max(0, Number(e.target.value)) } as Partial<RunState>)}
        className="mt-1 h-10 rounded-xl bg-surface-elevated"
      />
    </div>
  );
  return (
    <div className={`surface-card rounded-2xl p-4 transition ${active ? "ring-1 ring-primary/50" : ""}`}>
      <button onClick={() => onChange({ selected: !active })} className="w-full flex items-center gap-3 text-left">
        <div className="text-3xl">🏃‍♀️</div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-sm">Correr</p>
          <p className="text-[11px] text-muted-foreground">Km, tiempo, ritmo y si has alternado con andar</p>
        </div>
        <div className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 transition ${active ? "bg-primary text-primary-foreground" : "bg-surface-elevated text-muted-foreground border border-border"}`}>
          {active && <Check className="h-4 w-4" />}
        </div>
      </button>
      {active && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-1.5">
            {(["run", "run-walk"] as RunMode[]).map((m) => (
              <button
                key={m}
                onClick={() => onChange({ mode: m })}
                className={`h-10 rounded-xl text-xs font-semibold transition ${run.mode === m ? "bg-primary text-primary-foreground" : "bg-surface-elevated text-muted-foreground border border-border"}`}
              >
                {m === "run" ? "Solo correr" : "Correr + andar"}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {field("Km totales", run.km, "km", "5", true)}
            {field("Tiempo total (min)", run.duration_min, "duration_min", "30")}
          </div>
          {run.mode === "run-walk" && field("Minutos andando", run.walk_min, "walk_min", "10")}
          {field("Pasos del reloj en el ejercicio", run.steps, "steps", "5000")}
          <p className="text-[11px] text-muted-foreground -mt-1">Se restarán de tus pasos del día para no contarlos dos veces.</p>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Ritmo" value={formatPace(km, dur)} />
            <Stat label="Velocidad" value={km && dur ? `${(km / (dur / 60)).toFixed(1)} km/h` : "—"} />
            <Stat label="Intensidad" value={paceIntensity(km, dur)} />
          </div>
          <div>
            <Label className="text-[10px] uppercase tracking-widest text-muted-foreground">Kcal del reloj (opcional)</Label>
            <Input
              type="number"
              inputMode="numeric"
              placeholder={auto ? `Calculado: ${auto}` : "Si lo dejas vacío se calcula"}
              value={run.kcal_manual}
              onChange={(e) => onChange({ kcal_manual: e.target.value === "" ? "" : Math.max(0, Number(e.target.value)) })}
              className="mt-1 h-10 rounded-xl bg-surface-elevated"
            />
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-muted-foreground">{num(run.kcal_manual) > 0 ? "Kcal (las tuyas)" : "Kcal estimadas"}</span>
            <span className="text-sm font-numeric">
              <span className="text-primary font-bold">{kcal}</span> <span className="text-muted-foreground">kcal</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

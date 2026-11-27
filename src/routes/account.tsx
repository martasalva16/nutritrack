import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useActiveProfile } from "@/lib/active-profile";
import { computeTargets, macrosForKcal, METABOLISM_OPTIONS, type Activity, type Goal, type Sex } from "@/lib/nutrition";
import { computeBMR } from "@/lib/energy";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export const Route = createFileRoute("/account")({
  head: () => ({ meta: [{ title: "Mi perfil — NutriTrack" }] }),
  component: AccountPage,
});

type FormState = {
  weight: number;
  height: number;
  age: number;
  sex: Sex;
  activity: Activity;
  goal: Goal;
  condition: string;
  metabolism_pct: number;
  protein_per_kg: number;
  fat_pct: number;
};

function AccountPage() {
  const { activeProfile, activeProfileId } = useActiveProfile();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rowId, setRowId] = useState<string | null>(null);
  // Objetivo de kcal por tipo de día (vacío = usar el cálculo automático).
  const [weekdayKcal, setWeekdayKcal] = useState("");
  const [weekendKcal, setWeekendKcal] = useState("");
  const [overrideRows, setOverrideRows] = useState<Record<number, { steps_goal: number; workout_kcal_goal: number }>>({});
  const [data, setData] = useState<FormState>({
    weight: 70,
    height: 175,
    age: 28,
    sex: "male",
    activity: "medium",
    goal: "maintain",
    condition: "",
    metabolism_pct: 0,
    protein_per_kg: 2,
    fat_pct: 25,
  });

  useEffect(() => {
    if (!activeProfileId) return;
    (async () => {
      setLoading(true);
      const { data: row } = await supabase
        .from("profiles")
        .select("id, weight, height, age, sex, activity_level, goal, condition, metabolism_pct, protein_per_kg, fat_pct")
        .eq("profile_id", activeProfileId)
        .maybeSingle();
      if (row) {
        setRowId(row.id);
        setData({
          weight: Number(row.weight) || 70,
          height: Number(row.height) || 175,
          age: row.age ?? 28,
          sex: (row.sex as Sex) || "male",
          activity: (row.activity_level as Activity) || "medium",
          goal: (row.goal as Goal) || "maintain",
          condition: row.condition || "",
          metabolism_pct: Number(row.metabolism_pct) || 0,
          protein_per_kg: Number(row.protein_per_kg) || 2,
          fat_pct: Number(row.fat_pct) || 25,
        });
      }
      const { data: ov } = await supabase
        .from("daily_targets_override")
        .select("weekday, kcal_target, steps_goal, workout_kcal_goal")
        .eq("profile_id", activeProfileId);
      const rows = (ov ?? []) as Array<{ weekday: number; kcal_target: number; steps_goal: number; workout_kcal_goal: number }>;
      const byDay: Record<number, { steps_goal: number; workout_kcal_goal: number }> = {};
      for (const r of rows) byDay[r.weekday] = { steps_goal: r.steps_goal, workout_kcal_goal: r.workout_kcal_goal };
      setOverrideRows(byDay);
      const wd = rows.find((r) => r.weekday === 1);
      const we = rows.find((r) => r.weekday === 6) ?? rows.find((r) => r.weekday === 0);
      setWeekdayKcal(wd ? String(wd.kcal_target) : "");
      setWeekendKcal(we ? String(we.kcal_target) : "");
      setLoading(false);
    })();
  }, [activeProfileId]);

  const targets = computeTargets(data);
  const lowCarbs = [weekdayKcal, weekendKcal].some((raw) => {
    const k = Math.round(Number(raw) || 0);
    return k > 0 && macrosForKcal(k, data.weight, data.protein_per_kg, data.fat_pct).carbs < 80;
  }) || ([weekdayKcal, weekendKcal].some((r) => !(Number(r) > 0)) && targets.carbs < 80);

  const save = async () => {
    if (!rowId) return;
    setSaving(true);
    const { error } = await supabase
      .from("profiles")
      .update({
        weight: data.weight,
        height: data.height,
        age: data.age,
        sex: data.sex,
        activity_level: data.activity,
        goal: data.goal,
        condition: data.condition || null,
        metabolism_pct: data.metabolism_pct,
        protein_per_kg: data.protein_per_kg,
        fat_pct: data.fat_pct,
        kcal_target: targets.kcal,
        protein_target: targets.protein,
        carbs_target: targets.carbs,
        fat_target: targets.fat,
      })
      .eq("id", rowId);
    if (error) {
      setSaving(false);
      toast.error(error.message);
      return;
    }

    // Objetivos por día de la semana (0=domingo … 6=sábado).
    const applyKcal = async (days: number[], raw: string) => {
      const kcal = Math.round(Number(raw) || 0);
      if (kcal <= 0) {
        for (const d of days) await supabase.from("daily_targets_override").delete().eq("profile_id", activeProfileId).eq("weekday", d);
        return;
      }
      const m = macrosForKcal(kcal, data.weight, data.protein_per_kg, data.fat_pct);
      await supabase.from("daily_targets_override").upsert(
        days.map((d) => ({
          profile_id: activeProfileId,
          weekday: d,
          kcal_target: kcal,
          protein_target: m.protein,
          carbs_target: m.carbs,
          fat_target: m.fat,
          steps_goal: overrideRows[d]?.steps_goal ?? 10000,
          workout_kcal_goal: overrideRows[d]?.workout_kcal_goal ?? 200,
        })),
        { onConflict: "profile_id,weekday" },
      );
    };
    await applyKcal([1, 2, 3, 4, 5], weekdayKcal);
    await applyKcal([0, 6], weekendKcal);
    setSaving(false);

    const wd = Math.round(Number(weekdayKcal) || 0), we = Math.round(Number(weekendKcal) || 0);
    toast.success(wd || we ? `Guardado · entre semana ${wd || targets.kcal} · fin de semana ${we || targets.kcal} kcal` : `Datos actualizados · ${targets.kcal} kcal/día`);
    navigate({ to: "/" });
  };

  return (
    <div className="min-h-screen pb-32">
      <header className="px-5 pt-8 pb-4 flex items-center gap-3">
        <Link to="/" className="h-10 w-10 rounded-full surface-card flex items-center justify-center">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <p className="text-xs uppercase tracking-widest text-muted-foreground">Cuenta</p>
          <h1 className="text-xl font-bold">Mi perfil {activeProfile ? `· ${activeProfile.display_name}` : ""}</h1>
        </div>
      </header>

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      ) : (
        <div className="px-5 space-y-5">
          <div className="surface-card rounded-2xl p-4">
            <p className="text-xs uppercase tracking-widest text-muted-foreground mb-3">Datos básicos</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Peso (kg)">
                <Input type="number" value={data.weight}
                  onChange={(e) => setData({ ...data, weight: +e.target.value })}
                  className="h-12 bg-input font-numeric text-lg" />
              </Field>
              <Field label="Altura (cm)">
                <Input type="number" value={data.height}
                  onChange={(e) => setData({ ...data, height: +e.target.value })}
                  className="h-12 bg-input font-numeric text-lg" />
              </Field>
              <Field label="Edad">
                <Input type="number" value={data.age}
                  onChange={(e) => setData({ ...data, age: +e.target.value })}
                  className="h-12 bg-input font-numeric text-lg" />
              </Field>
              <Field label="Sexo">
                <div className="grid grid-cols-2 gap-2">
                  <Choice active={data.sex === "male"} onClick={() => setData({ ...data, sex: "male" })}>♂</Choice>
                  <Choice active={data.sex === "female"} onClick={() => setData({ ...data, sex: "female" })}>♀</Choice>
                </div>
              </Field>
            </div>
            <div className="mt-3">
              <Field label="Condición / notas">
                <Input value={data.condition}
                  onChange={(e) => setData({ ...data, condition: e.target.value })}
                  placeholder="Ej. diabetes, deportista..."
                  className="h-12 bg-input" />
              </Field>
            </div>
          </div>

          <div className="surface-card rounded-2xl p-4">
            <p className="text-xs uppercase tracking-widest text-muted-foreground mb-3">Metabolismo / Tiroides</p>
            <p className="text-xs text-muted-foreground mb-3">
              Si tu tiroides frena tu metabolismo (ej. hipotiroidismo), se reduce tu TMB y con ella todo el gasto
              calculado.
            </p>
            <div className="space-y-2">
              {METABOLISM_OPTIONS.map((o) => {
                const active = data.metabolism_pct === o.v;
                return (
                  <button key={o.v} onClick={() => setData({ ...data, metabolism_pct: o.v })}
                    className={`w-full rounded-xl p-3 text-left border-2 transition ${active ? "!border-primary bg-primary/10" : "border-transparent bg-surface-elevated"}`}>
                    <div className="font-semibold">{o.label}</div>
                    <div className="text-xs text-muted-foreground">{o.desc}</div>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground mt-3">
              Tu TMB ajustada: <span className="font-semibold font-numeric">
                {computeBMR({ weight: data.weight, height: data.height, age: data.age, sex: data.sex, metabolism_pct: data.metabolism_pct })} kcal
              </span>
            </p>
          </div>

          <div className="surface-card rounded-2xl p-4">
            <p className="text-xs uppercase tracking-widest text-muted-foreground mb-3">Nivel de actividad</p>
            <div className="space-y-2">
              {([
                { v: "low", label: "Bajo", desc: "Oficina, poco ejercicio" },
                { v: "medium", label: "Medio", desc: "Ejercicio 3-4x/semana" },
                { v: "high", label: "Alto", desc: "Atleta o entreno diario" },
              ] as const).map((o) => {
                const active = data.activity === o.v;
                return (
                  <button key={o.v} onClick={() => setData({ ...data, activity: o.v })}
                    className={`w-full rounded-xl p-3 text-left border-2 transition ${active ? "!border-primary bg-primary/10" : "border-transparent bg-surface-elevated"}`}>
                    <div className="font-semibold">{o.label}</div>
                    <div className="text-xs text-muted-foreground">{o.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="surface-card rounded-2xl p-4">
            <p className="text-xs uppercase tracking-widest text-muted-foreground mb-3">Objetivo</p>
            <div className="space-y-2">
              {([
                { v: "cut", label: "Definir", desc: "Perder grasa", emoji: "🔥" },
                { v: "maintain", label: "Mantener", desc: "Estable", emoji: "⚖️" },
                { v: "bulk", label: "Aumentar", desc: "Ganar masa", emoji: "💪" },
              ] as const).map((o) => {
                const active = data.goal === o.v;
                return (
                  <button key={o.v} onClick={() => setData({ ...data, goal: o.v })}
                    className={`w-full rounded-xl p-3 text-left border-2 transition flex items-center gap-3 ${active ? "!border-primary bg-primary/10" : "border-transparent bg-surface-elevated"}`}>
                    <span className="text-2xl">{o.emoji}</span>
                    <div className="flex-1">
                      <div className="font-semibold">{o.label}</div>
                      <div className="text-xs text-muted-foreground">{o.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="surface-card rounded-2xl p-4">
            <p className="text-xs uppercase tracking-widest text-muted-foreground mb-2">Calorías objetivo por día</p>
            <p className="text-xs text-muted-foreground mb-3">
              Fija tus kcal para entre semana y para el fin de semana. Si lo dejas vacío, se usa el cálculo automático de abajo.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Lunes a viernes">
                <Input type="number" inputMode="numeric" value={weekdayKcal} placeholder={String(targets.kcal)}
                  onChange={(e) => setWeekdayKcal(e.target.value)} className="h-12 bg-input font-numeric text-lg" />
              </Field>
              <Field label="Sábado y domingo">
                <Input type="number" inputMode="numeric" value={weekendKcal} placeholder={String(targets.kcal)}
                  onChange={(e) => setWeekendKcal(e.target.value)} className="h-12 bg-input font-numeric text-lg" />
              </Field>
            </div>
            <p className="text-[11px] text-muted-foreground mt-2">Las macros se reajustan solas a esas kcal (proteína 2 g/kg, grasa 25%).</p>
          </div>

          <div className="surface-card rounded-2xl p-4">
            <p className="text-xs uppercase tracking-widest text-muted-foreground mb-3">Macros que te tocan</p>
            {([
              { label: "Lunes a viernes", raw: weekdayKcal },
              { label: "Sábado y domingo", raw: weekendKcal },
            ] as const).map((d) => {
              const custom = Math.round(Number(d.raw) || 0);
              const m = custom > 0 ? macrosForKcal(custom, data.weight, data.protein_per_kg, data.fat_pct) : targets;
              return (
                <div key={d.label} className="mb-3 last:mb-0">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm font-semibold">{d.label}</span>
                    <span className="text-[11px] text-muted-foreground">{custom > 0 ? "tu objetivo" : "cálculo automático"}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <Stat label="kcal" value={m.kcal} />
                    <Stat label="Proteína" value={`${m.protein}g`} />
                    <Stat label="Carbs" value={`${m.carbs}g`} />
                    <Stat label="Grasa" value={`${m.fat}g`} />
                  </div>
                </div>
              );
            })}
            <div className="mt-4 pt-3 border-t border-border">
              <p className="text-xs uppercase tracking-widest text-muted-foreground mb-3">Ajustar reparto</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Proteína (g por kg)">
                  <Input type="number" inputMode="decimal" step="0.1" min="0.8" max="3" value={data.protein_per_kg}
                    onChange={(e) => setData({ ...data, protein_per_kg: +e.target.value })}
                    className="h-12 bg-input font-numeric text-lg" />
                </Field>
                <Field label="Grasa (% de kcal)">
                  <Input type="number" inputMode="numeric" step="1" min="15" max="45" value={data.fat_pct}
                    onChange={(e) => setData({ ...data, fat_pct: +e.target.value })}
                    className="h-12 bg-input font-numeric text-lg" />
                </Field>
              </div>
              <p className="text-[11px] text-muted-foreground mt-2">
                Con tu peso ({data.weight} kg): {Math.round(data.weight * (data.protein_per_kg || 2))} g de proteína al día. Los carbohidratos son lo que queda de las kcal.
              </p>
              {lowCarbs && (
                <p className="text-[11px] text-amber-400 mt-2">
                  Con este reparto quedan pocos carbohidratos (menos de 80 g) en algún grupo de días. Baja la proteína o la grasa si quieres más.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <footer className="fixed bottom-0 left-0 right-0 p-5 bg-gradient-to-t from-background via-background to-transparent pointer-events-none">
        <div className="max-w-md mx-auto pointer-events-auto">
          <Button onClick={save} disabled={saving || loading}
            className="w-full h-13 bg-primary text-primary-foreground rounded-xl font-semibold glow-primary gap-2">
            <Save className="h-4 w-4" /> {saving ? "Guardando..." : "Guardar cambios"}
          </Button>
        </div>
      </footer>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Label className="text-xs uppercase tracking-wider text-muted-foreground">{label}</Label>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

function Choice({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className={`h-12 rounded-xl border text-2xl transition ${active ? "bg-primary text-primary-foreground border-primary" : "bg-input border-border"}`}>
      {children}
    </button>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-surface-elevated py-2">
      <div className="text-base font-bold font-numeric">{value}</div>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
    </div>
  );
}

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useActiveProfile } from "@/lib/active-profile";
import { computeTargets, METABOLISM_OPTIONS, type Activity, type Goal, type Sex } from "@/lib/nutrition";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export const Route = createFileRoute("/onboarding")({
  head: () => ({ meta: [{ title: "Configurar perfil — NutriTrack" }] }),
  component: Onboarding,
});

const STEPS = ["básico", "actividad", "objetivo"] as const;

function Onboarding() {
  const { user } = useAuth();
  const { activeProfileId, activeProfile } = useActiveProfile();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [data, setData] = useState({
    weight: 70,
    height: 175,
    age: 28,
    sex: "male" as Sex,
    activity: "medium" as Activity,
    goal: "maintain" as Goal,
    condition: "",
    metabolism_pct: 0,
  });
  const [saving, setSaving] = useState(false);

  const next = () => setStep((s) => Math.min(s + 1, STEPS.length - 1));
  const back = () => setStep((s) => Math.max(s - 1, 0));

  const finish = async () => {
    if (!user || !activeProfileId) return;
    setSaving(true);
    const targets = computeTargets(data);
    // Comprobar si ya existe la fila profile para este profile_id
    const { data: existing } = await supabase
      .from("profiles")
      .select("id")
      .eq("profile_id", activeProfileId)
      .maybeSingle();

    const payload = {
      weight: data.weight,
      height: data.height,
      age: data.age,
      sex: data.sex,
      activity_level: data.activity,
      goal: data.goal,
      condition: data.condition || null,
      metabolism_pct: data.metabolism_pct,
      kcal_target: targets.kcal,
      protein_target: targets.protein,
      carbs_target: targets.carbs,
      fat_target: targets.fat,
      onboarded: true,
    };

    let error;
    if (existing) {
      ({ error } = await supabase.from("profiles").update(payload).eq("id", existing.id));
    } else {
      ({ error } = await supabase.from("profiles").insert({
        id: crypto.randomUUID(),
        profile_id: activeProfileId,
        display_name: activeProfile?.display_name ?? null,
        ...payload,
      }));
    }
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`Tu objetivo: ${targets.kcal} kcal/día`);
    navigate({ to: "/" });
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="px-5 pt-8 pb-4">
        <div className="flex items-center gap-2">
          {STEPS.map((_, i) => (
            <div
              key={i}
              className={`h-1 flex-1 rounded-full transition-all ${
                i <= step ? "bg-primary" : "bg-muted"
              }`}
            />
          ))}
        </div>
        <p className="mt-3 text-xs uppercase tracking-widest text-muted-foreground">
          paso {step + 1} de {STEPS.length}
        </p>
      </header>

      <div className="flex-1 px-5 pb-32">
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.25 }}
          >
            {step === 0 && <BasicStep data={data} setData={setData} />}
            {step === 1 && <ActivityStep data={data} setData={setData} />}
            {step === 2 && <GoalStep data={data} setData={setData} />}
          </motion.div>
        </AnimatePresence>
      </div>

      <footer className="fixed bottom-0 left-0 right-0 p-5 bg-gradient-to-t from-background via-background to-transparent pointer-events-none">
        <div className="flex gap-3 max-w-md mx-auto pointer-events-auto">
          {step > 0 && (
            <Button onClick={back} variant="outline" className="flex-1 h-13 rounded-xl">
              Atrás
            </Button>
          )}
          {step < STEPS.length - 1 ? (
            <Button onClick={next} className="flex-1 h-13 bg-primary text-primary-foreground rounded-xl font-semibold glow-primary">
              Siguiente
            </Button>
          ) : (
            <Button onClick={finish} disabled={saving} className="flex-1 h-13 bg-primary text-primary-foreground rounded-xl font-semibold glow-primary">
              {saving ? "Guardando..." : "Empezar"}
            </Button>
          )}
        </div>
      </footer>
    </div>
  );
}

type Data = {
  weight: number; height: number; age: number; sex: Sex;
  activity: Activity; goal: Goal; condition: string; metabolism_pct: number;
};
type StepProps = { data: Data; setData: React.Dispatch<React.SetStateAction<Data>> };

function BasicStep({ data, setData }: StepProps) {
  return (
    <div>
      <h2 className="text-3xl font-bold mb-1">Cuéntanos sobre ti</h2>
      <p className="text-muted-foreground mb-7">Calcularemos tus calorías objetivo.</p>

      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Peso (kg)">
            <Input type="number" value={data.weight} onChange={(e) => setData({ ...data, weight: +e.target.value })} className="h-12 bg-input font-numeric text-lg" />
          </Field>
          <Field label="Altura (cm)">
            <Input type="number" value={data.height} onChange={(e) => setData({ ...data, height: +e.target.value })} className="h-12 bg-input font-numeric text-lg" />
          </Field>
          <Field label="Edad">
            <Input type="number" value={data.age} onChange={(e) => setData({ ...data, age: +e.target.value })} className="h-12 bg-input font-numeric text-lg" />
          </Field>
          <Field label="Sexo">
            <div className="grid grid-cols-2 gap-2">
              <Choice active={data.sex === "male"} onClick={() => setData({ ...data, sex: "male" })}>♂</Choice>
              <Choice active={data.sex === "female"} onClick={() => setData({ ...data, sex: "female" })}>♀</Choice>
            </div>
          </Field>
        </div>
        <Field label="Condición / notas (opcional)">
          <Input value={data.condition} onChange={(e) => setData({ ...data, condition: e.target.value })} placeholder="Ej. diabetes, deportista..." className="h-12 bg-input" />
        </Field>
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground mb-2">Metabolismo / Tiroides</p>
          <p className="text-xs text-muted-foreground mb-2">Si tu tiroides frena tu metabolismo, ajusta aquí cuánto.</p>
          <div className="space-y-2">
            {METABOLISM_OPTIONS.map((o) => {
              const active = data.metabolism_pct === o.v;
              return (
                <button key={o.v} type="button" onClick={() => setData({ ...data, metabolism_pct: o.v })}
                  className={`w-full rounded-xl p-3 text-left border-2 transition ${active ? "!border-primary bg-primary/10" : "border-transparent bg-surface-elevated"}`}>
                  <div className="font-semibold">{o.label}</div>
                  <div className="text-xs text-muted-foreground">{o.desc}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function ActivityStep({ data, setData }: StepProps) {
  const opts: { v: Activity; label: string; desc: string }[] = [
    { v: "low", label: "Bajo", desc: "Trabajo de oficina, poco ejercicio" },
    { v: "medium", label: "Medio", desc: "Ejercicio 3-4x/semana" },
    { v: "high", label: "Alto", desc: "Atleta o entrenamiento diario" },
  ];
  return (
    <div>
      <h2 className="text-3xl font-bold mb-1">Tu nivel de actividad</h2>
      <p className="text-muted-foreground mb-7">¿Cómo de activo eres en tu día a día?</p>
      <div className="space-y-3">
        {opts.map((o) => {
          const active = data.activity === o.v;
          return (
            <button
              key={o.v}
              onClick={() => setData({ ...data, activity: o.v })}
              className={`w-full surface-card rounded-2xl p-5 text-left transition border-2 ${
                active ? "!border-primary glow-primary bg-primary/10" : "border-transparent"
              }`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-lg">{o.label}</div>
                  <div className="text-sm text-muted-foreground mt-1">{o.desc}</div>
                </div>
                {active && <div className="h-6 w-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-sm font-bold">✓</div>}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function GoalStep({ data, setData }: StepProps) {
  const opts: { v: Goal; label: string; desc: string; emoji: string }[] = [
    { v: "cut", label: "Definir", desc: "Perder grasa, mantener músculo", emoji: "🔥" },
    { v: "maintain", label: "Mantener", desc: "Estable, salud y energía", emoji: "⚖️" },
    { v: "bulk", label: "Aumentar", desc: "Ganar masa muscular", emoji: "💪" },
  ];
  return (
    <div>
      <h2 className="text-3xl font-bold mb-1">¿Cuál es tu objetivo?</h2>
      <p className="text-muted-foreground mb-7">Ajustaremos las calorías acordemente.</p>
      <div className="space-y-3">
        {opts.map((o) => {
          const active = data.goal === o.v;
          return (
            <button
              key={o.v}
              onClick={() => setData({ ...data, goal: o.v })}
              className={`w-full surface-card rounded-2xl p-5 text-left transition flex items-center gap-4 border-2 ${
                active ? "!border-primary glow-primary bg-primary/10" : "border-transparent"
              }`}
            >
              <div className="text-3xl">{o.emoji}</div>
              <div className="flex-1">
                <div className="font-semibold text-lg">{o.label}</div>
                <div className="text-sm text-muted-foreground mt-0.5">{o.desc}</div>
              </div>
              {active && <div className="h-6 w-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-sm font-bold">✓</div>}
            </button>
          );
        })}
      </div>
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
    <button
      type="button"
      onClick={onClick}
      className={`h-12 rounded-xl border text-2xl transition ${
        active ? "bg-primary text-primary-foreground border-primary" : "bg-input border-border"
      }`}
    >
      {children}
    </button>
  );
}

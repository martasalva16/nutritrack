import { motion } from "framer-motion";
import { Flame, Activity, Footprints, Dumbbell, Utensils, ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import type { EnergyBreakdown } from "@/lib/energy";

/**
 * Tarjeta transparente de gasto energético del día.
 * Muestra desglose: TMB + Actividad diaria + Pasos + Entrenamientos + TEF = Total.
 * Y el DÉFICIT REAL = Total gastado − Ingeridas (nunca depende del objetivo).
 */
export function EnergyBreakdownCard({
  breakdown,
  includeTEF = true,
}: {
  breakdown: EnergyBreakdown;
  includeTEF?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { bmr, neat, steps, workouts, tef, total, intake, deficit } = breakdown;
  const isDeficit = deficit >= 0;

  return (
    <div className="surface-card rounded-3xl p-5">
      <div className="flex items-center gap-2 mb-4">
        <Flame className="h-4 w-4 text-primary" />
        <h3 className="font-semibold text-sm">Gasto energético de hoy</h3>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <BreakdownRow icon={<Activity className="h-3.5 w-3.5" />} label="TMB" value={bmr} />
        <BreakdownRow icon={<Activity className="h-3.5 w-3.5" />} label="Actividad diaria" value={neat} />
        <BreakdownRow icon={<Footprints className="h-3.5 w-3.5" />} label="Pasos" value={steps} />
        <BreakdownRow icon={<Dumbbell className="h-3.5 w-3.5" />} label="Entrenamientos" value={workouts} />
        {includeTEF && (
          <BreakdownRow icon={<Utensils className="h-3.5 w-3.5" />} label="Termogénesis" value={tef} />
        )}
      </div>

      <div className="mt-4 pt-4 border-t border-border/50 flex items-center justify-between">
        <span className="text-xs uppercase tracking-widest text-muted-foreground">Total gastado</span>
        <span className="font-numeric text-2xl font-bold">
          {total.toLocaleString("es-ES")} <span className="text-xs text-muted-foreground">kcal</span>
        </span>
      </div>

      {/* Resultado — déficit real */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className={`mt-4 rounded-2xl p-4 ${isDeficit ? "bg-success/10 border border-success/30" : "bg-warning/10 border border-warning/30"}`}
      >
        <div className="flex items-baseline justify-between">
          <span className="text-xs uppercase tracking-widest text-muted-foreground">
            {isDeficit ? "Déficit real" : "Superávit"}
          </span>
          <span className={`font-numeric text-3xl font-bold ${isDeficit ? "text-success" : "text-warning"}`}>
            {isDeficit ? "−" : "+"}
            {Math.abs(deficit).toLocaleString("es-ES")}
            <span className="text-xs text-muted-foreground"> kcal</span>
          </span>
        </div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="mt-2 text-[11px] text-muted-foreground flex items-center gap-1 hover:text-foreground transition"
        >
          {open ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          ¿Cómo se calcula?
        </button>
        {open && (
          <div className="mt-2 text-[11px] font-numeric text-muted-foreground space-y-0.5">
            <div>{total.toLocaleString("es-ES")} kcal gastadas</div>
            <div>− {intake.toLocaleString("es-ES")} kcal ingeridas</div>
            <div className="text-foreground pt-1 border-t border-border/40">
              = {isDeficit ? "" : "+"}{(total - intake).toLocaleString("es-ES")} kcal
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}

function BreakdownRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="flex items-center justify-between rounded-xl bg-surface-elevated px-3 py-2">
      <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        {icon}
        {label}
      </span>
      <span className="font-numeric text-sm font-semibold">
        {value.toLocaleString("es-ES")}
      </span>
    </div>
  );
}

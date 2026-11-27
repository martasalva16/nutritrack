import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useActiveProfile } from "@/lib/active-profile";
import { format, parseISO, startOfWeek, endOfWeek } from "date-fns";
import { es } from "date-fns/locale";
import { ArrowLeft, ChevronRight, TrendingDown } from "lucide-react";
import { BottomNav } from "@/components/BottomNav";
import { fetchDailyTargetMap, weekdayOf, type DailyTarget } from "@/lib/daily-targets";
import {
  computeEnergyBreakdown,
  computeCalibration,
  applyCalibrationToBreakdown,
  type EnergyBreakdown,
  type EnergyProfile,
  type WeightPoint,
  type CalibrationResult,
} from "@/lib/energy";
import { WeightDeficitChart } from "@/components/WeightDeficitChart";
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
  ReferenceLine,
} from "recharts";

export const Route = createFileRoute("/history")({
  head: () => ({ meta: [{ title: "Historial — NutriTrack" }] }),
  component: History,
});

interface DailyRow {
  log_date: string;
  total_kcal: number;
  total_protein: number;
  total_carbs: number;
  total_fat: number;
  meals_count: number;
  kcal_target: number | null;
  deficit_or_surplus: number | null;
  burned_kcal: number | null;
  net_kcal: number | null;
  steps?: number;
  /** Desglose energético calculado con src/lib/energy.ts (ya calibrado). */
  energy?: EnergyBreakdown;
}

/** Misma ventana de calibración que la home (WeightProgressCard). */
const CAL_WINDOW_DAYS = 14;

function History() {
  const { user } = useAuth();
  const { activeProfileId, activeProfile } = useActiveProfile();
  const [rows, setRows] = useState<DailyRow[]>([]);
  const [goal, setGoal] = useState<string | null>(null);
  const [targetMap, setTargetMap] = useState<Map<number, DailyTarget>>(new Map());
  const [weights, setWeights] = useState<WeightPoint[]>([]);
  const [calibration, setCalibration] = useState<CalibrationResult | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user || !activeProfileId) return;
    setLoading(true);
    Promise.all([
      supabase
        .from("daily_logs")
        .select("log_date, total_kcal, total_protein, total_carbs, total_fat, meals_count, kcal_target, deficit_or_surplus, burned_kcal, net_kcal")
        .eq("profile_id", activeProfileId)
        .order("log_date", { ascending: false })
        .limit(120),
      supabase
        .from("profiles")
        .select("goal, weight, height, age, sex, metabolism_pct")
        .eq("profile_id", activeProfileId)
        .maybeSingle(),
      fetchDailyTargetMap(activeProfileId),
      supabase
        .from("daily_activity")
        .select("log_date, steps, steps_kcal, workouts_kcal")
        .eq("profile_id", activeProfileId)
        .order("log_date", { ascending: false })
        .limit(120),
      supabase
        .from("weight_entries")
        .select("log_date, weight_kg")
        .eq("profile_id", activeProfileId)
        .order("log_date", { ascending: true }),
    ]).then(([logsRes, profRes, tMap, actRes, wRes]) => {
      type ActRow = { log_date: string; steps: number | null; steps_kcal: number | null; workouts_kcal: number | null };
      const actMap = new Map<string, ActRow>();
      for (const a of (actRes.data ?? []) as ActRow[]) actMap.set(a.log_date, a);

      const p = profRes.data as EnergyProfile & { goal: string | null } | null;

      const logs = ((logsRes.data as DailyRow[]) ?? []);

      // Déficit teórico acumulado de los últimos 14 días → factor de calibración.
      const sortedAsc = [...logs].sort((a, b) => a.log_date.localeCompare(b.log_date));
      const windowLogs = sortedAsc.slice(-CAL_WINDOW_DAYS);
      // Actividad del día: si existe fila en daily_activity usamos sus columnas
      // (steps_kcal + workouts_kcal). Si NO existe, burned_kcal es el total
      // quemado y se asigna a "entrenos" para no duplicar los pasos.
      const activityOf = (r: DailyRow) => {
        const a = actMap.get(r.log_date);
        if (a) {
          return {
            steps_kcal: Number(a.steps_kcal) || 0,
            workouts_kcal: Number(a.workouts_kcal) || 0,
          };
        }
        return { steps_kcal: 0, workouts_kcal: Number(r.burned_kcal) || 0 };
      };
      const rawBreakdown = (r: DailyRow): EnergyBreakdown =>
        computeEnergyBreakdown({
          profile: (p ?? { weight: null, height: null, age: null, sex: null }) as EnergyProfile,
          intake: {
            kcal: Number(r.total_kcal) || 0,
            protein: Number(r.total_protein) || 0,
            carbs: Number(r.total_carbs) || 0,
            fat: Number(r.total_fat) || 0,
          },
          activity: activityOf(r),
        });

      // Mismo criterio que la home (WeightProgressCard): déficit acumulado sin
      // TEF, ventana de 14 días y peso ancla anterior a la ventana.
      const accumulated = windowLogs.reduce(
        (s, r) =>
          s +
          computeEnergyBreakdown({
            profile: (p ?? { weight: null, height: null, age: null, sex: null }) as EnergyProfile,
            intake: { kcal: Number(r.total_kcal) || 0, protein: 0, carbs: 0, fat: 0 },
            activity: activityOf(r),
            includeTEF: false,
          }).deficit,
        0,
      );
      const wPoints: WeightPoint[] = ((wRes.data ?? []) as Array<{ log_date: string; weight_kg: number }>).map((w) => ({
        date: w.log_date,
        weight_kg: Number(w.weight_kg),
      }));
      const windowStart = windowLogs[0]?.log_date ?? "";
      const inWindow = wPoints.filter((w) => w.date >= windowStart);
      const anchor = wPoints.filter((w) => w.date < windowStart).slice(-1);
      const cal = computeCalibration({
        weights: [...anchor, ...inWindow],
        accumulatedDeficitKcal: accumulated,
        daysInRange: CAL_WINDOW_DAYS,
      });

      const enriched = logs.map((r) => ({
        ...r,
        steps: Number(actMap.get(r.log_date)?.steps) || 0,
        energy: applyCalibrationToBreakdown(rawBreakdown(r), cal.factor),
      }));

      setRows(enriched);
      setWeights(wPoints);
      setCalibration(cal);
      setGoal((p?.goal as string) ?? null);
      setTargetMap(tMap);
      setLoading(false);
    });
  }, [user, activeProfileId]);

  // Resuelve el objetivo real de kcal de una fila (override por día de la semana si existe).
  const kcalTargetFor = (r: DailyRow): number => {
    const t = targetMap.get(weekdayOf(r.log_date));
    return t?.kcal_target ?? Number(r.kcal_target ?? 2000);
  };

  const showWeeklyDeficit = goal === "cut" && !!activeProfile?.is_premium;


  // Reescribe kcal_target de cada fila con el override por día de la semana (si existe).
  const rowsWithTarget: DailyRow[] = rows.map((r) => ({ ...r, kcal_target: kcalTargetFor(r) }));

  // Group by month
  const byMonth = rowsWithTarget.reduce<Record<string, DailyRow[]>>((acc, r) => {
    const key = r.log_date.slice(0, 7);
    (acc[key] ??= []).push(r);
    return acc;
  }, {});

  const monthlyAvg = (days: DailyRow[]) => {
    const sum = days.reduce((s, d) => s + (Number(d.net_kcal ?? d.total_kcal)), 0);
    return Math.round(sum / days.length);
  };

  return (
    <div className="min-h-screen pb-28">
      <header className="px-5 pt-8 pb-4 flex items-center gap-3">
        <Link to="/" className="h-10 w-10 rounded-full surface-card flex items-center justify-center">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="text-xl font-bold">Historial</h1>
      </header>

      <div className="px-5">
        {loading ? (
          <div className="flex justify-center py-10">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : rows.length === 0 ? (
          <div className="surface-card rounded-2xl p-8 text-center">
            <div className="text-4xl mb-2">📊</div>
            <p className="text-sm text-muted-foreground">Tu historial aparecerá aquí cuando registres comidas.</p>
          </div>
        ) : (
          Object.entries(byMonth).map(([month, days]) => (
            <section key={month} className="mb-7">
              <div className="flex items-baseline justify-between mb-3">
                <h2 className="text-sm uppercase tracking-widest text-muted-foreground">
                  {format(parseISO(`${month}-01`), "MMMM yyyy", { locale: es })}
                </h2>
                <p className="text-xs text-muted-foreground font-numeric">
                  promedio <span className="text-foreground font-semibold">{monthlyAvg(days)}</span> kcal
                </p>
              </div>
              {showWeeklyDeficit && <WeeklyDeficitSummary days={days} />}
              <MonthChart days={days} />
              <WeightDeficitChart
                weights={weights}
                deficits={[...days]
                  .sort((a, b) => a.log_date.localeCompare(b.log_date))
                  .map((d) => ({ date: d.log_date, deficit: d.energy?.deficit ?? 0 }))}
              />
              {calibration?.status === "ok" && (
                <p className="text-[10px] text-muted-foreground font-numeric px-1 -mt-1 mb-2">
                  Calibración activa ×{calibration.factor.toFixed(2)} · real {calibration.actualKgChange >= 0 ? "+" : ""}{calibration.actualKgChange.toFixed(2)} kg vs previsto {calibration.predictedKgChange >= 0 ? "+" : ""}{calibration.predictedKgChange.toFixed(2)} kg
                </p>
              )}
              <div className="space-y-2 mt-4">
                {days.map((d) => <DayRow key={d.log_date} day={d} />)}
              </div>
            </section>
          ))
        )}
      </div>

      <BottomNav active="history" />
    </div>
  );
}

function DayRow({ day }: { day: DailyRow }) {
  const target = day.kcal_target ?? 2000;
  const consumed = Number(day.total_kcal) || 0;
  const e = day.energy;
  const expenditure = e?.total ?? 0;
  const dayDeficit = e?.deficit ?? expenditure - consumed;
  const pct = Math.min(100, Math.max(0, (consumed / target) * 100));
  return (
    <Link to="/day/$date" params={{ date: day.log_date }} className="block">
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        className="surface-card rounded-2xl p-4 flex items-center gap-4 hover:bg-accent/30 transition-colors"
      >
        <div className="text-center w-12">
          <p className="font-numeric text-2xl font-bold leading-none">{day.log_date.slice(8, 10)}</p>
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground mt-0.5">
            {format(parseISO(day.log_date), "EEE", { locale: es })}
          </p>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-2">
            <p className="font-numeric font-bold text-lg">{Math.round(consumed)}</p>
            <p className="text-xs text-muted-foreground">/ {target} kcal ingeridas</p>
          </div>
          <div className="mt-1.5 h-1.5 rounded-full bg-muted overflow-hidden">
            <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-[11px] text-muted-foreground mt-1.5 font-numeric">
            Gasto {Math.round(expenditure)} (TMB {Math.round(e?.bmr ?? 0)} + act {Math.round(e?.neat ?? 0)} + pasos {Math.round(e?.steps ?? 0)} + ejer {Math.round(e?.workouts ?? 0)} + TEF {Math.round(e?.tef ?? 0)}) ·
            <span className={dayDeficit >= 0 ? "text-success ml-1" : "text-warning ml-1"}>
              {dayDeficit >= 0 ? "−" : "+"}{Math.abs(Math.round(dayDeficit))} kcal
            </span>
          </p>
        </div>
        <ChevronRight className="h-4 w-4 text-muted-foreground" />
      </motion.div>
    </Link>
  );
}




function MonthChart({ days }: { days: DailyRow[] }) {
  const PROTEIN_MIN = 50;

  // Sort ascending by date for the chart
  const sorted = [...days].sort((a, b) => a.log_date.localeCompare(b.log_date));
  const target = Number(sorted.find((d) => d.kcal_target)?.kcal_target ?? 2000);
  const data = sorted.map((d) => {
    const protein = Number(d.total_protein) || 0;
    const ok = protein >= PROTEIN_MIN;
    const consumed = Math.round(Number(d.total_kcal) || 0);
    const burned = Math.round(Number(d.burned_kcal) || 0);
    const net = d.net_kcal != null ? Math.round(Number(d.net_kcal)) : consumed - burned;
    return {
      day: d.log_date.slice(8, 10),
      kcal: net,
      consumed,
      burned,
      target,
      protein: Math.round(protein),
      ok,
    };
  });

  const maxKcal = Math.max(target, ...data.map((d) => d.kcal), 0);
  const yMax = Math.ceil((maxKcal * 1.1) / 100) * 100;

  return (
    <div className="surface-card rounded-2xl p-3 mb-3">
      <div className="flex items-baseline justify-between px-1 pb-1">
        <span className="text-[10px] uppercase tracking-widest text-muted-foreground">kcal/día</span>
        <span className="text-[11px] font-numeric font-semibold text-primary">
          Objetivo {target} kcal
        </span>
      </div>
      <div className="h-48 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 12, right: 8, left: -8, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} opacity={0.3} />
            <XAxis
              dataKey="day"
              tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              domain={[0, yMax]}
              ticks={[0, Math.round(target / 2), target, yMax]}
              tickFormatter={(v) => (v === target ? `${v}★` : `${v}`)}
              tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
              axisLine={false}
              tickLine={false}
              width={44}
              label={{
                value: "kcal",
                angle: -90,
                position: "insideLeft",
                offset: 16,
                style: { fontSize: 10, fill: "var(--muted-foreground)" },
              }}
            />
            <Tooltip
              cursor={{ fill: "var(--accent)", opacity: 0.2 }}
              contentStyle={{
                background: "var(--popover)",
                border: "1px solid var(--border)",
                borderRadius: 12,
                fontSize: 12,
                color: "var(--foreground)",
              }}
              labelStyle={{ color: "var(--foreground)", fontWeight: 600 }}
              itemStyle={{ color: "var(--foreground)" }}
              formatter={(v: number, name: string) => {
                if (name === "kcal") return [`${v} kcal`, "Netas (consumo − gasto)"];
                if (name === "protein") return [`${v} g`, "Proteína"];
                return [v, name];
              }}
              labelFormatter={(l) => `Día ${l}`}
            />
            <Bar dataKey="kcal" radius={[6, 6, 0, 0]} maxBarSize={18}>
              {data.map((d, i) => (
                <Cell key={i} fill={d.ok ? "var(--success)" : "var(--destructive)"} />
              ))}
            </Bar>
            <ReferenceLine
              y={target}
              stroke="var(--primary)"
              strokeDasharray="4 4"
              strokeWidth={1.5}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="flex items-center gap-3 px-1 pt-2 text-[10px] text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full" style={{ background: "var(--success)" }} />
          Proteína ≥ {PROTEIN_MIN}g
        </span>
        <span className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full" style={{ background: "var(--destructive)" }} />
          Proteína &lt; {PROTEIN_MIN}g
        </span>
      </div>
    </div>
  );
}


function WeeklyDeficitSummary({ days }: { days: DailyRow[] }) {
  const WEEKLY_TARGET = 3500;
  // Déficit acumulado semanal:
  //   día = TMB + ejercicio + pasos − ingeridas
  // Gasto total (basal + deporte + pasos) menos lo consumido. Si un día comí por
  // encima del gasto total, resta del acumulado.
  const byWeek = new Map<string, DailyRow[]>();
  for (const d of days) {
    const date = parseISO(d.log_date);
    const wkStart = startOfWeek(date, { weekStartsOn: 1 });
    const key = format(wkStart, "yyyy-MM-dd");
    const arr = byWeek.get(key) ?? [];
    arr.push(d);
    byWeek.set(key, arr);
  }
  const weeks = Array.from(byWeek.entries())
    .map(([weekStart, ds]) => {
      const start = parseISO(weekStart);
      const end = endOfWeek(start, { weekStartsOn: 1 });
      const deficit = ds.reduce((s, d) => {
        // Déficit real del día = TDEE calibrado (TMB + actividad + pasos + ejercicio + TEF) − ingeridas.
        const dd = d.energy?.deficit ?? (Number(d.burned_kcal) || 0) - (Number(d.total_kcal) || 0);
        return s + dd;
      }, 0);
      return { weekStart, start, end, days: ds.length, deficit: Math.round(deficit) };
    })
    .sort((a, b) => b.weekStart.localeCompare(a.weekStart));

  return (
    <div className="surface-card rounded-2xl p-3 mb-3 space-y-2">
      <div className="flex items-center gap-2 px-1">
        <TrendingDown className="h-3.5 w-3.5 text-primary" />
        <span className="text-[10px] uppercase tracking-widest text-muted-foreground">
          Déficit semanal · objetivo {WEEKLY_TARGET} kcal
        </span>
      </div>
      <div className="space-y-2">
        {weeks.map((w) => {
          const pct = Math.min(100, Math.max(0, (w.deficit / WEEKLY_TARGET) * 100));
          const reached = w.deficit >= WEEKLY_TARGET;
          const dailyAvg = w.days > 0 ? Math.round(w.deficit / w.days) : 0;
          return (
            <div key={w.weekStart} className="px-1">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-muted-foreground">
                  {format(w.start, "d MMM", { locale: es })} – {format(w.end, "d MMM", { locale: es })}
                </span>
                <span className="text-xs font-numeric">
                  <span className={reached ? "text-success font-semibold" : "text-foreground font-semibold"}>
                    {w.deficit > 0 ? "−" : "+"}{Math.abs(w.deficit)}
                  </span>
                  <span className="text-muted-foreground"> / −{WEEKLY_TARGET} kcal</span>
                </span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${pct}%`,
                    background: reached ? "var(--success)" : "var(--primary)",
                  }}
                />
              </div>
              <p className="text-[10px] text-muted-foreground mt-0.5 font-numeric">
                {w.days} día{w.days === 1 ? "" : "s"} · media {dailyAvg > 0 ? "−" : "+"}{Math.abs(dailyAvg)} kcal/día (objetivo −500)
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

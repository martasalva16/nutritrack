import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import { Scale } from "lucide-react";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { predictFatChangeKg, type WeightPoint } from "@/lib/energy";

export interface DeficitPoint {
  date: string;   // YYYY-MM-DD
  deficit: number; // kcal (positivo = déficit)
}

/**
 * Fase 3 — Peso real vs déficit acumulado.
 * Barras: déficit diario (kcal). Línea gris: peso previsto según déficit acumulado
 * (partiendo del primer peso registrado). Línea sólida: peso real registrado.
 */
export function WeightDeficitChart({
  weights,
  deficits,
}: {
  weights: WeightPoint[];
  deficits: DeficitPoint[];
}) {
  const sortedD = [...deficits].sort((a, b) => a.date.localeCompare(b.date));
  const wMap = new Map(weights.map((w) => [w.date, Number(w.weight_kg)]));
  const firstWeight =
    [...weights].sort((a, b) => a.date.localeCompare(b.date))[0]?.weight_kg ?? null;

  let acc = 0;
  const data = sortedD.map((d) => {
    acc += d.deficit;
    const predicted =
      firstWeight != null ? firstWeight + predictFatChangeKg(acc) : null;
    return {
      day: d.date.slice(8, 10),
      date: d.date,
      deficit: Math.round(d.deficit),
      real: wMap.get(d.date) ?? null,
      predicted: predicted != null ? Number(predicted.toFixed(2)) : null,
    };
  });

  const hasWeights = weights.length > 0;
  const weightVals = data
    .flatMap((d) => [d.real, d.predicted])
    .filter((v): v is number => v != null);
  const wMin = weightVals.length ? Math.min(...weightVals) - 1 : 0;
  const wMax = weightVals.length ? Math.max(...weightVals) + 1 : 1;

  return (
    <div className="surface-card rounded-2xl p-3 mb-3">
      <div className="flex items-center gap-2 px-1 pb-1">
        <Scale className="h-3.5 w-3.5 text-primary" />
        <span className="text-[10px] uppercase tracking-widest text-muted-foreground">
          Peso real vs déficit acumulado
        </span>
      </div>

      {!hasWeights ? (
        <p className="text-[11px] text-muted-foreground px-1 py-4 leading-relaxed">
          Registra tu peso desde el inicio para comparar la evolución real con la prevista
          por tu déficit acumulado.
        </p>
      ) : (
        <div className="h-52 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 12, right: 4, left: -10, bottom: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} opacity={0.3} />
              <XAxis
                dataKey="day"
                tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                yAxisId="kcal"
                tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
                width={40}
              />
              <YAxis
                yAxisId="kg"
                orientation="right"
                domain={[Number(wMin.toFixed(1)), Number(wMax.toFixed(1))]}
                tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
                width={38}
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
                  if (name === "deficit") return [`${v} kcal`, "Déficit del día"];
                  if (name === "real") return [`${v} kg`, "Peso real"];
                  if (name === "predicted") return [`${v} kg`, "Peso previsto"];
                  return [v, name];
                }}
                labelFormatter={(l, payload) => {
                  const d = payload?.[0]?.payload?.date as string | undefined;
                  return d ? format(parseISO(d), "d MMM", { locale: es }) : `Día ${l}`;
                }}
              />
              <Legend
                verticalAlign="bottom"
                height={22}
                wrapperStyle={{ fontSize: 10, color: "var(--muted-foreground)" }}
                formatter={(value) =>
                  value === "deficit" ? "Déficit" : value === "real" ? "Peso real" : "Previsto"
                }
              />
              <Bar
                yAxisId="kcal"
                dataKey="deficit"
                radius={[4, 4, 0, 0]}
                maxBarSize={14}
                fill="var(--primary)"
                opacity={0.35}
              />
              <Line
                yAxisId="kg"
                type="monotone"
                dataKey="predicted"
                stroke="var(--muted-foreground)"
                strokeDasharray="4 4"
                strokeWidth={1.5}
                dot={false}
                connectNulls
              />
              <Line
                yAxisId="kg"
                type="monotone"
                dataKey="real"
                stroke="var(--success)"
                strokeWidth={2}
                dot={{ r: 2.5 }}
                connectNulls
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export interface Food {
  name: string;
  quantity_g: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export function FoodEditor({
  food,
  onChange,
  onRemove,
}: {
  food: Food;
  onChange: (p: Partial<Food>) => void;
  onRemove: () => void;
}) {
  const [estimating, setEstimating] = useState(false);

  const estimate = async () => {
    if (!food.name.trim()) {
      toast.error("Escribe el nombre del alimento primero");
      return;
    }
    setEstimating(true);
    try {
      const query = food.quantity_g > 0 ? `${food.name} (${food.quantity_g}g)` : food.name;
      const { data, error } = await supabase.functions.invoke("analyze-meal", {
        body: { text: query },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      const f = data?.foods?.[0];
      if (!f) throw new Error("No se pudo estimar");
      onChange({
        name: f.name || food.name,
        quantity_g: f.quantity_g || food.quantity_g,
        kcal: f.kcal,
        protein: f.protein,
        carbs: f.carbs,
        fat: f.fat,
      });
    } catch (e) {
      let message = e instanceof Error ? e.message : "Error al estimar";
      let status: number | undefined;
      let serverMessage: string | undefined;
      if (typeof e === "object" && e !== null && "context" in e) {
        const context = (e as { context?: unknown }).context;
        if (context instanceof Response) {
          status = context.status;
          try {
            const details = (await context.clone().json()) as { error?: string };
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
        message = status ? `${serverMessage} (${status})` : serverMessage;
      } else if (status) {
        message = `Error del servidor (${status})`;
      }
      toast.error(message);
    } finally {
      setEstimating(false);
    }
  };

  return (
    <div className="surface-card rounded-2xl p-3.5">
      <div className="flex items-center gap-2">
        <Input
          value={food.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder="Alimento"
          className="flex-1 h-10 bg-input border-border font-semibold"
        />
        <button
          type="button"
          onClick={estimate}
          disabled={estimating}
          title="Calcular macros con IA"
          className="h-9 w-9 rounded-lg flex items-center justify-center text-primary hover:bg-primary/10 disabled:opacity-50"
        >
          <Sparkles className={`h-4 w-4 ${estimating ? "animate-pulse" : ""}`} />
        </button>
        <button
          type="button"
          onClick={onRemove}
          className="h-9 w-9 rounded-lg flex items-center justify-center text-destructive hover:bg-destructive/10"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-5 gap-1.5 mt-2">
        <NumField label="g" value={food.quantity_g} onChange={(v) => onChange({ quantity_g: v })} />
        <NumField label="kcal" value={food.kcal} onChange={(v) => onChange({ kcal: v })} />
        <NumField label="P" value={food.protein} onChange={(v) => onChange({ protein: v })} accent="protein" />
        <NumField label="C" value={food.carbs} onChange={(v) => onChange({ carbs: v })} accent="carbs" />
        <NumField label="F" value={food.fat} onChange={(v) => onChange({ fat: v })} accent="fat" />
      </div>
    </div>
  );
}

function NumField({
  label,
  value,
  onChange,
  accent,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  accent?: "protein" | "carbs" | "fat";
}) {
  const color =
    accent === "protein"
      ? "text-protein"
      : accent === "carbs"
      ? "text-carbs"
      : accent === "fat"
      ? "text-fat"
      : "text-muted-foreground";
  return (
    <label className="block">
      <span className={`block text-[10px] uppercase tracking-widest text-center ${color}`}>{label}</span>
      <input
        type="number"
        value={value || 0}
        onChange={(e) => onChange(Math.max(0, +e.target.value))}
        className="w-full h-9 mt-1 bg-input rounded-lg text-center font-numeric text-sm border border-border focus:border-primary outline-none"
      />
    </label>
  );
}

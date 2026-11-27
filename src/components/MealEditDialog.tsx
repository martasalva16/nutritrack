import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus } from "lucide-react";
import { FoodEditor, type Food } from "./FoodEditor";
import { sumFoods } from "@/lib/nutrition";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Meal {
  id: string;
  foods: any;
  total_kcal: number;
  total_protein: number;
  total_carbs: number;
  total_fat: number;
  log_date?: string;
}

export function MealEditDialog({
  meal,
  open,
  onOpenChange,
  onSaved,
}: {
  meal: Meal | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSaved: () => void;
}) {
  const [foods, setFoods] = useState<Food[]>([]);
  const [logDate, setLogDate] = useState<string>("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (meal && open) {
      setFoods(Array.isArray(meal.foods) ? (meal.foods as Food[]) : []);
      setLogDate(meal.log_date ?? "");
    }
  }, [meal, open]);

  if (!meal) return null;

  const totals = sumFoods(foods);

  const updateFood = (i: number, patch: Partial<Food>) =>
    setFoods((prev) => prev.map((f, idx) => (idx === i ? { ...f, ...patch } : f)));
  const removeFood = (i: number) => setFoods((prev) => prev.filter((_, idx) => idx !== i));
  const addFood = () =>
    setFoods((p) => [...p, { name: "", quantity_g: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 }]);

  const save = async () => {
    if (foods.length === 0) {
      toast.error("Añade al menos un alimento");
      return;
    }
    if (foods.some((f) => !f.name || f.quantity_g <= 0)) {
      toast.error("Cada alimento necesita nombre y cantidad");
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase
        .from("meals")
        .update({
          foods: foods as any,
          total_kcal: totals.kcal,
          total_protein: totals.protein,
          total_carbs: totals.carbs,
          total_fat: totals.fat,
          ...(logDate ? { log_date: logDate } : {}),
        })
        .eq("id", meal.id);
      if (error) throw error;
      toast.success("Comida actualizada");
      onSaved();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Editar comida</DialogTitle>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label htmlFor="meal-date" className="text-xs uppercase tracking-widest text-muted-foreground">Fecha</Label>
          <Input
            id="meal-date"
            type="date"
            value={logDate}
            onChange={(e) => setLogDate(e.target.value)}
            className="bg-surface-elevated"
          />
        </div>

        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs uppercase tracking-widest text-muted-foreground mb-1">Total</p>
          <p className="font-numeric text-3xl font-bold">
            {Math.round(totals.kcal)}{" "}
            <span className="text-base text-muted-foreground">kcal</span>
          </p>
          <div className="flex gap-3 mt-2 text-xs font-numeric">
            <span>
              <span className="text-protein">P</span> {Math.round(totals.protein)}g
            </span>
            <span>
              <span className="text-carbs">C</span> {Math.round(totals.carbs)}g
            </span>
            <span>
              <span className="text-fat">F</span> {Math.round(totals.fat)}g
            </span>
          </div>
        </div>

        <div className="space-y-2.5">
          {foods.map((f, i) => (
            <FoodEditor key={i} food={f} onChange={(p) => updateFood(i, p)} onRemove={() => removeFood(i)} />
          ))}
        </div>

        <Button onClick={addFood} variant="outline" className="w-full h-12 rounded-xl gap-2 bg-surface-elevated">
          <Plus className="h-4 w-4" /> Añadir alimento
        </Button>

        <Button
          onClick={save}
          disabled={saving}
          className="w-full h-14 bg-primary text-primary-foreground rounded-2xl font-semibold glow-primary text-base"
        >
          {saving ? "Guardando..." : "Guardar cambios"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

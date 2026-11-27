import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Food } from "./FoodEditor";

export interface DefaultMeal {
  id: string;
  name: string;
  foods: Food[];
  total_kcal: number;
  total_protein: number;
  total_carbs: number;
  total_fat: number;
}

export function DefaultMealPicker({
  open,
  onOpenChange,
  profileId,
  onPick,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  profileId: string | null;
  onPick: (m: DefaultMeal) => void;
}) {
  const [meals, setMeals] = useState<DefaultMeal[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    if (!profileId) return;
    setLoading(true);
    const { data, error } = await supabase
      .from("default_meals" as any)
      .select("id, name, foods, total_kcal, total_protein, total_carbs, total_fat")
      .eq("profile_id", profileId)
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    setMeals((data as any) ?? []);
    setLoading(false);
  };

  useEffect(() => { if (open) load(); /* eslint-disable-next-line */ }, [open, profileId]);

  const remove = async (id: string) => {
    const { error } = await supabase.from("default_meals" as any).delete().eq("id", id);
    if (error) return toast.error(error.message);
    setMeals((prev) => prev.filter((m) => m.id !== id));
    toast.success("Predeterminada eliminada");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Comidas predeterminadas</DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-8">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : meals.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-8">
            Aún no tienes comidas guardadas. Guarda una desde la pantalla de añadir comida.
          </p>
        ) : (
          <div className="space-y-2">
            {meals.map((m) => (
              <div key={m.id} className="surface-card rounded-2xl p-3 flex items-center gap-2">
                <button
                  onClick={() => { onPick(m); onOpenChange(false); }}
                  className="flex-1 text-left"
                >
                  <p className="font-semibold text-sm">{m.name}</p>
                  <p className="text-[11px] text-muted-foreground font-numeric">
                    {Math.round(m.total_kcal)} kcal · P{Math.round(m.total_protein)} C{Math.round(m.total_carbs)} G{Math.round(m.total_fat)}
                  </p>
                </button>
                <button
                  onClick={() => remove(m.id)}
                  className="h-9 w-9 rounded-lg flex items-center justify-center text-destructive hover:bg-destructive/10"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        <Button variant="outline" onClick={() => onOpenChange(false)} className="w-full">
          Cerrar
        </Button>
      </DialogContent>
    </Dialog>
  );
}

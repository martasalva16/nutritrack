import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { Trash2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { MealEditDialog } from "./MealEditDialog";

interface Meal {
  id: string;
  image_url: string | null;
  total_kcal: number;
  total_protein: number;
  total_carbs: number;
  total_fat: number;
  foods: any;
  created_at: string;
  log_date?: string;
}

export function MealCard({ meal, onChanged }: { meal: Meal; onChanged: () => void }) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  useEffect(() => {
    if (!meal.image_url) return;
    supabase.storage.from("meal-images").createSignedUrl(meal.image_url, 3600).then(({ data }) => {
      if (data?.signedUrl) setSignedUrl(data.signedUrl);
    });
  }, [meal.image_url]);

  const remove = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("¿Eliminar esta comida?")) return;
    const { error } = await supabase.from("meals").delete().eq("id", meal.id);
    if (error) toast.error(error.message);
    else { toast.success("Eliminada"); onChanged(); }
  };

  const foodCount = Array.isArray(meal.foods) ? meal.foods.length : 0;
  const firstNames = Array.isArray(meal.foods)
    ? meal.foods.slice(0, 2).map((f: any) => f.name).join(", ")
    : "";

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        onClick={() => setEditOpen(true)}
        className="surface-card rounded-2xl p-3 flex gap-3 cursor-pointer hover:bg-accent/30 transition-colors"
      >
        <div className="h-16 w-16 rounded-xl bg-muted overflow-hidden flex-shrink-0">
          {signedUrl ? (
            <img src={signedUrl} alt="meal" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-2xl">🍽️</div>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold text-sm truncate">
                {firstNames || "Comida"}
                {foodCount > 2 && <span className="text-muted-foreground"> +{foodCount - 2}</span>}
              </p>
              <p className="text-[11px] text-muted-foreground font-numeric mt-0.5">
                {format(new Date(meal.created_at), "HH:mm")}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <span className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground">
                <Pencil className="h-3.5 w-3.5" />
              </span>
              <button onClick={remove} className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-destructive">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="flex items-baseline gap-3 mt-1.5">
            <p className="font-numeric font-bold">
              {Math.round(Number(meal.total_kcal))}
              <span className="text-[10px] text-muted-foreground ml-0.5">kcal</span>
            </p>
            <div className="flex gap-2 text-[10px] font-numeric">
              <span className="text-protein">P{Math.round(Number(meal.total_protein))}</span>
              <span className="text-carbs">C{Math.round(Number(meal.total_carbs))}</span>
              <span className="text-fat">F{Math.round(Number(meal.total_fat))}</span>
            </div>
          </div>
        </div>
      </motion.div>

      <MealEditDialog
        meal={meal}
        open={editOpen}
        onOpenChange={setEditOpen}
        onSaved={onChanged}
      />
    </>
  );
}

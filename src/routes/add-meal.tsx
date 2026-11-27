import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { motion, AnimatePresence } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { sumFoods, todayDate } from "@/lib/nutrition";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Camera, Upload, X, Sparkles, Plus, ArrowLeft, Pencil, BookmarkPlus, Bookmark } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { FoodEditor, type Food } from "@/components/FoodEditor";
import { DefaultMealPicker, type DefaultMeal } from "@/components/DefaultMealPicker";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useTrial } from "@/lib/trial";
import { useActiveProfile } from "@/lib/active-profile";


export const Route = createFileRoute("/add-meal")({
  head: () => ({ meta: [{ title: "Añadir comida — NutriTrack" }] }),
  validateSearch: (s: Record<string, unknown>) => ({
    date: typeof s.date === "string" ? s.date : undefined,
  }),
  component: AddMeal,
});

type Phase = "capture" | "analyzing" | "review";
const ANALYSIS_TIMEOUT_MS = 40_000;

function AddMeal() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { date: dateParam } = useSearch({ from: "/add-meal" });
  const targetDate = dateParam || todayDate();
  const isPastDay = targetDate !== todayDate();
  const [phase, setPhase] = useState<Phase>("capture");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [foods, setFoods] = useState<Food[]>([]);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const { activeProfileId } = useActiveProfile();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saveDefaultOpen, setSaveDefaultOpen] = useState(false);
  const [defaultName, setDefaultName] = useState("");
  const [savingDefault, setSavingDefault] = useState(false);

  const triggerInput = (source: "camera" | "gallery") => {
    if (source === "camera") cameraInputRef.current?.click();
    else fileInputRef.current?.click();
  };

  const handleFile = async (file: File) => {
    if (!user) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Imagen demasiado grande (máx 10MB)");
      return;
    }
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
    setPhase("analyzing");

    let analysisTimeoutId: number | undefined;
    try {
      const timeoutError = new Error("El análisis tardó demasiado, inténtalo de nuevo");
      timeoutError.name = "AnalysisTimeoutError";
      const foodsResult = await Promise.race([
        (async () => {
          const base64 = await fileToAnalysisBase64(file);
          const { data, error } = await supabase.functions.invoke("analyze-meal", {
            body: { imageBase64: base64 },
          });
          if (error) throw error;
          if (data?.error) throw new Error(data.error);
          if (!data?.foods?.length) throw new Error("No se detectó ningún alimento");
          return data.foods as Food[];
        })(),
        new Promise<Food[]>((_, reject) => {
          analysisTimeoutId = window.setTimeout(() => reject(timeoutError), ANALYSIS_TIMEOUT_MS);
        }),
      ]);
      setFoods(foodsResult);
      setPhase("review");
    } catch (e) {
      let message = e instanceof Error ? e.message : "Error analizando imagen";
      let status: number | undefined;
      let serverMessage: string | undefined;
      if (typeof e === "object" && e !== null && "context" in e) {
        const context = (e as { context?: unknown }).context;
        if (context instanceof Response) {
          status = context.status;
          try {
            const details = await context.clone().json() as { error?: string };
            serverMessage = details.error;
          } catch {
            // Conserva el mensaje original si el servidor no devolvió JSON.
          }
        }
      }
      if (e instanceof Error && e.name === "AnalysisTimeoutError") {
        message = "El análisis tardó demasiado, inténtalo de nuevo";
      } else if (status === 429 || status === 503) {
        message = "Gemini está saturado o sin cuota hoy, prueba más tarde";
      } else if (status === 403) {
        message = "App privada: acceso no autorizado";
      } else if (serverMessage) {
        message = serverMessage;
      }
      toast.error(message);
      setPhase("capture");
      setImageFile(null);
      setImagePreview(null);
    } finally {
      if (analysisTimeoutId !== undefined) window.clearTimeout(analysisTimeoutId);
      // Permite re-seleccionar el mismo archivo
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (cameraInputRef.current) cameraInputRef.current.value = "";
    }
  };

  const updateFood = (i: number, patch: Partial<Food>) => {
    setFoods((prev) => prev.map((f, idx) => (idx === i ? { ...f, ...patch } : f)));
  };
  const removeFood = (i: number) => setFoods((prev) => prev.filter((_, idx) => idx !== i));
  const addFood = () => setFoods((p) => [...p, { name: "", quantity_g: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 }]);

  const totals = sumFoods(foods);

  const save = async () => {
    if (!user) return;
    if (!activeProfileId) { toast.error("Selecciona un perfil"); return; }
    if (foods.length === 0) { toast.error("Añade al menos un alimento"); return; }
    if (foods.some((f) => !f.name || f.quantity_g <= 0)) {
      toast.error("Cada alimento necesita nombre y cantidad");
      return;
    }
    setSaving(true);
    try {
      const mealId = crypto.randomUUID();
      let imageUrl: string | null = null;

      if (imageFile) {
        const ext = imageFile.name.split(".").pop() || "jpg";
        const path = `${user.id}/${mealId}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("meal-images")
          .upload(path, imageFile, { contentType: imageFile.type, upsert: true });
        if (upErr) {
          console.error("Meal image upload error:", upErr);
          toast.warning("La comida se guardará sin la foto");
        } else {
          imageUrl = path;
        }
      }

      const { error } = await supabase.from("meals").insert({
        id: mealId,
        user_id: user.id,
        profile_id: activeProfileId,
        log_date: targetDate,
        image_url: imageUrl,
        foods: foods as any,
        total_kcal: Math.round(totals.kcal),
        total_protein: Math.round(totals.protein * 10) / 10,
        total_carbs: Math.round(totals.carbs * 10) / 10,
        total_fat: Math.round(totals.fat * 10) / 10,
      });
      if (error) {
        console.error("Insert meal error:", error);
        throw new Error(error.message || "No se pudo guardar la comida");
      }
      toast.success("Comida guardada");
      if (isPastDay) {
        navigate({ to: "/day/$date", params: { date: targetDate } });
      } else {
        navigate({ to: "/" });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen pb-28">
      <header className="px-5 pt-8 pb-4 flex items-center gap-3">
        <Link to="/" className="h-10 w-10 rounded-full surface-card flex items-center justify-center">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0">
          <h1 className="text-xl font-bold">Añadir comida</h1>
          {isPastDay && (
            <p className="text-xs text-primary capitalize">
              {format(parseISO(targetDate), "EEEE d 'de' MMMM", { locale: es })}
            </p>
          )}
        </div>
      </header>

      <AnimatePresence mode="wait">
        {phase === "capture" && (
          <motion.div key="capture" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="px-5">
            <div className="surface-card rounded-3xl p-8 text-center">
              <div className="inline-flex items-center justify-center w-20 h-20 rounded-3xl bg-primary/10 border border-primary/30 glow-primary mb-5">
                <Sparkles className="h-9 w-9 text-primary" />
              </div>
              <h2 className="text-2xl font-bold mb-2">Captura tu comida</h2>
              <p className="text-sm text-muted-foreground mb-6">
                La IA detectará los alimentos y calculará las macros.
              </p>

              <div className="space-y-3">
                <Button
                  onClick={() => triggerInput("camera")}
                  className="w-full h-14 bg-primary text-primary-foreground rounded-2xl font-semibold glow-primary gap-2 text-base"
                >
                  <Camera className="h-5 w-5" /> Tomar foto
                </Button>
                <Button
                  onClick={() => triggerInput("gallery")}
                  variant="outline"
                  className="w-full h-14 rounded-2xl gap-2 text-base bg-surface-elevated"
                >
                  <Upload className="h-5 w-5" /> Subir desde galería
                </Button>
                <Button
                  onClick={() => setPickerOpen(true)}
                  variant="outline"
                  className="w-full h-14 rounded-2xl gap-2 text-base bg-surface-elevated"
                >
                  <Bookmark className="h-5 w-5" /> Usar comida predeterminada
                </Button>
                <Button
                  onClick={() => {
                    setFoods([{ name: "", quantity_g: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 }]);
                    setPhase("review");
                  }}
                  variant="outline"
                  className="w-full h-14 rounded-2xl gap-2 text-base bg-surface-elevated"
                >
                  <Pencil className="h-5 w-5" /> Añadir manualmente
                </Button>
              </div>

              <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" hidden
                onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])} />
              <input ref={fileInputRef} type="file" accept="image/*" hidden
                onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])} />
            </div>
          </motion.div>
        )}

        {phase === "analyzing" && (
          <motion.div key="analyzing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="px-5">
            <div className="surface-card rounded-3xl overflow-hidden">
              {imagePreview && (
                <img src={imagePreview} alt="meal" className="w-full aspect-square object-cover" />
              )}
              <div className="p-6 text-center">
                <div className="inline-flex items-center gap-2 text-primary">
                  <div className="h-2 w-2 rounded-full bg-primary animate-pulse" />
                  <p className="font-semibold">Analizando con IA...</p>
                </div>
                <p className="text-xs text-muted-foreground mt-1">Detectando alimentos y macros</p>
              </div>
            </div>
          </motion.div>
        )}

        {phase === "review" && (
          <motion.div key="review" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="px-5">
            {imagePreview && (
              <div className="rounded-2xl overflow-hidden mb-4 relative">
                <img src={imagePreview} alt="meal" className="w-full aspect-[16/9] object-cover" />
                <button
                  onClick={() => {
                    if (imagePreview) URL.revokeObjectURL(imagePreview);
                    setPhase("capture");
                    setImageFile(null);
                    setImagePreview(null);
                    setFoods([]);
                  }}
                  className="absolute top-3 right-3 h-9 w-9 rounded-full bg-background/80 backdrop-blur flex items-center justify-center"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            <div className="surface-card rounded-2xl p-4 mb-4">
              <p className="text-xs uppercase tracking-widest text-muted-foreground mb-1">Total</p>
              <p className="font-numeric text-3xl font-bold">{Math.round(totals.kcal)} <span className="text-base text-muted-foreground">kcal</span></p>
              <div className="flex gap-3 mt-2 text-xs font-numeric">
                <span><span className="text-protein">P</span> {Math.round(totals.protein)}g</span>
                <span><span className="text-carbs">C</span> {Math.round(totals.carbs)}g</span>
                <span><span className="text-fat">F</span> {Math.round(totals.fat)}g</span>
              </div>
            </div>

            <div className="space-y-2.5">
              {foods.map((f, i) => (
                <FoodEditor key={i} food={f} onChange={(p) => updateFood(i, p)} onRemove={() => removeFood(i)} />
              ))}
            </div>

            <Button onClick={addFood} variant="outline" className="w-full mt-3 h-12 rounded-xl gap-2 bg-surface-elevated">
              <Plus className="h-4 w-4" /> Añadir alimento
            </Button>

            <Button
              onClick={() => {
                if (foods.length === 0 || foods.some((f) => !f.name)) {
                  toast.error("Completa los alimentos primero");
                  return;
                }
                setDefaultName(foods[0]?.name ?? "");
                setSaveDefaultOpen(true);
              }}
              variant="outline"
              className="w-full mt-3 h-12 rounded-xl gap-2 bg-surface-elevated"
            >
              <BookmarkPlus className="h-4 w-4" /> Guardar como predeterminada
            </Button>

            <Button
              onClick={save}
              disabled={saving}
              className="w-full mt-5 h-14 bg-primary text-primary-foreground rounded-2xl font-semibold glow-primary text-base"
            >
              {saving ? "Guardando..." : "Guardar comida"}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      <DefaultMealPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        profileId={activeProfileId}
        onPick={(m: DefaultMeal) => {
          setFoods(m.foods);
          setPhase("review");
        }}
      />

      <Dialog open={saveDefaultOpen} onOpenChange={setSaveDefaultOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Guardar predeterminada</DialogTitle>
          </DialogHeader>
          <Input
            value={defaultName}
            onChange={(e) => setDefaultName(e.target.value)}
            placeholder="Ej. Desayuno habitual"
            className="bg-surface-elevated"
          />
          <Button
            disabled={savingDefault || !defaultName.trim() || !activeProfileId || !user}
            onClick={async () => {
              if (!activeProfileId || !user) return;
              setSavingDefault(true);
              try {
                const { error } = await supabase.from("default_meals" as any).insert({
                  profile_id: activeProfileId,
                  user_id: user.id,
                  name: defaultName.trim(),
                  foods: foods as any,
                  total_kcal: Math.round(totals.kcal),
                  total_protein: Math.round(totals.protein * 10) / 10,
                  total_carbs: Math.round(totals.carbs * 10) / 10,
                  total_fat: Math.round(totals.fat * 10) / 10,
                });
                if (error) throw error;
                toast.success("Comida predeterminada guardada");
                setSaveDefaultOpen(false);
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Error al guardar");
              } finally {
                setSavingDefault(false);
              }
            }}
            className="w-full h-12 bg-primary text-primary-foreground rounded-xl font-semibold"
          >
            {savingDefault ? "Guardando..." : "Guardar"}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

async function fileToAnalysisBase64(file: File): Promise<string> {
  const dataUrl = await readFileAsDataUrl(file);
  const compressed = await downscaleImage(dataUrl, 1280, 0.82);
  return compressed.split(",")[1];
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function downscaleImage(dataUrl: string, maxSize: number, quality: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("No se pudo preparar la imagen"));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => reject(new Error("No se pudo leer la imagen"));
    img.src = dataUrl;
  });
}

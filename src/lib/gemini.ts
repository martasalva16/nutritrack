// Gemini calls made directly from the phone with the user's own API key (stored only on this device).
// Prompts are the same ones the old server functions used.

export const GEMINI_KEY_STORAGE = "nutritrack:gemini_key";
export const getGeminiKey = () => (typeof localStorage !== "undefined" ? localStorage.getItem(GEMINI_KEY_STORAGE) ?? "" : "");
export const setGeminiKey = (k: string) => localStorage.setItem(GEMINI_KEY_STORAGE, k.trim());

export class AiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MEAL_SYSTEM_PROMPT = `Eres un nutricionista y dietista experto especializado en análisis visual de alimentos y cálculo preciso de macronutrientes. Tu objetivo es ofrecer estimaciones lo más exactas posible basándote en valores nutricionales reales (USDA, BEDCA). Devuelves SOLO JSON válido, sin explicaciones, sin markdown, sin texto adicional.`;

const USER_PROMPT = `Analiza esta imagen de comida con el máximo detalle y precisión posible.

INSTRUCCIONES:
1. IDENTIFICA cada alimento visible POR SEPARADO (no agrupes ingredientes distintos en un solo item). Por ejemplo, si ves un plato con arroz, pollo y brócoli, devuelve TRES items separados.
2. ESTIMA el peso aproximado de cada alimento en gramos, usando referencias visuales del plato, cubiertos u otros objetos para calcular proporciones realistas. Considera densidad y volumen reales.
   IMPORTANTE: si no hay referencia clara de tamaño, usa la parte BAJA del rango de una ración normal. No sobredimensiones por fotos cercanas, platos grandes, zoom o perspectiva. Es preferible quedarse ligeramente corto antes que contar de más.
3. CALCULA con precisión, para CADA alimento por separado:
   - kcal (calorías)
   - protein (proteínas en gramos)
   - carbs (carbohidratos en gramos)
   - fat (grasas en gramos)
   Usa valores nutricionales estándar reales por 100g y escálalos a la cantidad estimada.
4. Si NO puedes identificar un alimento con certeza, nómbralo con un prefijo "?" (ejemplo: "? salsa cremosa") y haz tu mejor estimación conservadora.
5. Sé REALISTA: una porción típica de pasta cocida ~150-250g, una pechuga de pollo ~120-180g, una rebanada de pan ~30g, un huevo ~50g, etc.
   Usa el extremo bajo cuando haya incertidumbre: pasta/arroz cocido 120-180g, carne/pescado 100-150g, pan 25-40g, aceite/salsas 5-15g salvo evidencia clara.
6. Usa nombres descriptivos en español, incluyendo método de cocción cuando sea relevante (ej: "Pollo a la plancha", "Arroz blanco cocido", "Aguacate fresco").

FORMATO DE RESPUESTA (JSON estricto, sin texto extra):
{
  "foods": [
    { "name": "string", "quantity_g": number, "kcal": number, "protein": number, "carbs": number, "fat": number }
  ],
  "totals": {
    "kcal": number,
    "protein": number,
    "carbs": number,
    "fat": number
  },
  "notes": "string opcional con observaciones sobre alimentos inciertos o supuestos importantes"
}

Los valores numéricos deben ser números (no strings). Redondea a enteros las kcal y a 1 decimal los macros. El total debe ser la suma exacta de los items. Devuelve SOLO el JSON.`;

const TEXT_PROMPT = `Estima las macros del siguiente alimento descrito en texto. Si no se especifica cantidad, asume una porción estándar razonable.

Devuelve SOLO JSON con el formato:
{
  "foods": [
    { "name": "", "quantity_g": 0, "kcal": 0, "protein": 0, "carbs": 0, "fat": 0 }
  ]
}

No expliques nada. Solo JSON.

Alimento: `;

interface Food {
  name: string;
  quantity_g: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

function validateFoods(input: unknown): Food[] {
  if (!input || typeof input !== "object") throw new AiError(500, "Respuesta de la IA no válida");
  const obj = input as Record<string, unknown>;
  const arr = obj.foods;
  if (!Array.isArray(arr) || arr.length === 0) throw new AiError(500, "No se detectó ningún alimento");
  const out: Food[] = [];
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const f = item as Record<string, unknown>;
    const food: Food = {
      name: String(f.name ?? "Unknown"),
      quantity_g: Math.max(0, Number(f.quantity_g) || 0),
      kcal: Math.max(0, Number(f.kcal) || 0),
      protein: Math.max(0, Number(f.protein) || 0),
      carbs: Math.max(0, Number(f.carbs) || 0),
      fat: Math.max(0, Number(f.fat) || 0),
    };
    if (food.quantity_g > 0) out.push(food);
  }
  if (out.length === 0) throw new AiError(500, "No se pudo estimar ese alimento");
  return out;
}

const WORKOUT_SYSTEM_PROMPT = `Eres un experto en fisiología del ejercicio. Calculas las kcal ACTIVAS (netas, sin contar las que se gastan en reposo) de una actividad física usando el MET del Compendio de Actividades Físicas:
kcal = (MET − 1) × peso_kg × duración_horas
Restar 1 MET es obligatorio: el gasto en reposo ya está en el metabolismo basal y no debe contarse otra vez. El resultado debe ser comparable a las "kcal activas" de un reloj deportivo.
Ajusta el MET según la intensidad declarada (baja, media, alta) y el tipo de ejercicio descrito por el usuario.
Devuelves SOLO JSON válido sin markdown ni texto extra.`;

function buildPrompt(params: {
  exercise: string;
  duration_min: number;
  intensity: string;
  weight_kg: number | null;
  height_cm: number | null;
  age: number | null;
  sex: string | null;
}) {
  const { exercise, duration_min, intensity, weight_kg, height_cm, age, sex } = params;
  return `Calcula las kcal quemadas en este ejercicio.

DATOS DEL USUARIO:
- Peso: ${weight_kg ? `${weight_kg} kg` : "no disponible (asume 70 kg)"}
- Altura: ${height_cm ? `${height_cm} cm` : "no disponible"}
- Edad: ${age ?? "no disponible"}
- Sexo: ${sex ?? "no disponible"}

EJERCICIO:
- Nombre: "${exercise}"
- Duración: ${duration_min} minutos
- Intensidad declarada por el usuario: ${intensity} (low=baja, medium=media, high=alta)

INSTRUCCIONES:
1. Identifica el tipo de ejercicio y elige un valor MET realista coherente con la intensidad declarada.
   Ejemplos orientativos: caminar suave 3.0, correr moderado 8.0, ciclismo suave 4.0, ciclismo intenso 10.0,
   pesas suave 3.5, pesas intenso 5.0, elíptica media 5.0, elíptica intensa 7.5, HIIT 8.0, yoga 2.5, natación moderada 6.5.
   Correr según velocidad (si el nombre incluye km y/o ritmo, calcúlala): 8 km/h (7'30"/km) 8.3, 8.4 km/h (7'09"/km) 8.8,
   9.7 km/h (6'11"/km) 9.8, 10.8 km/h (5'33"/km) 10.5, 12 km/h (5'00"/km) 11.8. NO uses un MET mayor que el de su velocidad.
2. Calcula: kcal = (MET − 1) × peso_kg × (duración_min / 60). Redondea a entero. Son kcal netas (activas), no totales.
3. Sé realista y conservador, no inventes calorías excesivas. Referencia: correr cuesta unas 0.9 kcal netas por kg y km.

Devuelve SOLO este JSON:
{
  "kcal": number,
  "met": number,
  "rationale": "breve explicación en español"
}`;
}


function extractJson(text: string): unknown {
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
    throw new AiError(500, "El modelo no devolvió JSON válido");
  }
}

// Models verified working (Nov 2026). Tried in order; 404/429/5xx moves on to the next.
const MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash", "gemini-3.5-flash"];
const MOVE_ON = new Set([404, 429, 500, 502, 503, 504]);

async function generate(system: string, parts: Array<Record<string, unknown>>): Promise<string> {
  const key = getGeminiKey();
  if (!key) throw new AiError(400, "Falta la clave de Gemini. Pégala en Ajustes (engranaje de la pantalla de inicio).");
  let last: { status: number; text: string } = { status: 500, text: "" };
  for (const model of MODELS) {
    let res: Response;
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts }],
          generationConfig: {
            response_mime_type: "application/json",
            temperature: 0.2,
            ...(model.startsWith("gemini-2.5") ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
          },
        }),
        signal: AbortSignal.timeout(30000),
      });
    } catch {
      last = { status: 503, text: "timeout/red" };
      continue;
    }
    if (res.ok) {
      const data = await res.json();
      const text: string =
        data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
      if (text) return text;
      last = { status: 500, text: "respuesta vacía" };
      continue;
    }
    const t = await res.text();
    console.warn(`Gemini ${model} -> ${res.status}`, t.slice(0, 200));
    last = { status: res.status, text: t };
    if (res.status === 400 && /API key not valid/i.test(t)) throw new AiError(400, "La clave de Gemini no es válida.");
    if (!MOVE_ON.has(res.status)) break;
  }
  if (last.status === 429) throw new AiError(429, "Gemini sin cuota hoy (límite gratuito diario). Prueba mañana.");
  if (last.status === 503) throw new AiError(503, "Gemini está saturado o sin conexión, prueba más tarde.");
  throw new AiError(500, `Error de Gemini (${last.status})`);
}

export async function runFunction(name: string, body: Record<string, any>): Promise<unknown> {
  if (name === "analyze-meal") {
    const parts: Array<Record<string, unknown>> = [];
    if (body.text) parts.push({ text: TEXT_PROMPT + String(body.text) });
    else if (body.imageBase64) {
      parts.push({ text: USER_PROMPT });
      parts.push({ inline_data: { mime_type: "image/jpeg", data: body.imageBase64 } });
    } else throw new AiError(400, "Falta la imagen o el texto");
    const text = await generate(MEAL_SYSTEM_PROMPT, parts);
    return { foods: validateFoods(extractJson(text)) };
  }
  if (name === "estimate-workout") {
    const exercise = String(body.exercise ?? "").trim();
    const duration_min = Math.max(0, Number(body.duration_min) || 0);
    if (!exercise || duration_min <= 0) throw new AiError(400, "Se requiere nombre del ejercicio y duración > 0");
    const intensity = ["low", "medium", "high"].includes(body.intensity) ? body.intensity : "medium";
    const prompt = buildPrompt({
      exercise,
      duration_min,
      intensity,
      weight_kg: body.weight_kg != null ? Number(body.weight_kg) : null,
      height_cm: body.height_cm != null ? Number(body.height_cm) : null,
      age: body.age != null ? Number(body.age) : null,
      sex: body.sex ? String(body.sex) : null,
    });
    const text = await generate(WORKOUT_SYSTEM_PROMPT, [{ text: prompt }]);
    const parsed = extractJson(text) as { kcal?: unknown; met?: unknown; rationale?: unknown };
    const kcal = Math.max(0, Math.round(Number(parsed.kcal) || 0));
    if (kcal === 0) throw new AiError(500, "No se pudo estimar las kcal");
    return { kcal, met: Math.max(0, Number(parsed.met) || 0), rationale: String(parsed.rationale ?? "") };
  }
  throw new AiError(404, `Función desconocida: ${name}`);
}

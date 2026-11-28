export type NutrientLine = {
  name: string;
  status: "ok" | "missing" | "unit" | "error";
  label?: string;
  kcal?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
};

type UsdaNutrient = { nutrientName?: string; unitName?: string; value?: number };
type UsdaFood = { description?: string; foodNutrients?: UsdaNutrient[] };

export function gramsOf(quantity: string | null, unit: string): number | null {
  if (!quantity) return null;
  const amount = Number(String(quantity).replace(",", "."));
  if (!Number.isFinite(amount) || amount < 0) return null;
  const normalized = unit.trim().toLowerCase().replace(/\.$/, "");
  if (normalized === "g" || normalized === "г" || normalized === "gram" || normalized === "grams") return amount;
  if (normalized === "kg" || normalized === "кг") return amount * 1000;
  return null;
}

function kcalPer100(food: UsdaFood): { kcal: number; protein: number; carbs: number; fat: number } | null {
  const nuts = food.foodNutrients ?? [];
  const energy = nuts.find((item) => item.nutrientName === "Energy" && String(item.unitName).toLowerCase() === "kcal");
  if (typeof energy?.value !== "number") return null;
  const value = (name: string) => {
    const hit = nuts.find((item) => item.nutrientName === name);
    return typeof hit?.value === "number" ? hit.value : 0;
  };
  return {
    kcal: energy.value,
    protein: value("Protein"),
    carbs: value("Carbohydrate, by difference"),
    fat: value("Total lipid (fat)"),
  };
}

export function pickFood(foods: UsdaFood[], query: string): UsdaFood | null {
  const word = query.trim().toLowerCase().split(/\s+/)[0] ?? "";
  let best: { food: UsdaFood; score: number } | null = null;
  for (const food of foods) {
    if (!kcalPer100(food)) continue;
    const description = (food.description ?? "").toLowerCase();
    if (word && !description.includes(word)) continue;
    let score = description.length;
    if (description.includes("raw")) score -= 40;
    if (/powder|dehydrated|dried|chip|candy|cake/.test(description)) score += 50;
    if (!best || score < best.score) best = { food, score };
  }
  return best?.food ?? null;
}

function scale(per100: number, grams: number) {
  return Math.round((per100 * grams) / 100);
}

export async function lookupIngredient(name: string, quantity: string | null, unit: string): Promise<NutrientLine> {
  const grams = gramsOf(quantity, unit);
  if (grams == null) return { name, status: "unit" };
  const url = new URL("https://api.nal.usda.gov/fdc/v1/foods/search");
  url.searchParams.set("query", name);
  url.searchParams.set("dataType", "Foundation,SR Legacy");
  url.searchParams.set("pageSize", "8");
  url.searchParams.set("api_key", "DEMO_KEY");
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    return { name, status: "error" };
  }
  if (!response.ok) return { name, status: "error" };
  const body = (await response.json()) as { foods?: UsdaFood[] };
  const food = pickFood(body.foods ?? [], name);
  const per100 = food ? kcalPer100(food) : null;
  if (!food || !per100) return { name, status: "missing" };
  return {
    name,
    status: "ok",
    label: food.description,
    kcal: scale(per100.kcal, grams),
    protein: scale(per100.protein, grams),
    carbs: scale(per100.carbs, grams),
    fat: scale(per100.fat, grams),
  };
}

export type PlatformHit = { id: string; label: string; host: string };

const PLATFORMS: { id: string; label: string; hosts: string[] }[] = [
  { id: "youtube", label: "YouTube", hosts: ["youtube.com", "youtu.be", "youtube-nocookie.com"] },
  { id: "facebook", label: "Facebook", hosts: ["facebook.com", "fb.watch", "fb.com"] },
  { id: "instagram", label: "Instagram", hosts: ["instagram.com"] },
  { id: "tiktok", label: "TikTok", hosts: ["tiktok.com"] },
  { id: "pinterest", label: "Pinterest", hosts: ["pinterest.com", "pin.it"] },
  { id: "x", label: "X", hosts: ["x.com", "twitter.com", "t.co"] },
  { id: "reddit", label: "Reddit", hosts: ["reddit.com", "redd.it"] },
];

export function validateHttpUrl(input: string): { ok: true; url: URL } | { ok: false; error: "invalid_url" } {
  const raw = input.trim();
  if (!raw) return { ok: false, error: "invalid_url" };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: "invalid_url" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, error: "invalid_url" };
  if (!url.hostname || url.hostname.includes(" ")) return { ok: false, error: "invalid_url" };
  return { ok: true, url };
}

export function isBlockedFetchHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "metadata.google.internal"
  ) {
    return true;
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!v4) return false;
  const n = v4.slice(1).map((part) => Number(part));
  if (n.some((part) => part > 255)) return true;
  const [a, b] = n;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function detectPlatform(input: string): { ok: true; platform: PlatformHit } | { ok: false; error: "invalid_url" } {
  const parsed = validateHttpUrl(input);
  if (!parsed.ok) return parsed;
  const host = parsed.url.hostname.toLowerCase().replace(/^www\./, "");
  for (const platform of PLATFORMS) {
    if (platform.hosts.some((item) => host === item || host.endsWith(`.${item}`))) {
      return { ok: true, platform: { id: platform.id, label: platform.label, host } };
    }
  }
  return { ok: true, platform: { id: "web", label: host, host } };
}

const UNITS = new Set([
  "g", "kg", "mg", "ml", "l", "tsp", "tbsp", "cup", "cups", "oz", "lb", "lbs",
  "piece", "pieces", "pcs", "pc", "clove", "cloves", "pinch", "slice", "slices",
  "г", "кг", "мл", "л", "бр", "szt", "łyżka", "łyżki", "łyżeczka", "szklanka",
]);

function parseNumber(raw: string): number | null {
  const text = raw.trim().replace(",", ".");
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(text);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const frac = /^(\d+)\/(\d+)$/.exec(text);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export function parseIngredientLine(line: string): {
  name: string;
  quantity: string | null;
  unit: string;
  prep: string;
} {
  let text = line.trim().replace(/^[-*•]\s*/, "");
  text = text.replace(/½/g, "1/2").replace(/¼/g, "1/4").replace(/¾/g, "3/4");
  text = text.replace(/\s*\(\s*,\s*/g, ", ").replace(/\)\s*\)/g, ")");
  if (!text) return { name: "", quantity: null, unit: "", prep: "" };
  const lead = /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+[.,]\d+|\d+)\s*(.*)$/.exec(text);
  if (!lead) {
    const [name, ...rest] = text.split(",");
    return { name: name.trim(), quantity: null, unit: "", prep: rest.join(",").trim() };
  }
  const quantity = lead[1].replace(",", ".").replace(/\s+/g, " ");
  let rest = lead[2].trim();
  let unit = "";
  const unitMatch = /^([^\s]+)\s+(.*)$/.exec(rest);
  if (unitMatch && UNITS.has(unitMatch[1].toLowerCase().replace(/\.$/, ""))) {
    unit = unitMatch[1].replace(/\.$/, "");
    rest = unitMatch[2];
  }
  const [name, ...prep] = rest.split(",");
  return { name: (name || "").trim(), quantity, unit, prep: prep.join(",").trim() };
}

export function parseRecipeText(text: string): {
  title: string;
  ingredients: ReturnType<typeof parseIngredientLine>[];
  steps: string[];
} {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  let title = "";
  const ingredients: ReturnType<typeof parseIngredientLine>[] = [];
  const steps: string[] = [];
  let mode: "auto" | "ingredients" | "steps" = "auto";
  for (const line of lines) {
    const heading = line.toLowerCase().replace(/:$/, "");
    if (/^(ingredients|składniki|съставки|ingredientai)$/.test(heading)) {
      mode = "ingredients";
      continue;
    }
    if (/^(instructions|method|steps|przygotowanie|sposób|начин|gaminimas)$/.test(heading)) {
      mode = "steps";
      continue;
    }
    const numbered = /^\d+[\).\]]\s+(.+)$/.exec(line);
    if (mode === "steps" || numbered) {
      steps.push(numbered ? numbered[1] : line);
      mode = mode === "auto" ? "steps" : mode;
      continue;
    }
    if (!title && mode === "auto" && !/^\d/.test(line) && line.length < 80) {
      title = line;
      continue;
    }
    const ingredient = parseIngredientLine(line);
    if (ingredient.name) ingredients.push(ingredient);
  }
  return { title, ingredients, steps };
}

const BLANK_QTY = new Set([
  "", "n/a", "na", "unknown", "not specified", "unspecified", "none", "null",
  "tbd", "?", "-", "не е посочено", "nie podano", "nenurodyta",
]);

export function normalizeQuantity(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  if (BLANK_QTY.has(text.toLowerCase())) return null;
  return text;
}

export function validateAiRecipe(raw: unknown): {
  ok: boolean;
  error?: string;
  title: string;
  description: string;
  ingredients: ReturnType<typeof parseIngredientLine>[];
  steps: string[];
  prepMinutes: number | null;
  cookMinutes: number | null;
  servings: number | null;
  category: string;
  warnings: string[];
} {
  const warnings: string[] = [];
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const title = typeof obj.title === "string" ? obj.title.trim() : "";
  const description = typeof obj.description === "string" ? obj.description.trim() : "";
  const ingredients = Array.isArray(obj.ingredients)
    ? obj.ingredients.map((item) => {
        const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        const name = typeof row.name === "string" ? row.name.trim() : "";
        return {
          name,
          quantity: normalizeQuantity(row.quantity),
          unit: typeof row.unit === "string" ? row.unit.trim() : "",
          prep: typeof row.prep === "string" ? row.prep.trim() : "",
        };
      }).filter((item) => item.name)
    : [];
  const steps = Array.isArray(obj.steps)
    ? obj.steps.map((step) => String(step).trim()).filter(Boolean)
    : [];
  if (!title && ingredients.length === 0 && steps.length === 0) {
    return {
      ok: false, error: "no_recipe", title, description, ingredients, steps,
      prepMinutes: null, cookMinutes: null, servings: null, category: "Other", warnings,
    };
  }
  const missing = ingredients.filter((item) => !item.quantity).length;
  if (missing) warnings.push("missing_quantity");
  const num = (value: unknown) => {
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  return {
    ok: true,
    title: title || "Untitled recipe",
    description,
    ingredients,
    steps,
    prepMinutes: num(obj.prepMinutes),
    cookMinutes: num(obj.cookMinutes),
    servings: num(obj.servings),
    category: typeof obj.category === "string" && obj.category.trim() ? obj.category.trim() : "Other",
    warnings,
  };
}

export function parseIsoDuration(value: string): number | null {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value.trim().toUpperCase());
  if (!match) return null;
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2] || 0);
  const seconds = Number(match[3] || 0);
  if (!hours && !minutes && !seconds) return null;
  return hours * 60 + minutes + Math.round(seconds / 60);
}

export function recipeFromJsonLd(data: unknown): {
  title: string;
  description: string;
  ingredients: ReturnType<typeof parseIngredientLine>[];
  steps: string[];
  prepMinutes: number | null;
  cookMinutes: number | null;
  servings: number | null;
} | null {
  const rows = Array.isArray(data) ? data : [data];
  const flat: Record<string, unknown>[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (Array.isArray(record["@graph"])) flat.push(...(record["@graph"] as Record<string, unknown>[]));
    else flat.push(record);
  }
  const recipe = flat.find((row) => {
    const type = row["@type"];
    return type === "Recipe" || (Array.isArray(type) && type.includes("Recipe"));
  });
  if (!recipe) return null;
  const ingredientLines = Array.isArray(recipe.recipeIngredient)
    ? recipe.recipeIngredient
    : typeof recipe.recipeIngredient === "string"
      ? recipe.recipeIngredient.split(/\n+/)
      : [];
  const stepsRaw = recipe.recipeInstructions;
  const steps: string[] = [];
  const pushStep = (value: unknown) => {
    if (typeof value === "string") {
      const parts = value
        .split(/\n+/)
        .map((line) => line.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
        .filter(Boolean);
      steps.push(...parts);
      return;
    }
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.itemListElement)) {
      record.itemListElement.forEach(pushStep);
      return;
    }
    if (typeof record.text === "string") {
      const text = record.text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (text) steps.push(text);
    }
  };
  if (typeof stepsRaw === "string") pushStep(stepsRaw);
  else if (Array.isArray(stepsRaw)) stepsRaw.forEach(pushStep);
  const servingsRaw = recipe.recipeYield;
  const servingsText = Array.isArray(servingsRaw) ? String(servingsRaw[0] ?? "") : String(servingsRaw ?? "");
  const servingsMatch = /(\d+)/.exec(servingsText);
  return {
    title: String(recipe.name ?? "").trim(),
    description: String(recipe.description ?? "").trim(),
    ingredients: ingredientLines.map((line) => parseIngredientLine(String(line))).filter((item) => item.name),
    steps,
    prepMinutes: typeof recipe.prepTime === "string" ? parseIsoDuration(recipe.prepTime) : null,
    cookMinutes: typeof recipe.cookTime === "string" ? parseIsoDuration(recipe.cookTime) : null,
    servings: servingsMatch ? Number(servingsMatch[1]) : null,
  };
}

export function scaleQuantity(quantity: string | null, factor: number): string | null {
  if (!quantity || !Number.isFinite(factor) || factor <= 0) return quantity;
  const value = parseNumber(quantity);
  if (value == null) return quantity;
  const scaled = Math.round(value * factor * 100) / 100;
  return String(scaled);
}

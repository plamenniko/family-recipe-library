export type Ingredient = {
  id: string;
  name: string;
  quantity: string | null;
  unit: string;
  prep: string;
  optional: boolean;
};

export type Step = { id: string; text: string; note: string };

export type PrivateRecipe = {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  ingredients: Ingredient[];
  steps: Step[];
  prepMinutes: number | null;
  cookMinutes: number | null;
  servings: number | null;
  difficulty: string;
  category: string;
  subcategory: string;
  dietaryTags: string[];
  cuisine: string;
  notes: string;
  language: string;
  imageData: string | null;
  sourceUrl: string | null;
  sourcePlatform: string | null;
  extractionStatus: string;
  extractionNote: string;
  userEdited: boolean;
  favourite: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ShareableRecipe = {
  title: string;
  description: string;
  ingredients: Array<Pick<Ingredient, "name" | "quantity" | "unit" | "prep" | "optional">>;
  steps: Array<Pick<Step, "text" | "note">>;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  servings: number | null;
  difficulty: string;
  category: string;
  subcategory: string;
  dietaryTags: string[];
  cuisine: string;
  language: string;
  imageData: string | null;
};

const BANNED_KEYS = new Set([
  "sourceUrl",
  "source_url",
  "sourceURL",
  "sourcePlatform",
  "source_platform",
  "notes",
  "extractionStatus",
  "extractionNote",
  "extractionMeta",
  "extraction",
  "ownerId",
  "userId",
  "user_id",
  "embed",
  "embedCode",
  "videoUrl",
  "originalUrl",
  "privateNotes",
]);

export function shareableImage(image: string | null): string | null {
  if (!image) return null;
  if (image.startsWith("data:image/")) return image;
  return null;
}

export function createShareableRecipe(recipe: PrivateRecipe): ShareableRecipe {
  const prep = recipe.prepMinutes;
  const cook = recipe.cookMinutes;
  return {
    title: recipe.title,
    description: recipe.description,
    ingredients: recipe.ingredients.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      prep: item.prep,
      optional: Boolean(item.optional),
    })),
    steps: recipe.steps.map((step) => ({ text: step.text, note: step.note })),
    prepMinutes: prep,
    cookMinutes: cook,
    totalMinutes: prep != null && cook != null ? prep + cook : null,
    servings: recipe.servings,
    difficulty: recipe.difficulty,
    category: recipe.category,
    subcategory: recipe.subcategory,
    dietaryTags: [...recipe.dietaryTags],
    cuisine: recipe.cuisine,
    language: recipe.language,
    imageData: shareableImage(recipe.imageData),
  };
}

export function findBannedKey(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findBannedKey(item);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (BANNED_KEYS.has(key)) return key;
      const found = findBannedKey(child);
      if (found) return found;
    }
  }
  return null;
}

export function sharedPayloadLeaks(payload: ShareableRecipe, recipe: PrivateRecipe): string | null {
  const banned = findBannedKey(payload);
  if (banned) return banned;
  const json = JSON.stringify(payload);
  const url = recipe.sourceUrl?.trim() ?? "";
  if (url.length > 8 && json.includes(url)) return "source-url-value";
  const notes = recipe.notes.trim();
  if (notes.length > 8 && json.includes(notes)) return "private-notes";
  const platform = recipe.sourcePlatform?.trim() ?? "";
  if (platform.length > 2 && json.includes(`"sourcePlatform"`)) return "platform";
  return null;
}

export function buildShareDocument(
  recipe: PrivateRecipe,
  input: { confirmed: boolean; ownerUid: string },
): { ok: true; payload: ShareableRecipe } | { ok: false; error: string } {
  if (!input.confirmed) return { ok: false, error: "confirm_required" };
  if (recipe.ownerId !== input.ownerUid) return { ok: false, error: "permission_denied" };
  const payload = createShareableRecipe(recipe);
  const leak = sharedPayloadLeaks(payload, recipe);
  if (leak) return { ok: false, error: "privacy_blocked" };
  return { ok: true, payload };
}

export function isSavableRecipe(recipe: {
  title: string;
  ingredients: { name: string }[];
  steps: { text: string }[];
}): boolean {
  const title = recipe.title.trim();
  const hasBody =
    recipe.ingredients.some((item) => item.name.trim()) ||
    recipe.steps.some((step) => step.text.trim());
  return title.length > 0 && hasBody;
}

export function encodeShareLink(payload: ShareableRecipe): string {
  const clean: ShareableRecipe = { ...payload, imageData: null };
  const bytes = new TextEncoder().encode(JSON.stringify(clean));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function decodeShareLink(token: string): ShareableRecipe | null {
  try {
    const pad = token.length % 4 === 0 ? "" : "=".repeat(4 - (token.length % 4));
    const binary = atob(token.replace(/-/g, "+").replace(/_/g, "/") + pad);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return sanitizeShare(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}

function asText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function asNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function sanitizeShare(raw: unknown): ShareableRecipe | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const title = asText(row.title);
  if (!title) return null;
  const ingredients = Array.isArray(row.ingredients)
    ? row.ingredients.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const ingredient = item as Record<string, unknown>;
        const name = asText(ingredient.name);
        if (!name) return [];
        return [{
          name,
          quantity: ingredient.quantity == null ? null : asText(ingredient.quantity) || null,
          unit: asText(ingredient.unit),
          prep: asText(ingredient.prep),
          optional: Boolean(ingredient.optional),
        }];
      })
    : [];
  const steps = Array.isArray(row.steps)
    ? row.steps.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const step = item as Record<string, unknown>;
        const text = asText(step.text);
        if (!text) return [];
        return [{ text, note: asText(step.note) }];
      })
    : [];
  return {
    title,
    description: asText(row.description),
    ingredients,
    steps,
    prepMinutes: asNumber(row.prepMinutes),
    cookMinutes: asNumber(row.cookMinutes),
    totalMinutes: asNumber(row.totalMinutes),
    servings: asNumber(row.servings),
    difficulty: asText(row.difficulty),
    category: asText(row.category),
    subcategory: asText(row.subcategory),
    dietaryTags: Array.isArray(row.dietaryTags) ? row.dietaryTags.map((tag) => asText(tag)).filter(Boolean) : [],
    cuisine: asText(row.cuisine),
    language: asText(row.language) || "en",
    imageData: null,
  };
}

export function recipeShareText(payload: ShareableRecipe): string {
  const ingredients = payload.ingredients.map((item) =>
    [item.quantity ?? "", item.unit, item.name].filter(Boolean).join(" "),
  );
  const steps = payload.steps.map((step, index) => `${index + 1}. ${step.text}`);
  return [payload.title, payload.description, "", ...ingredients, "", ...steps].filter((line) => line !== undefined).join("\n").trim();
}

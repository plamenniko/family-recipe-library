import { createServerFn } from "@tanstack/react-start";

export type SearchHit = {
  title: string;
  url: string;
  snippet: string;
  site: string;
};

export type ImportedRecipe = {
  title: string;
  description: string;
  ingredients: { name: string; quantity: string | null; unit: string; prep: string }[];
  steps: string[];
  prepMinutes: number | null;
  cookMinutes: number | null;
  servings: number | null;
  image: string | null;
  site: string;
};

function queryOf(input: unknown) {
  const query = String((input as { query?: unknown })?.query ?? "").trim().slice(0, 120);
  if (query.length < 2) throw new Error("short");
  return { query };
}

function urlOf(input: unknown) {
  const url = String((input as { url?: unknown })?.url ?? "").trim().slice(0, 500);
  if (!/^https?:\/\//i.test(url)) throw new Error("url");
  return { url };
}

export const searchRecipes = createServerFn({ method: "POST" })
  .validator(queryOf)
  .handler(async ({ data }): Promise<SearchHit[]> => {
    const { searchRecipePages } = await import("./web-search.server");
    return searchRecipePages(data.query);
  });

export const importRecipe = createServerFn({ method: "POST" })
  .validator(urlOf)
  .handler(async ({ data }): Promise<ImportedRecipe | null> => {
    const { importRecipePage } = await import("./web-search.server");
    const found = await importRecipePage(data.url);
    if (!found) return null;
    const site = new URL(data.url).hostname.replace(/^www\./, "");
    return {
      title: found.recipe.title,
      description: found.recipe.description,
      ingredients: found.recipe.ingredients.filter((item) => item.name.trim() && !/^[-–—.]+$/.test(item.name.trim())),
      steps: found.recipe.steps,
      prepMinutes: found.recipe.prepMinutes,
      cookMinutes: found.recipe.cookMinutes,
      servings: found.recipe.servings,
      image: found.image,
      site,
    };
  });

import { detectPlatform, parseRecipeText, recipeFromJsonLd, validateHttpUrl } from "../../functions/src/shared/extract";

export type ReadRecipe = {
  ok: true;
  title: string;
  description: string;
  ingredients: ReturnType<typeof recipeFromJsonLd> extends infer T ? T extends { ingredients: infer I } ? I : never : never;
  steps: string[];
  prepMinutes: number | null;
  cookMinutes: number | null;
  servings: number | null;
  recipeDetected: boolean;
  platform: string;
};

function decode(value: string) {
  return value
    .replace(/&/g, "&")
    .replace(/"/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/</g, "<")
    .replace(/>/g, ">")
    .trim();
}

function htmlToText(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "\n")
    .replace(/<style[\s\S]*?<\/style>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|div|h\d|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&/g, "&")
    .replace(/"/g, '"')
    .replace(/&#39;/g, "'");
}

export function recipeFromHtml(html: string, pageUrl: string): ReadRecipe {
  const title = decode(/<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1] ?? "");
  const description = decode(
    /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1] ??
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1] ??
      "",
  );
  const blocks = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  let linked: ReturnType<typeof recipeFromJsonLd> = null;
  for (const block of blocks) {
    try {
      linked = recipeFromJsonLd(JSON.parse(block[1]));
      if (linked) break;
    } catch {
      /* ignore broken json-ld */
    }
  }
  const platform = detectPlatform(pageUrl);
  if (!linked) {
    const parsed = parseRecipeText(htmlToText(html).slice(0, 20_000));
    if (parsed.ingredients.length || parsed.steps.length) {
      return {
        ok: true,
        title: parsed.title || title,
        description,
        ingredients: parsed.ingredients,
        steps: parsed.steps,
        prepMinutes: null,
        cookMinutes: null,
        servings: null,
        recipeDetected: true,
        platform: platform.ok ? platform.platform.label : "",
      };
    }
  }
  return {
    ok: true,
    title: linked?.title || title,
    description: linked?.description || description,
    ingredients: linked?.ingredients ?? [],
    steps: linked?.steps ?? [],
    prepMinutes: linked?.prepMinutes ?? null,
    cookMinutes: linked?.cookMinutes ?? null,
    servings: linked?.servings ?? null,
    recipeDetected: Boolean(linked && (linked.ingredients.length || linked.steps.length)),
    platform: platform.ok ? platform.platform.label : "",
  };
}

export function isSearchPage(input: string) {
  try {
    const url = new URL(input);
    return /(^|\.)google\./.test(url.hostname) || url.hostname.endsWith("bing.com") || url.hostname.includes("duckduckgo.");
  } catch {
    return false;
  }
}

export function browserTarget(input: string) {
  const text = input.trim();
  if (!text) return "";
  const parsed = validateHttpUrl(text);
  if (parsed.ok) return parsed.url.toString();
  return `https://www.google.com/search?igu=1&q=${encodeURIComponent(text)}`;
}

export async function readRecipePage(pageUrl: string): Promise<ReadRecipe | null> {
  const parsed = validateHttpUrl(pageUrl);
  if (!parsed.ok || isSearchPage(parsed.url.toString())) return null;
  const html = await fetchPageHtml(parsed.url.toString());
  if (!html) return null;
  const recipe = recipeFromHtml(html, parsed.url.toString());
  return recipe.recipeDetected ? recipe : null;
}

async function fetchPageHtml(pageUrl: string): Promise<string | null> {
  const base = import.meta.env.BASE_URL || "/";
  const readers = [
    `${base}api/read?url=${encodeURIComponent(pageUrl)}`,
    `https://api.allorigins.win/get?url=${encodeURIComponent(pageUrl)}`,
    pageUrl,
  ];
  for (const reader of readers) {
    try {
      const response = await fetch(reader, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) continue;
      const type = response.headers.get("content-type") || "";
      if (type.includes("json")) {
        const data = (await response.json()) as { contents?: string };
        if (typeof data.contents === "string" && data.contents.includes("<")) return data.contents.slice(0, 400_000);
        continue;
      }
      if (type.startsWith("video/") || type.startsWith("audio/")) return null;
      const html = (await response.text()).slice(0, 400_000);
      if (html.includes("<")) return html;
    } catch {
      /* try the next reader */
    }
  }
  return null;
}

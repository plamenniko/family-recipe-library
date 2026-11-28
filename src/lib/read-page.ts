import { decodeEntities, hitsFromFeed, searchPhrase, type RecipeHit } from "@/lib/recipe-search";
import { detectPlatform, isBlockedFetchHost, parseRecipeText, recipeFromJsonLd, validateHttpUrl } from "../../functions/src/shared/extract";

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
  return decodeEntities(value);
}

function htmlToText(html: string) {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, "\n")
      .replace(/<style[\s\S]*?<\/style>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|li|div|h\d|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  );
}

function usefulRecipe(title: string, ingredients: { name: string }[], steps: string[]) {
  if (/simple page|just a moment|attention required|access denied|pardon our interruption|robot check/i.test(title)) return false;
  const names = ingredients.filter((item) => item.name.trim().length > 1);
  const lines = steps.map((step) => step.trim()).filter((step) => step.length > 2);
  return title.trim().length > 1 && names.length >= 2 && lines.length >= 1;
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
  const fromLinked = linked
    ? {
        title: linked.title || title,
        description: linked.description || description,
        ingredients: linked.ingredients,
        steps: linked.steps,
        prepMinutes: linked.prepMinutes,
        cookMinutes: linked.cookMinutes,
        servings: linked.servings,
      }
    : null;
  if (fromLinked && usefulRecipe(fromLinked.title, fromLinked.ingredients, fromLinked.steps)) {
    return {
      ok: true,
      ...fromLinked,
      recipeDetected: true,
      platform: platform.ok ? platform.platform.label : "",
    };
  }
  const parsed = parseRecipeText(htmlToText(html).slice(0, 20_000));
  const parsedTitle = parsed.title || title;
  if (usefulRecipe(parsedTitle, parsed.ingredients, parsed.steps)) {
    return {
      ok: true,
      title: parsedTitle,
      description,
      ingredients: parsed.ingredients,
      steps: parsed.steps,
      prepMinutes: fromLinked?.prepMinutes ?? null,
      cookMinutes: fromLinked?.cookMinutes ?? null,
      servings: fromLinked?.servings ?? null,
      recipeDetected: true,
      platform: platform.ok ? platform.platform.label : "",
    };
  }
  return {
    ok: true,
    title: fromLinked?.title || title,
    description: fromLinked?.description || description,
    ingredients: fromLinked?.ingredients ?? [],
    steps: fromLinked?.steps ?? [],
    prepMinutes: fromLinked?.prepMinutes ?? null,
    cookMinutes: fromLinked?.cookMinutes ?? null,
    servings: fromLinked?.servings ?? null,
    recipeDetected: false,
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
  return `https://www.google.com/search?igu=1&q=${encodeURIComponent(searchPhrase(text))}`;
}

const PROXY = "https://proxy.cors.dev/";
const PRIVATE_HOSTS = new Set(["youtube", "facebook", "instagram", "tiktok", "pinterest", "x"]);

function mayProxy(pageUrl: string) {
  const platform = detectPlatform(pageUrl);
  return platform.ok && !PRIVATE_HOSTS.has(platform.platform.id);
}

function isAppShell(html: string) {
  if (html.includes("/@vite/client") || html.includes("/src/styles.css")) return true;
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]?.trim() ?? "";
  return title === "Family Recipe Library";
}

async function pullHtml(reader: string): Promise<string | null> {
  try {
    const response = await fetch(reader, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") || "";
    if (type.includes("json")) {
      const data = (await response.json()) as { contents?: string };
      if (typeof data.contents === "string" && data.contents.includes("<") && !isAppShell(data.contents)) {
        return data.contents.slice(0, 400_000);
      }
      return null;
    }
    if (type.startsWith("video/") || type.startsWith("audio/")) return null;
    const html = (await response.text()).slice(0, 400_000);
    if (!html.includes("<") || isAppShell(html)) return null;
    return html;
  } catch {
    return null;
  }
}

export async function readRecipePage(pageUrl: string): Promise<ReadRecipe | null> {
  const parsed = validateHttpUrl(pageUrl);
  if (!parsed.ok || isSearchPage(parsed.url.toString()) || isBlockedFetchHost(parsed.url.hostname)) return null;
  const target = parsed.url.toString();
  const base = import.meta.env.BASE_URL || "/";
  const readers = [`${base}api/read?url=${encodeURIComponent(target)}`];
  if (mayProxy(target)) readers.push(`${PROXY}${encodeURIComponent(target)}`);
  for (const reader of readers) {
    const html = await pullHtml(reader);
    if (!html) continue;
    const recipe = recipeFromHtml(html, target);
    if (recipe.recipeDetected) return recipe;
  }
  return null;
}

export async function searchRecipes(query: string): Promise<RecipeHit[]> {
  const phrase = searchPhrase(query);
  if (!phrase || phrase.startsWith("http")) return [];
  const base = import.meta.env.BASE_URL || "/";
  try {
    const response = await fetch(`${base}api/search?q=${encodeURIComponent(phrase)}`, { signal: AbortSignal.timeout(12000) });
    const type = response.headers.get("content-type") || "";
    if (response.ok && type.includes("json")) {
      const data = (await response.json()) as { results?: RecipeHit[] };
      if (Array.isArray(data.results) && data.results.length) return data.results;
    }
  } catch {
    /* a static copy of the app has no search API */
  }
  const bing = `https://www.bing.com/search?q=${encodeURIComponent(phrase)}&format=rss&count=10`;
  const xml = await pullHtml(`${PROXY}${encodeURIComponent(bing)}`);
  return xml ? hitsFromFeed(xml, phrase) : [];
}

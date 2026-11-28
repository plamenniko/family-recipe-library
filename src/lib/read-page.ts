import { decodeEntities, hitsFromFeed, searchPhrase, type RecipeHit } from "@/lib/recipe-search";
import { detectPlatform, isBlockedFetchHost, parseIngredientLine, parseRecipeText, recipeFromJsonLd, validateHttpUrl } from "../../functions/src/shared/extract";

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
  imageUrl: string;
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

function metaContent(html: string, key: string) {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const name = /(?:property|name|itemprop)=["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase() ?? "";
    if (name !== key) continue;
    const content = /content=["']([^"']+)["']/i.exec(tag)?.[1] ?? "";
    if (content) return decode(content);
  }
  return "";
}

function firstHttp(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return /^https?:\/\//i.test(value) ? value : "";
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = firstHttp(item);
      if (found) return found;
    }
    return "";
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    return firstHttp(record.url) || firstHttp(record.contentUrl);
  }
  return "";
}

function imageFromRecipe(node: unknown): string {
  if (!node) return "";
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = imageFromRecipe(item);
      if (found) return found;
    }
    return "";
  }
  if (typeof node !== "object") return "";
  const record = node as Record<string, unknown>;
  const types = (Array.isArray(record["@type"]) ? record["@type"] : [record["@type"]]).map((item) => String(item).toLowerCase());
  if (types.includes("recipe")) {
    const found = firstHttp(record.image);
    if (found) return found;
  }
  if (Array.isArray(record["@graph"])) return imageFromRecipe(record["@graph"]);
  return "";
}

function usablePhoto(url: string) {
  if (!url) return "";
  if (/(^|[^\w])(logo|icon|sprite|favicon|avatar|badge|emoji|pixel|spacer)([^\w]|$)/i.test(url)) return "";
  if (/1x1|blank\.gif|spacer\.gif/i.test(url)) return "";
  return url;
}

function itempropImage(html: string) {
  const meta = /<meta[^>]+itemprop=["']image["'][^>]*>/i.exec(html)?.[0] ?? "";
  const content = /content=["']([^"']+)["']/i.exec(meta)?.[1] ?? "";
  if (content) return decode(content);
  const img = /<img[^>]+itemprop=["']image["'][^>]*>/i.exec(html)?.[0] ?? "";
  return decode(/src=["']([^"']+)["']/i.exec(img)?.[1] ?? "");
}

function dishImageUrl(html: string, pageUrl: string) {
  let fromLinked = "";
  const blocks = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const block of blocks) {
    try {
      fromLinked = imageFromRecipe(JSON.parse(block[1]));
      if (fromLinked) break;
    } catch {
      /* ignore broken json-ld */
    }
  }
  const raw =
    usablePhoto(fromLinked) ||
    usablePhoto(itempropImage(html)) ||
    usablePhoto(metaContent(html, "og:image")) ||
    usablePhoto(metaContent(html, "twitter:image"));
  if (!raw) return "";
  try {
    const url = new URL(raw, pageUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.toString();
  } catch {
    return "";
  }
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
  const imageUrl = dishImageUrl(html, pageUrl);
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
      imageUrl,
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
      imageUrl,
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
    imageUrl,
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
const MEALS = "https://www.themealdb.com/api/json/v1/1/";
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

async function pullHtml(reader: string): Promise<{ html: string; embed: "allow" | "block" | "unknown" } | null> {
  try {
    const response = await fetch(reader, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) return null;
    const embed = embedFromHeaders(response.headers);
    const type = response.headers.get("content-type") || "";
    if (type.includes("json")) {
      const data = (await response.json()) as { contents?: string };
      if (typeof data.contents === "string" && data.contents.includes("<") && !isAppShell(data.contents)) {
        return { html: data.contents.slice(0, 400_000), embed };
      }
      return null;
    }
    if (type.startsWith("video/") || type.startsWith("audio/")) return null;
    const html = (await response.text()).slice(0, 400_000);
    if (!html.includes("<") || isAppShell(html)) return null;
    const marked = /^<!--frl-embed:(allow|block)-->/.exec(html)?.[1] as "allow" | "block" | undefined;
    return { html, embed: marked ?? embed };
  } catch {
    return null;
  }
}

function embedFromHeaders(headers: Headers): "allow" | "block" | "unknown" {
  const marked = (headers.get("x-embed-frame") || "").toLowerCase();
  if (marked === "allow" || marked === "block") return marked;
  const xfo = (headers.get("x-frame-options") || "").toLowerCase();
  if (/deny|sameorigin|allow-from/.test(xfo)) return "block";
  const csp = (headers.get("content-security-policy") || "").toLowerCase();
  const ancestors = /frame-ancestors\s+([^;]+)/.exec(csp)?.[1] ?? "";
  if (ancestors) return ancestors.includes("*") ? "allow" : "block";
  return "unknown";
}

export async function openRecipePage(pageUrl: string): Promise<{ recipe: ReadRecipe | null; embed: "allow" | "block" | "unknown" }> {
  const parsed = validateHttpUrl(pageUrl);
  if (!parsed.ok || isSearchPage(parsed.url.toString()) || isBlockedFetchHost(parsed.url.hostname)) {
    return { recipe: null, embed: "unknown" };
  }
  const target = parsed.url.toString();
  const mealId = /^https:\/\/www\.themealdb\.com\/meal\/(\d+)$/.exec(target)?.[1];
  if (mealId) {
    const recipe = await recipeFromMeal(mealId);
    return { recipe, embed: "block" };
  }
  const base = import.meta.env.BASE_URL || "/";
  const readers = [`${base}api/read?url=${encodeURIComponent(target)}`];
  if (mayProxy(target)) readers.push(`${PROXY}${encodeURIComponent(target)}`);
  for (const reader of readers) {
    const pulled = await pullHtml(reader);
    if (!pulled) continue;
    const recipe = recipeFromHtml(pulled.html, target);
    const embed = pulled.embed === "allow" && reader.startsWith(PROXY) ? "unknown" : pulled.embed;
    return { recipe: recipe.recipeDetected ? recipe : null, embed };
  }
  return { recipe: null, embed: "unknown" };
}

export async function readRecipePage(pageUrl: string): Promise<ReadRecipe | null> {
  const opened = await openRecipePage(pageUrl);
  return opened.recipe;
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
  const web = xml ? hitsFromFeed(xml.html, phrase) : [];
  const meals = await mealHits(phrase);
  const seen = new Set(web.map((hit) => hit.url));
  return [...web, ...meals.filter((hit) => !seen.has(hit.url))].slice(0, 8);
}

async function mealHits(phrase: string): Promise<RecipeHit[]> {
  const word = phrase.replace(/\brecipe\b/gi, "").trim();
  if (word.length < 3) return [];
  try {
    const response = await fetch(`${MEALS}search.php?s=${encodeURIComponent(word)}`, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) return [];
    const data = (await response.json()) as { meals?: { idMeal?: string; strMeal?: string }[] | null };
    if (!Array.isArray(data.meals)) return [];
    return data.meals.slice(0, 8).flatMap((meal) => {
      if (!meal.idMeal || !meal.strMeal) return [];
      return [{ title: meal.strMeal, url: `https://www.themealdb.com/meal/${meal.idMeal}` }];
    });
  } catch {
    return [];
  }
}

async function recipeFromMeal(id: string): Promise<ReadRecipe | null> {
  try {
    const response = await fetch(`${MEALS}lookup.php?i=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) return null;
    const data = (await response.json()) as { meals?: Record<string, string | null>[] | null };
    const meal = data.meals?.[0];
    if (!meal?.strMeal) return null;
    const ingredients = [];
    for (let index = 1; index <= 20; index += 1) {
      const name = (meal[`strIngredient${index}`] || "").trim();
      const measure = (meal[`strMeasure${index}`] || "").trim();
      if (!name) continue;
      ingredients.push(parseIngredientLine(`${measure} ${name}`.trim()));
    }
    const steps = (meal.strInstructions || "")
      .split(/\r?\n+/)
      .map((line) => line.replace(/^\d+[.)]\s*/, "").trim())
      .filter((line) => line.length > 2);
    if (!usefulRecipe(meal.strMeal, ingredients, steps)) return null;
    return {
      ok: true,
      title: meal.strMeal,
      description: meal.strCategory || "",
      ingredients: ingredients.filter((item) => item.name),
      steps,
      prepMinutes: null,
      cookMinutes: null,
      servings: null,
      recipeDetected: true,
      platform: "themealdb.com",
      imageUrl: meal.strMealThumb || "",
    };
  } catch {
    return null;
  }
}

function shrinkBlob(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      const max = 960;
      const scale = Math.min(1, max / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext("2d");
      URL.revokeObjectURL(url);
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      let quality = 0.72;
      let data = canvas.toDataURL("image/jpeg", quality);
      while (data.length > 170_000 && quality > 0.4) {
        quality -= 0.08;
        data = canvas.toDataURL("image/jpeg", quality);
      }
      resolve(data.length > 180_000 ? null : data);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    image.src = url;
  });
}

export async function loadDishPhoto(imageUrl: string): Promise<string | null> {
  const parsed = validateHttpUrl(imageUrl);
  if (!parsed.ok || isBlockedFetchHost(parsed.url.hostname)) return null;
  const target = parsed.url.toString();
  if (!mayProxy(target)) return null;
  const base = import.meta.env.BASE_URL || "/";
  const readers = [`${base}api/image?url=${encodeURIComponent(target)}`];
  readers.push(`${PROXY}${encodeURIComponent(target)}`);
  for (const reader of readers) {
    try {
      const response = await fetch(reader, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) continue;
      const type = response.headers.get("content-type") || "";
      if (!type.startsWith("image/")) continue;
      const blob = await response.blob();
      if (blob.size < 64 || blob.size > 8_000_000) continue;
      const shrunk = await shrinkBlob(blob);
      if (shrunk) return shrunk;
    } catch {
      /* try the next reader */
    }
  }
  return null;
}

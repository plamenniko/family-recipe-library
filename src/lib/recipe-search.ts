export type RecipeHit = { title: string; url: string };

const SKIP = [
  "youtube.com",
  "youtu.be",
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "pinterest.com",
  "bing.com",
  "microsoft.com",
  "wikipedia.org",
  "britannica.com",
  "healthline.com",
  "webmd.com",
  "merriam-webster.com",
  "dictionary.com",
  "imdb.com",
  "amazon.com",
  "ebay.com",
  "mayoclinic.org",
  "medicalnewstoday.com",
];

const WORD_FIXES: [RegExp, string][] = [
  [/\bstake\b/gi, "steak"],
  [/\bgulash\b/gi, "goulash"],
  [/\bgulasch\b/gi, "goulash"],
  [/\bbanitza\b/gi, "banitsa"],
  [/\bbanica\b/gi, "banitsa"],
  [/\brecipie\b/gi, "recipe"],
  [/\brecepie\b/gi, "recipe"],
  [/\bspagetti\b/gi, "spaghetti"],
  [/\bspagheti\b/gi, "spaghetti"],
];

export function decodeEntities(value: string) {
  return value
    .replace(/&#(\d+);/g, (all, digits: string) => {
      const code = Number(digits);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    })
    .replace(/&#x([0-9a-f]+);/gi, (all, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    })
    .replace(/\u0026nbsp;/g, " ")
    .replace(/\u0026amp;/g, "\u0026")
    .replace(/\u0026quot;/g, '"')
    .replace(/\u0026#39;/g, "'")
    .replace(/\u0026apos;/g, "'")
    .replace(/\u0026lt;/g, "<")
    .replace(/\u0026gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeBingUrl(href: string): string {
  const raw = href.replace(/\u0026amp;/g, "\u0026");
  try {
    const url = new URL(raw, "https://www.bing.com");
    const token = url.searchParams.get("u");
    if (token?.startsWith("a1")) {
      const body = token.slice(2);
      const pad = "=".repeat((4 - (body.length % 4)) % 4);
      const decoded = atob(body + pad);
      if (decoded.startsWith("http")) return decoded;
    }
    if (raw.startsWith("http") && !raw.includes("bing.com/")) return raw;
  } catch {
    /* ignore a broken result link */
  }
  return "";
}

export function hitsFromBing(html: string): RecipeHit[] {
  const hits: RecipeHit[] = [];
  const seen = new Set<string>();
  const pattern = /<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(pattern)) {
    const url = decodeBingUrl(match[1]);
    const title = decodeEntities(match[2].replace(/<[^>]+>/g, " "));
    if (!url.startsWith("http") || !title || seen.has(url)) continue;
    let host = "";
    try {
      host = new URL(url).hostname.replace(/^www\./, "");
    } catch {
      continue;
    }
    if (SKIP.some((item) => host === item || host.endsWith(`.${item}`))) continue;
    seen.add(url);
    hits.push({ title, url });
    if (hits.length >= 8) break;
  }
  return orderRecipeHits(hits);
}

function scoreHit(hit: RecipeHit) {
  let score = 0;
  const title = hit.title.toLowerCase();
  let path = "";
  try {
    path = new URL(hit.url).pathname.toLowerCase();
  } catch {
    return -100;
  }
  if (/\brecipe\b/.test(title) && !/\brecipes\b/.test(title)) score += 6;
  if (/\b(recipes|collection|dinners|ideas)\b/.test(title)) score -= 5;
  if (/\/recipe\/|[-/]recipe\/?$/.test(path)) score += 4;
  if (/\/collection\/|\/recipes\/?$|\/recipe-ideas\//.test(path)) score -= 6;
  if (path.split("/").filter(Boolean).length <= 1) score -= 3;
  return score;
}

export function orderRecipeHits(hits: RecipeHit[]) {
  return [...hits].sort((a, b) => scoreHit(b) - scoreHit(a));
}

export function searchPhrase(input: string) {
  let text = input.trim();
  if (!text || /^https?:\/\//i.test(text)) return text;
  for (const [pattern, word] of WORD_FIXES) text = text.replace(pattern, word);
  return /recipe/i.test(text) ? text : `${text} recipe`;
}

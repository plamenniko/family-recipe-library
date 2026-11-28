import { recipeFromHtml, type ReadRecipe } from "./read-page";

export type SearchHit = {
  title: string;
  url: string;
  snippet: string;
  site: string;
};

const CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const SKIP_HOST =
  /(?:^|\.)(?:wikipedia\.org|youtube\.com|youtu\.be|facebook\.com|fb\.com|fb\.watch|instagram\.com|tiktok\.com|pinterest\.[a-z.]+|x\.com|twitter\.com|reddit\.com|quora\.com|google\.[a-z.]+|gstatic\.com|bing\.com|microsoft\.com|duckduckgo\.com|msn\.com)$/i;

function decode(value: string) {
  let text = value;
  for (let pass = 0; pass < 3; pass += 1) {
    const next = text
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/&/g, "&")
      .replace(/"/g, '"')
      .replace(/&#39;|'/g, "'")
      .replace(/</g, "<")
      .replace(/>/g, ">")
      .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)));
    if (next === text) break;
    text = next;
  }
  return text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function tagText(block: string, tag: string) {
  const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i").exec(block);
  return match ? decode(match[1]) : "";
}

export function publicPageUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "0.0.0.0" ||
    host === "::1" ||
    /^(127\.|10\.|0\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)
  ) {
    return null;
  }
  if (/(^|\.)bing\.com$/.test(host) || /(^|\.)google\./.test(host) || host.includes("duckduckgo.")) return null;
  return url;
}

function remember(hits: SearchHit[], seen: Set<string>, hit: SearchHit) {
  if (hits.length >= 8) return;
  let url: URL;
  try {
    url = new URL(hit.url);
  } catch {
    return;
  }
  if (SKIP_HOST.test(url.hostname)) return;
  const key = `${url.hostname.replace(/^www\./, "")}${url.pathname}`.replace(/\/$/, "");
  if (seen.has(key)) return;
  seen.add(key);
  hits.push({
    title: hit.title.replace(/\s+/g, " ").trim(),
    url: url.toString(),
    snippet: hit.snippet.replace(/\s+/g, " ").trim(),
    site: url.hostname.replace(/^www\./, ""),
  });
}

async function searchGoogleCustom(query: string): Promise<SearchHit[]> {
  const key = process.env.GOOGLE_CSE_KEY || process.env.GOOGLE_API_KEY || "";
  const cx = process.env.GOOGLE_CSE_CX || process.env.GOOGLE_CSE_ID || "";
  if (!key || !cx) return [];
  const endpoint = new URL("https://www.googleapis.com/customsearch/v1");
  endpoint.searchParams.set("key", key);
  endpoint.searchParams.set("cx", cx);
  endpoint.searchParams.set("q", `${query} recipe`);
  endpoint.searchParams.set("num", "8");
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return [];
  const data = (await response.json()) as { items?: { title?: string; link?: string; snippet?: string }[] };
  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  for (const item of data.items ?? []) {
    const url = publicPageUrl(item.link ?? "");
    if (!url || !item.title) continue;
    remember(hits, seen, { title: item.title, url: url.toString(), snippet: item.snippet ?? "", site: url.hostname });
  }
  return hits;
}

function hitsFromGoogleHtml(html: string): SearchHit[] {
  if (/unusual traffic|detected unusual|enablejs|please click/i.test(html) && !html.includes("/url?q=")) return [];
  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(/\/url\?q=(https?:\/\/[^&"'<]+)/gi)) {
    const raw = decodeURIComponent(match[1].replace(/&/g, "&"));
    const url = publicPageUrl(raw);
    if (!url) continue;
    const slug = decodeURIComponent(url.pathname).split("/").filter(Boolean).pop() ?? url.hostname;
    remember(hits, seen, {
      title: slug.replace(/[-_]+/g, " "),
      url: url.toString(),
      snippet: "",
      site: url.hostname,
    });
  }
  return hits;
}

async function searchGoogleHtml(query: string): Promise<SearchHit[]> {
  const response = await fetch(
    `https://www.google.com/search?q=${encodeURIComponent(`${query} recipe`)}&hl=en&gl=us&num=10&pws=0&gbv=1`,
    {
      redirect: "follow",
      signal: AbortSignal.timeout(7000),
      headers: {
        "user-agent": CHROME,
        accept: "text/html",
        "accept-language": "en-US,en;q=0.9",
        cookie: "CONSENT=YES+cb.20210720-07-p0.en+FX+410",
      },
    },
  );
  if (!response.ok) return [];
  return hitsFromGoogleHtml(await response.text());
}

async function searchWeb(query: string): Promise<SearchHit[]> {
  const response = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(`${query} recipe`)}&format=rss&count=12`, {
    redirect: "follow",
    signal: AbortSignal.timeout(10000),
    headers: {
      "user-agent": CHROME,
      accept: "application/rss+xml, application/xml, text/xml, */*",
    },
  });
  if (!response.ok) return [];
  const xml = await response.text();
  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  for (const item of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const block = item[1];
    const title = tagText(block, "title");
    const link = tagText(block, "link");
    const snippet = tagText(block, "description");
    const url = publicPageUrl(link);
    if (!url || !title) continue;
    remember(hits, seen, { title, url: url.toString(), snippet, site: url.hostname });
  }
  return hits;
}

export async function searchRecipePages(query: string): Promise<SearchHit[]> {
  const phrase = query.replace(/\s+/g, " ").trim();
  try {
    const custom = await searchGoogleCustom(phrase);
    if (custom.length) return custom;
  } catch {
    /* Google's API key is optional */
  }
  try {
    const htmlHits = await searchGoogleHtml(phrase);
    if (htmlHits.length) return htmlHits;
  } catch {
    /* Google's HTML search refuses many servers */
  }
  try {
    return await searchWeb(phrase);
  } catch {
    return [];
  }
}

function pageImage(html: string, page: URL) {
  const tag =
    html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]*>/i)?.[0] ??
    html.match(/<meta[^>]+name=["']og:image["'][^>]*>/i)?.[0];
  const content = tag ? /content=["']([^"']+)["']/i.exec(tag)?.[1] : "";
  if (!content) return null;
  try {
    const image = new URL(decode(content), page);
    if (image.protocol !== "http:" && image.protocol !== "https:") return null;
    return image.toString();
  } catch {
    return null;
  }
}

export async function importRecipePage(pageUrl: string): Promise<{ recipe: ReadRecipe; image: string | null } | null> {
  const page = publicPageUrl(pageUrl);
  if (!page) return null;
  const response = await fetch(page, {
    redirect: "follow",
    signal: AbortSignal.timeout(14000),
    headers: {
      "user-agent": CHROME,
      accept: "text/html,application/xhtml+xml",
      "accept-language": "en-US,en;q=0.9",
    },
  });
  const type = response.headers.get("content-type") || "";
  if (!response.ok || type.startsWith("video/") || type.startsWith("audio/")) return null;
  const html = (await response.text()).slice(0, 1_200_000);
  const recipe = recipeFromHtml(html, page.toString());
  if (!recipe.recipeDetected || (recipe.ingredients.length === 0 && recipe.steps.length === 0)) return null;
  const image = recipe.imageUrl || pageImage(html, page);
  return { recipe, image };
}

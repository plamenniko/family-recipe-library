import { createFileRoute } from "@tanstack/react-router";
import { isBlockedFetchHost, validateHttpUrl } from "../../../functions/src/shared/extract";

function embedFrame(xfo: string, csp: string) {
  if (/deny|sameorigin|allow-from/i.test(xfo)) return "block";
  const ancestors = /frame-ancestors\s+([^;]+)/i.exec(csp)?.[1]?.toLowerCase() ?? "";
  if (!ancestors) return "allow";
  if (ancestors.includes("*")) return "allow";
  return "block";
}

export const Route = createFileRoute("/api/read")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const target = new URL(request.url).searchParams.get("url") ?? "";
        const parsed = validateHttpUrl(target);
        if (!parsed.ok || isBlockedFetchHost(parsed.url.hostname)) {
          return new Response("blocked", { status: 400 });
        }
        try {
          const response = await fetch(parsed.url, {
            redirect: "follow",
            signal: AbortSignal.timeout(8000),
            headers: {
              accept: "text/html,application/xhtml+xml",
              "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
            },
          });
          const finalHost = new URL(response.url).hostname;
          if (isBlockedFetchHost(finalHost)) return new Response("blocked", { status: 400 });
          const type = response.headers.get("content-type") || "";
          if (type.startsWith("video/") || type.startsWith("audio/")) {
            return new Response("media", { status: 415 });
          }
          const embed = embedFrame(response.headers.get("x-frame-options") ?? "", response.headers.get("content-security-policy") ?? "");
          const html = `<!--frl-embed:${embed}-->` + (await response.text()).slice(0, 1_200_000);
          return new Response(html, {
            headers: {
              "content-type": "text/html; charset=utf-8",
              "cache-control": "no-store",
            },
          });
        } catch {
          return new Response("failed", { status: 502 });
        }
      },
    },
  },
});

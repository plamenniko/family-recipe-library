import { createFileRoute } from "@tanstack/react-router";
import { hitsFromFeed, searchPhrase } from "@/lib/recipe-search";

export const Route = createFileRoute("/api/search")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const phrase = searchPhrase(new URL(request.url).searchParams.get("q") ?? "").slice(0, 160);
        if (!phrase || phrase.startsWith("http")) {
          return Response.json({ results: [] });
        }
        try {
          const response = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(phrase)}&format=rss&count=10`, {
            redirect: "follow",
            signal: AbortSignal.timeout(8000),
            headers: {
              accept: "application/rss+xml, application/xml, text/xml, */*",
              "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
            },
          });
          if (!response.ok) return Response.json({ results: [] }, { status: 502 });
          const xml = (await response.text()).slice(0, 200_000);
          return Response.json({ results: hitsFromFeed(xml, phrase) });
        } catch {
          return Response.json({ results: [] }, { status: 502 });
        }
      },
    },
  },
});

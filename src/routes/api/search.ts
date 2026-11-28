import { createFileRoute } from "@tanstack/react-router";
import { searchRecipePages } from "@/lib/web-search.server";

export const Route = createFileRoute("/api/search")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const query = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 120);
        if (query.length < 2 || /^https?:/i.test(query)) {
          return Response.json({ results: [] });
        }
        try {
          const results = await searchRecipePages(query);
          return Response.json({ results });
        } catch {
          return Response.json({ results: [] }, { status: 502 });
        }
      },
    },
  },
});

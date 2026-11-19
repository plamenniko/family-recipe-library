import { createFileRoute } from "@tanstack/react-router";
import { LibraryPage, PrivateOnly } from "@/components/private-pages";

export const Route = createFileRoute("/library")({
  validateSearch: (search: Record<string, unknown>) => ({
    category: typeof search.category === "string" ? search.category : "",
  }),
  component: function LibraryRoute() {
    const { category } = Route.useSearch();
    return (
      <PrivateOnly>
        <LibraryPage category={category} />
      </PrivateOnly>
    );
  },
});

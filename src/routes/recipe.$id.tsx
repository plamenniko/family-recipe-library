import { createFileRoute } from "@tanstack/react-router";
import { PrivateOnly, RecipePage } from "@/components/private-pages";

export const Route = createFileRoute("/recipe/$id")({
  component: function RecipeRoute() {
    const { id } = Route.useParams();
    return (
      <PrivateOnly>
        <RecipePage id={id} />
      </PrivateOnly>
    );
  },
});

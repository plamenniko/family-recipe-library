import { createFileRoute } from "@tanstack/react-router";
import { PrivateOnly, SharedPage } from "@/components/private-pages";

export const Route = createFileRoute("/shared/$id")({
  component: function SharedRoute() {
    const { id } = Route.useParams();
    return (
      <PrivateOnly>
        <SharedPage id={id} />
      </PrivateOnly>
    );
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/public-pages";

export const Route = createFileRoute("/legal/$doc")({
  component: function Legal() {
    const { doc } = Route.useParams();
    return <LegalPage doc={doc} />;
  },
});

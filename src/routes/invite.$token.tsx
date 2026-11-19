import { createFileRoute } from "@tanstack/react-router";
import { InvitePage } from "@/components/public-pages";

export const Route = createFileRoute("/invite/$token")({
  component: function Invite() {
    const { token } = Route.useParams();
    return <InvitePage token={token} />;
  },
});

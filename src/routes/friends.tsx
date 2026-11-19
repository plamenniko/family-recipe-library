import { createFileRoute } from "@tanstack/react-router";
import { FriendsPage, PrivateOnly } from "@/components/private-pages";

export const Route = createFileRoute("/friends")({
  component: () => (
    <PrivateOnly>
      <FriendsPage />
    </PrivateOnly>
  ),
});

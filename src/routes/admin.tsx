import { createFileRoute } from "@tanstack/react-router";
import { AdminPage, PrivateOnly } from "@/components/private-pages";

export const Route = createFileRoute("/admin")({
  component: () => (
    <PrivateOnly>
      <AdminPage />
    </PrivateOnly>
  ),
});

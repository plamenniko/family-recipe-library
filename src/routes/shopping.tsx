import { createFileRoute } from "@tanstack/react-router";
import { PrivateOnly, ShoppingPage } from "@/components/private-pages";

export const Route = createFileRoute("/shopping")({
  component: () => (
    <PrivateOnly>
      <ShoppingPage />
    </PrivateOnly>
  ),
});

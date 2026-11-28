import { createFileRoute } from "@tanstack/react-router";
import { PlanPage, PrivateOnly } from "@/components/private-pages";

export const Route = createFileRoute("/plan")({
  component: () => (
    <PrivateOnly>
      <PlanPage />
    </PrivateOnly>
  ),
});

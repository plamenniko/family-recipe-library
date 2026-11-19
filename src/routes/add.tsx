import { createFileRoute } from "@tanstack/react-router";
import { AddPage, PrivateOnly } from "@/components/private-pages";

export const Route = createFileRoute("/add")({
  component: () => (
    <PrivateOnly>
      <AddPage />
    </PrivateOnly>
  ),
});

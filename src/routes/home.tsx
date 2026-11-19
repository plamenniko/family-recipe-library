import { createFileRoute } from "@tanstack/react-router";
import { HomePage, PrivateOnly } from "@/components/private-pages";

export const Route = createFileRoute("/home")({
  component: () => (
    <PrivateOnly>
      <HomePage />
    </PrivateOnly>
  ),
});

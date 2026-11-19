import { createFileRoute } from "@tanstack/react-router";
import { PrivateOnly, SettingsPage } from "@/components/private-pages";

export const Route = createFileRoute("/settings")({
  component: () => (
    <PrivateOnly>
      <SettingsPage />
    </PrivateOnly>
  ),
});

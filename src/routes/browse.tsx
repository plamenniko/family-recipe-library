import { createFileRoute } from "@tanstack/react-router";
import { PrivateOnly } from "@/components/private-pages";
import { WebBrowser } from "@/components/web-browser";

export const Route = createFileRoute("/browse")({
  component: () => (
    <PrivateOnly>
      <WebBrowser />
    </PrivateOnly>
  ),
});

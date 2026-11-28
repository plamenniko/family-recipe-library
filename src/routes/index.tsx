import { createFileRoute } from "@tanstack/react-router";
import { HomePage, PrivateOnly } from "@/components/private-pages";
import { LandingPage } from "@/components/public-pages";
import { firebaseConfigured } from "@/lib/public-config";

export const Route = createFileRoute("/")({
  component: () =>
    firebaseConfigured() ? (
      <LandingPage />
    ) : (
      <PrivateOnly>
        <HomePage />
      </PrivateOnly>
    ),
});

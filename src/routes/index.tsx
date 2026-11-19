import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "@/components/public-pages";

export const Route = createFileRoute("/")({ component: LandingPage });

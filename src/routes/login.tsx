import { createFileRoute } from "@tanstack/react-router";
import { LoginPage } from "@/components/public-pages";

export const Route = createFileRoute("/login")({ component: LoginPage });

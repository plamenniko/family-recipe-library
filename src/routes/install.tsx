import { createFileRoute } from "@tanstack/react-router";
import { InstallPage } from "@/components/public-pages";

export const Route = createFileRoute("/install")({ component: InstallPage });

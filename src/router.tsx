import { createRouter } from "@tanstack/react-router";
import { AppErrorComponent } from "@/lib/error-component";
import { previewPathRewrite } from "@/lib/preview-path-prefix";
import { routeTree } from "./routeTree.gen";

function routerBase() {
  const base = import.meta.env.BASE_URL || "/";
  if (base === "/") return undefined;
  return base.endsWith("/") ? base.slice(0, -1) : base;
}

export function getRouter() {
  return createRouter({
    routeTree,
    basepath: routerBase(),
    rewrite: previewPathRewrite(),
    defaultErrorComponent: AppErrorComponent,
  });
}

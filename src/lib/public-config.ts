function env(name: keyof ImportMetaEnv) {
  return (import.meta.env[name] ?? "").trim();
}

export const publicConfig = {
  firebase: {
    apiKey: env("VITE_FIREBASE_API_KEY"),
    authDomain: env("VITE_FIREBASE_AUTH_DOMAIN"),
    projectId: env("VITE_FIREBASE_PROJECT_ID"),
    appId: env("VITE_FIREBASE_APP_ID"),
    storageBucket: env("VITE_FIREBASE_STORAGE_BUCKET"),
    messagingSenderId: env("VITE_FIREBASE_MESSAGING_SENDER_ID"),
  },
  functionsRegion: env("VITE_FIREBASE_FUNCTIONS_REGION") || "europe-west1",
  publicOrigin: env("VITE_PUBLIC_ORIGIN").replace(/\/$/, ""),
};

export function firebaseConfigured() {
  const cfg = publicConfig.firebase;
  return Boolean(cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId);
}

/** Real public HTTPS address only. Never invents a hostname and never uses localhost. */
export function publicSiteUrl(): string | null {
  const origin = publicConfig.publicOrigin;
  if (!origin.startsWith("https://")) return null;
  try {
    const host = new URL(origin).hostname;
    if (host === "localhost" || host.startsWith("127.")) return null;
  } catch {
    return null;
  }
  const base = import.meta.env.BASE_URL || "/";
  return `${origin}${base.startsWith("/") ? base : `/${base}`}`;
}

export function asset(path: string) {
  const base = import.meta.env.BASE_URL || "/";
  return `${base}${path.replace(/^\//, "")}`;
}

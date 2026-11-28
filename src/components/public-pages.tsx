import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { firebaseConfigured, publicSiteUrl, asset } from "@/lib/public-config";
import { useI18n } from "@/lib/i18n";
import { useAccount } from "@/lib/account";
import { Button, Field, inputClass, LangSwitch, Notice, PublicBar } from "@/components/bits";

const photos = [
  ["photos/banitsa.jpg", "Banitsa"],
  ["photos/zurek.jpg", "Żurek"],
  ["photos/cepelinai.jpg", "Cepelinai"],
  ["photos/crumble.jpg", "Crumble"],
];

export function LandingPage() {
  const { t } = useI18n();
  const configured = firebaseConfigured();
  return (
    <div className="min-h-screen bg-bg">
      <PublicBar />
      <main className="mx-auto max-w-6xl px-4 pb-16">
        <section className="grid items-end gap-8 py-8 md:grid-cols-[1.1fr_0.9fr]">
          <div>
            <p className="text-sm uppercase tracking-wide text-herb">{t("howTitle")}</p>
            <h1 className="mt-2 font-display text-5xl text-fg md:text-6xl">{t("tagline")}</h1>
            <p className="mt-4 max-w-xl text-lg text-muted">{t("intro")}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/home" className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-primary-fg">
                {t("openKitchen")}
              </Link>
              <Link to="/install" className="inline-flex min-h-11 items-center rounded-full border border-line bg-surface px-5">
                {t("navInstall")}
              </Link>
            </div>
          </div>
          <img src={asset(photos[0][0])} alt={photos[0][1]} className="h-72 w-full rounded-3xl object-cover shadow-card" />
        </section>
        <section className="grid gap-3 md:grid-cols-3">
          {[
            ["step1", "step1b"],
            ["step2", "step2b"],
            ["step3", "step3b"],
          ].map(([title, body]) => (
            <article key={title} className="rounded-3xl bg-surface p-5 shadow-card">
              <h2 className="font-display text-2xl">{t(title as "step1")}</h2>
              <p className="mt-2 text-muted">{t(body as "step1b")}</p>
            </article>
          ))}
        </section>
        <section className="mt-8">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {photos.slice(1).map(([src, alt]) => (
              <img key={src} src={asset(src)} alt={alt} className="h-40 w-full rounded-3xl object-cover" />
            ))}
            <div className="flex h-40 items-end rounded-3xl bg-accent p-4">
              <p className="text-sm text-muted">{t("photosCaption")}</p>
            </div>
          </div>
        </section>
        <section className="mt-8">
          {configured ? (
            <Notice title={t("closedTitle")} body={t("closedBody")} />
          ) : (
            <Notice title={t("configTitle")} body={t("configBody")} />
          )}
        </section>
        <footer className="mt-10 flex flex-wrap gap-4 text-sm text-muted">
          <Link to="/legal/$doc" params={{ doc: "privacy" }}>{t("privacyTitle")}</Link>
          <Link to="/legal/$doc" params={{ doc: "terms" }}>{t("termsTitle")}</Link>
          <Link to="/legal/$doc" params={{ doc: "copyright" }}>{t("copyTitle")}</Link>
        </footer>
      </main>
    </div>
  );
}

export function LoginPage() {
  const { t } = useI18n();
  const account = useAccount();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (account.phase === "active") window.location.assign(`${import.meta.env.BASE_URL}home`);
  }, [account.phase]);
  if (!firebaseConfigured() || account.phase === "unconfigured") {
    return (
      <div className="min-h-screen bg-bg">
        <PublicBar />
        <main className="mx-auto max-w-xl px-4">
          <Notice title={t("openKitchen")} body={t("localNote")} />
          <Link to="/home" className="mt-4 inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-primary-fg">
            {t("openKitchen")}
          </Link>
        </main>
      </div>
    );
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("permission"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="min-h-screen bg-bg">
      <PublicBar />
      <main className="mx-auto max-w-md px-4 pb-16">
        <h1 className="font-display text-4xl">{t("loginTitle")}</h1>
        <p className="mt-3 text-sm text-muted">{t("closedBody")}</p>
        <form
          className="mt-6 space-y-3 rounded-3xl bg-surface p-5 shadow-card"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const mod = await import("@/lib/firebase-client");
              await mod.emailSignIn(email, password);
            });
          }}
        >
          <Field label={t("email")}>
            <input className={inputClass} type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </Field>
          <Field label={t("password")}>
            <input className={inputClass} type="password" autoComplete="current-password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required />
          </Field>
          {message && <p className="text-sm text-danger">{message}</p>}
          <Button type="submit" disabled={busy} className="w-full">
            {t("signIn")}
          </Button>
          <Button
            type="button"
            tone="quiet"
            className="w-full"
            disabled={busy}
            onClick={() => void run(async () => (await import("@/lib/firebase-client")).googleSignIn())}
          >
            {t("google")}
          </Button>
          <button
            type="button"
            className="block text-sm text-muted"
            onClick={() =>
              void run(async () => {
                if (!email) {
                  setMessage(t("email"));
                  return;
                }
                await (await import("@/lib/firebase-client")).resetPassword(email);
                setMessage(t("resetSent"));
              })
            }
          >
            {t("forgot")}
          </button>
        </form>
      </main>
    </div>
  );
}

export function InvitePage({ token }: { token: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "expired" | "revoked" | "used" | "verify">("checking");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!firebaseConfigured()) return;
    void import("@/lib/firebase-client").then(async (mod) => {
      const result = await mod.callFn<{ ok: boolean; error?: string }>("validateInvitation", { token });
      if (!result || result.ok !== true) {
        const error = result && "error" in result ? result.error : "invalid";
        setState(error === "expired" || error === "revoked" || error === "used" ? error : "invalid");
        return;
      }
      setState("ready");
    });
  }, [token]);
  const copy = {
    checking: t("inviteChecking"),
    ready: t("inviteReady"),
    invalid: t("inviteInvalid"),
    expired: t("inviteExpired"),
    revoked: t("inviteRevoked"),
    used: t("inviteUsed"),
    verify: t("verifyWait"),
  }[state];
  return (
    <div className="min-h-screen bg-bg">
      <PublicBar />
      <main className="mx-auto max-w-md px-4 pb-16">
        <h1 className="font-display text-4xl">{t("inviteTitle")}</h1>
        {!firebaseConfigured() ? (
          <div className="mt-4"><Notice title={t("configTitle")} body={t("configBody")} /></div>
        ) : (
          <div className="mt-4 space-y-4 rounded-3xl bg-surface p-5 shadow-card">
            <p>{copy}</p>
            {state === "ready" && (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void (async () => {
                    const mod = await import("@/lib/firebase-client");
                    try {
                      await mod.emailRegister(email, password, name);
                      setState("verify");
                    } catch (error) {
                      setMessage(error instanceof Error ? error.message : t("permission"));
                    }
                  })();
                }}
              >
                <Field label={t("name")}><input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required /></Field>
                <Field label={t("email")}><input className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
                <Field label={t("password")}><input className={inputClass} type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
                <Button type="submit" className="w-full">{t("register")}</Button>
                <Button type="button" tone="quiet" className="w-full" onClick={() => void import("@/lib/firebase-client").then((m) => m.googleSignIn())}>{t("google")}</Button>
              </form>
            )}
            {(state === "verify" || state === "ready") && (
              <Button
                type="button"
                className="w-full"
                onClick={() =>
                  void import("@/lib/firebase-client").then(async (mod) => {
                    const result = await mod.callFn<{ ok: boolean; error?: string }>("consumeInvitation", { token, displayName: name });
                    if (result && "ok" in result && result.ok) window.location.assign(`${import.meta.env.BASE_URL}home`);
                    else setMessage(result && "error" in result && result.error ? result.error : t("inviteInvalid"));
                  })
                }
              >
                {t("inviteFinish")}
              </Button>
            )}
            {message && <p className="text-sm text-danger">{message}</p>}
          </div>
        )}
        <div className="mt-4"><LangSwitch /></div>
      </main>
    </div>
  );
}

export function InstallPage() {
  const { t } = useI18n();
  const site = publicSiteUrl();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!site) return;
    const canvas = document.querySelector<HTMLCanvasElement>("#install-qr");
    if (!canvas) return;
    void import("qrcode").then((QR) => QR.toCanvas(canvas, site, { margin: 1, width: 240 }));
  }, [site]);
  async function share() {
    if (!site) return;
    if (navigator.share) await navigator.share({ title: t("appName"), url: site });
  }
  function download() {
    const canvas = document.querySelector<HTMLCanvasElement>("#install-qr");
    if (!canvas) return;
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = "family-recipe-library-install.png";
    link.click();
  }
  return (
    <div className="min-h-screen bg-bg">
      <PublicBar />
      <main className="mx-auto max-w-3xl px-4 pb-16">
        <h1 className="font-display text-4xl">{t("installTitle")}</h1>
        <p className="mt-3 text-muted">{t("installLead")}</p>
        <div className="mt-6 space-y-3">
          {[t("android"), t("ios"), t("desktop"), t("other")].map((text) => (
            <p key={text} className="rounded-3xl bg-surface p-4 shadow-card">{text}</p>
          ))}
        </div>
        <section className="mt-6 rounded-3xl bg-surface p-5 shadow-card">
          <h2 className="font-display text-2xl">{t("qrTitle")}</h2>
          {site ? (
            <div className="mt-4 flex flex-col items-start gap-4">
              <canvas id="install-qr" className="rounded-2xl bg-surface" />
              <p className="break-all text-sm text-muted">{site}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" tone="quiet" onClick={() => void navigator.clipboard.writeText(site)}>{t("copy")}</Button>
                <Button type="button" tone="quiet" onClick={() => void share()}>{t("share")}</Button>
                <Button type="button" tone="quiet" onClick={() => window.print()}>{t("print")}</Button>
                <Button type="button" tone="quiet" onClick={download}>{t("download")}</Button>
                <Button type="button" tone="quiet" onClick={() => setOpen(true)}>{t("fullscreen")}</Button>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-muted">{t("qrMissing")}</p>
          )}
        </section>
        <p className="mt-4 text-sm text-muted">{t("closedBody")}</p>
      </main>
      {open && site && (
        <div className="fixed inset-0 z-30 grid place-items-center bg-bg p-6" role="dialog">
          <canvas id="install-qr-large" ref={(node) => { if (node) void import("qrcode").then((QR) => QR.toCanvas(node, site, { width: 320, margin: 1 })); }} />
          <Button type="button" className="mt-4" onClick={() => setOpen(false)}>{t("close")}</Button>
        </div>
      )}
    </div>
  );
}

export function LegalPage({ doc }: { doc: string }) {
  const { t } = useI18n();
  const title = doc === "terms" ? t("termsTitle") : doc === "copyright" ? t("copyTitle") : t("privacyTitle");
  const body = doc === "terms" ? t("termsBody") : doc === "copyright" ? t("copyBody") : t("privacyBody");
  return (
    <div className="min-h-screen bg-bg">
      <PublicBar />
      <main className="mx-auto max-w-3xl px-4 pb-16">
        <h1 className="font-display text-4xl">{title}</h1>
        <p className="mt-4 text-lg leading-relaxed">{body}</p>
      </main>
    </div>
  );
}

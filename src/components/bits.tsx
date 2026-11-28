import { Link, useRouterState } from "@tanstack/react-router";
import {
  BookOpen,
  CalendarDays,
  ChefHat,
  Globe,
  Plus,
  Settings,
  ShoppingBasket,
  Users,
  Shield,
} from "lucide-react";
import type { ReactNode } from "react";
import { useI18n, type CopyKey, type Lang } from "@/lib/i18n";
import { useAccount } from "@/lib/account";

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export function Button({
  children,
  tone = "primary",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "primary" | "quiet" | "danger" }) {
  return (
    <button
      {...props}
      className={cx(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition disabled:opacity-50",
        tone === "primary" && "bg-primary text-primary-fg",
        tone === "quiet" && "border border-line bg-surface text-fg",
        tone === "danger" && "bg-danger text-primary-fg",
        props.className,
      )}
    >
      {children}
    </button>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="text-muted">{label}</span>
      {children}
    </label>
  );
}

export const inputClass =
  "min-h-11 w-full rounded-2xl border border-line bg-surface px-3 text-fg outline-none";

export function LangSwitch() {
  const { lang, setLang } = useI18n();
  return (
    <select
      aria-label="Language"
      value={lang}
      onChange={(event) => setLang(event.target.value as Lang)}
      className="min-h-11 rounded-full border border-line bg-surface px-3 text-sm"
    >
      <option value="en">English</option>
      <option value="pl">Polski</option>
      <option value="bg">Български</option>
      <option value="lt">Lietuvių</option>
    </select>
  );
}

export function PublicBar() {
  const { t } = useI18n();
  return (
    <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-4">
      <Link to="/" className="font-display text-xl text-fg">
        {t("appName")}
      </Link>
      <div className="flex items-center gap-2">
        <LangSwitch />
        <Link to="/install" className="hidden min-h-11 items-center rounded-full px-3 text-sm sm:inline-flex">
          {t("navInstall")}
        </Link>
        <Link to="/login" className="inline-flex min-h-11 items-center rounded-full bg-primary px-4 text-sm text-primary-fg">
          {t("navLogin")}
        </Link>
      </div>
    </header>
  );
}

const links: { to: string; key: CopyKey; icon: typeof BookOpen }[] = [
  { to: "/home", key: "navHome", icon: ChefHat },
  { to: "/library", key: "navLibrary", icon: BookOpen },
  { to: "/add", key: "navAdd", icon: Plus },
  { to: "/browse", key: "navBrowse", icon: Globe },
  { to: "/shopping", key: "navShop", icon: ShoppingBasket },
  { to: "/plan", key: "navPlan", icon: CalendarDays },
  { to: "/friends", key: "navFriends", icon: Users },
  { to: "/settings", key: "navSettings", icon: Settings },
];

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const here = path === "/" ? "/home" : path;
  const account = useAccount();
  const items = account.profile?.role === "owner" ? [...links, { to: "/admin", key: "navAdmin" as const, icon: Shield }] : links;
  return (
    <div className="min-h-screen bg-bg text-fg">
      <div className="mx-auto grid max-w-6xl md:grid-cols-[220px_1fr]">
        <aside className="hidden border-r border-line px-4 py-6 md:block">
          <Link to="/home" className="font-display text-2xl">
            {t("appName")}
          </Link>
          <nav className="mt-8 space-y-1">
            {items.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={cx(
                  "flex min-h-11 items-center gap-2 rounded-2xl px-3 text-sm",
                  here === item.to ? "bg-accent text-fg" : "text-muted",
                )}
              >
                <item.icon className="size-4" />
                {t(item.key)}
              </Link>
            ))}
          </nav>
        </aside>
        <div className="min-w-0 px-4 pb-28 pt-4 md:pb-10">
          <div className="mb-3 flex justify-end">
            <LangSwitch />
          </div>
          {children}
        </div>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-20 flex overflow-x-auto border-t border-line bg-surface md:hidden">
        {links.map((item) => (
          <Link key={item.to} to={item.to} className="flex min-h-16 min-w-16 flex-1 flex-col items-center justify-center gap-1 text-xs">
            <item.icon className={cx("size-5", here === item.to ? "text-primary" : "text-muted")} />
            <span className={here === item.to ? "text-fg" : "text-muted"}>{t(item.key)}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}

export function Notice({ title, body }: { title: string; body: string }) {
  return (
    <section className="rounded-3xl border border-line bg-surface p-5 shadow-card">
      <h1 className="font-display text-3xl">{title}</h1>
      <p className="mt-3 max-w-xl text-muted">{body}</p>
    </section>
  );
}

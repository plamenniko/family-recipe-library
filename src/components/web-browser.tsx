import { useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button, Field, inputClass } from "@/components/bits";
import { useI18n } from "@/lib/i18n";
import { browserTarget, isSearchPage, loadDishPhoto, openRecipePage, searchRecipes, type ReadRecipe } from "@/lib/read-page";
import type { RecipeHit } from "@/lib/recipe-search";
import { blank, ImportReview, RecipeEditor, rid, useBook, type RecipeDoc } from "@/components/private-pages";

const CATEGORY_RULES: [RegExp, string][] = [
  [/\bbreakfast\b|\bpancake\b|\boatmeal\b|\bbanitsa\b/, "Breakfast"],
  [/\bsoup\b|\bstew\b|\bgoulash\b|\bbroth\b/, "Soups"],
  [/\bsalad\b/, "Salads"],
  [/\bcake\b|\bcookie\b|\bbrownie\b|\bdessert\b/, "Desserts"],
  [/\bbread\b|\bbaking\b|\bpastry\b/, "Baking"],
  [/\bfish\b|\bsalmon\b|\btuna\b|\bcod\b|\bshrimp\b/, "Fish"],
  [/\bchicken\b|\bbeef\b|\bpork\b|\blamb\b|\bsteak\b/, "Meat"],
  [/\bdrink\b|\bjuice\b|\bsmoothie\b|\bcocktail\b/, "Drinks"],
  [/\bvegan\b/, "Vegan"],
  [/\bvegetarian\b/, "Vegetarian"],
];

export function WebBrowser() {
  const { t, lang } = useI18n();
  const { saveRecipe } = useBook();
  const navigate = useNavigate();
  const [stage, setStage] = useState<"menu" | "add" | "search">("menu");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState("");
  const [embed, setEmbed] = useState<"allow" | "block" | "unknown" | "idle">("idle");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<RecipeDoc | null>(null);
  const [imported, setImported] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [pages, setPages] = useState<RecipeHit[]>([]);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const readToken = useRef(0);

  function toDraft(recipe: ReadRecipe, sourceUrl: string): RecipeDoc {
    const blob = `${recipe.title} ${recipe.ingredients.map((item) => item.name).join(" ")}`.toLowerCase();
    const category = CATEGORY_RULES.find(([pattern]) => pattern.test(blob))?.[1] ?? "Uncategorized";
    return {
      ...blank(),
      title: recipe.title,
      description: recipe.description,
      ingredients: recipe.ingredients.map((item) => ({ ...item, id: rid("ing"), optional: false })),
      steps: recipe.steps.map((step) => ({ id: rid("step"), text: step, note: "" })),
      prepMinutes: recipe.prepMinutes,
      cookMinutes: recipe.cookMinutes,
      servings: recipe.servings,
      category,
      sourceUrl: sourceUrl || null,
      sourcePlatform: recipe.platform,
      extractionStatus: "extracted",
      language: lang,
    };
  }

  async function readPage(target: string, token?: number): Promise<boolean> {
    const mine = token ?? ++readToken.current;
    setBusy(true);
    setNote("");
    setDraft(null);
    setImported(false);
    setFixing(false);
    setPage("");
    const opened = await openRecipePage(target);
    if (mine !== readToken.current) return false;
    setEmbed(opened.embed);
    if (!opened.recipe) {
      if (token === undefined) {
        setBusy(false);
        setNote(t("browseUnread"));
      }
      return false;
    }
    const recipe = opened.recipe;
    setDraft({ ...toDraft(recipe, target), imageData: null });
    setImported(true);
    setNote("");
    setBusy(false);
    const imageData = recipe.imageUrl ? (await loadDishPhoto(recipe.imageUrl)) || recipe.imageUrl : null;
    if (mine !== readToken.current) return true;
    if (imageData) setDraft((prev) => (prev ? { ...prev, imageData } : prev));
    return true;
  }

  function open() {
    const text = query.trim();
    if (!text) return;
    const target = browserTarget(text);
    if (!target) return;
    setPage("");
    setEmbed("idle");
    if (isSearchPage(target)) {
      const mine = ++readToken.current;
      setDraft(null);
      setImported(false);
      setFixing(false);
      setNote("");
      setPages([]);
      setBusy(true);
      void (async () => {
        try {
          const hits = await searchRecipes(text);
          if (mine !== readToken.current) return;
          setPages(hits);
          if (!hits.length) {
            setNote(t("webNoResults"));
            return;
          }
          for (const hit of hits) {
            if (await readPage(hit.url, mine)) return;
            if (mine !== readToken.current) return;
          }
          setNote(t("browseUnread"));
        } catch {
          if (mine === readToken.current) setNote(t("webNoResults"));
        } finally {
          if (mine === readToken.current) setBusy(false);
        }
      })();
      return;
    }
    void readPage(target);
  }

  function openHit(url: string) {
    setPage("");
    setEmbed("unknown");
    setDraft(null);
    setImported(false);
    void readPage(url);
  }

  async function save() {
    if (!draft) return;
    const problem = await saveRecipe(draft);
    if (!problem) void navigate({ to: "/recipe/$id", params: { id: draft.id } });
  }

  if (stage === "menu") {
    return (
      <div className="space-y-3">
        <h1 className="font-display text-4xl">{t("navBrowse")}</h1>
        <Button className="w-full" type="button" onClick={() => setStage("add")}>{t("addRecipeChoice")}</Button>
        <Button className="w-full" type="button" tone="quiet" onClick={() => void navigate({ to: "/library", search: { category: "" } })}>{t("cookbook")}</Button>
      </div>
    );
  }

  if (stage === "add") {
    return (
      <div className="space-y-3">
        <button type="button" className="min-h-11 text-sm text-muted" onClick={() => setStage("menu")}>{t("cancel")}</button>
        <h1 className="font-display text-4xl">{t("addRecipeChoice")}</h1>
        <Button className="w-full" type="button" onClick={() => setStage("search")}>{t("importWeb")}</Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <button type="button" className="min-h-11 text-sm text-muted" onClick={() => { setStage("add"); setDraft(null); setImported(false); }}>{t("cancel")}</button>
      <h1 className="font-display text-4xl">{t("importWeb")}</h1>
      <p className="text-sm text-muted">{t("browseHint")}</p>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          open();
        }}
      >
        <Field label={t("browsePlaceholder")}>
          <input className={inputClass} value={query} onChange={(event) => setQuery(event.target.value)} />
        </Field>
        <div className="flex gap-2 sm:items-end">
          <Button type="submit">{busy ? t("loading") : t("browseGo")}</Button>
        </div>
      </form>
      {note && <p className="text-sm text-muted">{note}</p>}
      {busy && <p className="text-sm text-muted">{t("webReading")}</p>}
      {pages.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-muted">{t("webResults")}</p>
          {pages.map((hit) => (
            <button
              key={hit.url}
              type="button"
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left"
              onClick={() => openHit(hit.url)}
            >
              <span>{hit.title}</span>
              <span className="shrink-0 text-sm text-muted">{hostOf(hit.url)}</span>
            </button>
          ))}
        </div>
      )}
      {embed === "block" && page === "" && query.startsWith("http") && (
        <div className="rounded-3xl border border-line bg-surface p-4">
          <p>{t("frameBlocked")}</p>
          <a className="mt-3 inline-flex min-h-11 items-center text-herb" href={query} target="_blank" rel="noreferrer">
            {t("openOriginal")}
          </a>
        </div>
      )}
      {embed === "block" && page && (
        <div className="rounded-3xl border border-line bg-surface p-4">
          <p>{t("frameBlocked")}</p>
          <a className="mt-3 inline-flex min-h-11 items-center text-herb" href={page} target="_blank" rel="noreferrer">
            {t("openOriginal")}
          </a>
        </div>
      )}
      {draft && imported && !fixing && (
        <ImportReview
          recipe={draft}
          onChange={setDraft}
          onFix={() => setFixing(true)}
          onSave={() => void save()}
          onCancel={() => { setImported(false); setFixing(false); }}
        />
      )}
      {draft && imported && fixing && (
        <div className="space-y-3">
          <RecipeEditor recipe={draft} onChange={setDraft} onSave={() => void save()} />
          <Button type="button" tone="quiet" onClick={() => setFixing(false)}>{t("cancel")}</Button>
        </div>
      )}
      {page && embed === "allow" && !imported && (
        <iframe
          ref={frameRef}
          title={t("browseTitle")}
          src={page}
          className="h-[42vh] w-full rounded-3xl border border-line bg-surface"
          onLoad={() => {
            const frame = frameRef.current;
            if (!frame || !page || isSearchPage(page)) return;
            try {
              const href = frame.contentWindow?.location.href ?? "";
              if (!href || href === "about:blank") setEmbed("block");
            } catch {
              setEmbed("allow");
            }
          }}
        />
      )}
    </div>
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

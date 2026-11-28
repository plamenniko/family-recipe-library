import { useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button, Field, inputClass } from "@/components/bits";
import { useI18n } from "@/lib/i18n";
import { browserTarget, isSearchPage, loadDishPhoto, readRecipePage, searchRecipes, type ReadRecipe } from "@/lib/read-page";
import type { RecipeHit } from "@/lib/recipe-search";
import { blank, ImportReview, RecipeEditor, rid, useBook, type RecipeDoc } from "@/components/private-pages";

export function WebBrowser() {
  const { t, lang } = useI18n();
  const { saveRecipe } = useBook();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState("https://www.google.com/search?igu=1&q=recipe");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<RecipeDoc | null>(null);
  const [fixing, setFixing] = useState(false);
  const [pages, setPages] = useState<RecipeHit[]>([]);
  const readToken = useRef(0);

  function toDraft(recipe: ReadRecipe, sourceUrl: string): RecipeDoc {
    return {
      ...blank(),
      title: recipe.title,
      description: recipe.description,
      ingredients: recipe.ingredients.map((item) => ({ ...item, id: rid("ing"), optional: false })),
      steps: recipe.steps.map((step) => ({ id: rid("step"), text: step, note: "" })),
      prepMinutes: recipe.prepMinutes,
      cookMinutes: recipe.cookMinutes,
      servings: recipe.servings,
      sourceUrl: sourceUrl || null,
      sourcePlatform: recipe.platform,
      extractionStatus: "extracted",
      language: lang,
    };
  }

  async function readPage(target: string) {
    const mine = ++readToken.current;
    setBusy(true);
    setNote("");
    setDraft(null);
    setFixing(false);
    const recipe = await readRecipePage(target);
    if (mine !== readToken.current) return;
    if (!recipe) {
      setBusy(false);
      setNote(t("browseUnread"));
      return;
    }
    const imageData = recipe.imageUrl ? await loadDishPhoto(recipe.imageUrl) : null;
    if (mine !== readToken.current) return;
    setDraft({ ...toDraft(recipe, target), imageData });
    setPages([]);
    setNote(t("browseGot"));
    setBusy(false);
  }

  function open() {
    const text = query.trim();
    if (!text) return;
    const target = browserTarget(text);
    if (!target) return;
    setPage(target);
    if (isSearchPage(target)) {
      readToken.current += 1;
      setDraft(null);
      setFixing(false);
      setBusy(false);
      setNote("");
      setPages([]);
      void searchRecipes(text).then((hits) => {
        setPages(hits);
      });
      return;
    }
    void readPage(target);
  }

  function openHit(url: string) {
    setQuery(url);
    setPage(url);
    void readPage(url);
  }

  async function save() {
    if (!draft) return;
    const problem = await saveRecipe(draft);
    if (!problem) void navigate({ to: "/recipe/$id", params: { id: draft.id } });
  }

  return (
    <div className="space-y-3">
      <h1 className="font-display text-4xl">{t("browseTitle")}</h1>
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
      <iframe title={t("browseTitle")} src={page} className="h-[58vh] w-full rounded-3xl border border-line bg-surface" />
      {!draft && pages.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-muted">{t("browseOpen")}</p>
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
      {draft && !fixing && (
        <ImportReview recipe={draft} onChange={setDraft} onFix={() => setFixing(true)} onSave={() => void save()} />
      )}
      {draft && fixing && <RecipeEditor recipe={draft} onChange={setDraft} onSave={() => void save()} />}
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

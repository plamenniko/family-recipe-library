import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button, Field, inputClass } from "@/components/bits";
import { useI18n } from "@/lib/i18n";
import { browserTarget, isSearchPage, readRecipePage, searchRecipes, type ReadRecipe } from "@/lib/read-page";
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

  async function extract(text: string, target: string) {
    setBusy(true);
    setNote("");
    setDraft(null);
    setFixing(false);
    if (target && !isSearchPage(target)) {
      const recipe = await readRecipePage(target);
      setBusy(false);
      if (!recipe) {
        setNote(t("browseUnread"));
        return;
      }
      setDraft(toDraft(recipe, target));
      setNote(t("browseGot"));
      return;
    }
    const results = await searchRecipes(text);
    for (const hit of results.slice(0, 4)) {
      const recipe = await readRecipePage(hit.url);
      if (recipe) {
        setDraft(toDraft(recipe, hit.url));
        setNote(t("browseGot"));
        setBusy(false);
        return;
      }
    }
    setBusy(false);
    setNote(t("browseUnread"));
  }

  function open() {
    const text = query.trim();
    if (!text) return;
    const target = browserTarget(text);
    if (!target) return;
    setPage(target);
    void extract(text, target);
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
          {draft && <Button type="button" onClick={() => void save()}>{t("save")}</Button>}
        </div>
      </form>
      {note && <p className="text-sm text-muted">{note}</p>}
      <iframe title={t("browseTitle")} src={page} className="h-[58vh] w-full rounded-3xl border border-line bg-surface" />
      {draft && !fixing && (
        <ImportReview recipe={draft} onChange={setDraft} onFix={() => setFixing(true)} onSave={() => void save()} />
      )}
      {draft && fixing && <RecipeEditor recipe={draft} onChange={setDraft} onSave={() => void save()} />}
    </div>
  );
}

import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button, Field, inputClass } from "@/components/bits";
import { useI18n } from "@/lib/i18n";
import { readRecipePage, searchRecipes, type ReadRecipe } from "@/lib/read-page";
import { validateHttpUrl } from "../../functions/src/shared/extract";
import type { RecipeHit } from "@/lib/recipe-search";
import { blank, rid, useBook, type RecipeDoc } from "@/components/private-pages";

export function WebBrowser() {
  const { t, lang } = useI18n();
  const { saveRecipe } = useBook();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [hits, setHits] = useState<RecipeHit[]>([]);
  const [found, setFound] = useState<ReadRecipe | null>(null);
  const [source, setSource] = useState("");

  async function openHit(hit: RecipeHit) {
    setBusy(true);
    setNote("");
    setFound(null);
    setSource(hit.url);
    const recipe = await readRecipePage(hit.url);
    setBusy(false);
    if (!recipe) {
      setNote(t("browseUnread"));
      return;
    }
    setFound(recipe);
    setNote(t("browseGot"));
  }

  async function find() {
    const text = query.trim();
    if (!text) return;
    setBusy(true);
    setNote("");
    setFound(null);
    setHits([]);
    const parsed = validateHttpUrl(text);
    if (parsed.ok) {
      setSource(parsed.url.toString());
      const recipe = await readRecipePage(parsed.url.toString());
      setBusy(false);
      if (!recipe) setNote(t("browseUnread"));
      else {
        setFound(recipe);
        setNote(t("browseGot"));
      }
      return;
    }
    const results = await searchRecipes(text);
    setHits(results);
    if (!results.length) {
      setBusy(false);
      setNote(t("browseUnread"));
      return;
    }
    for (const hit of results.slice(0, 6)) {
      const recipe = await readRecipePage(hit.url);
      if (recipe) {
        setSource(hit.url);
        setFound(recipe);
        setNote(t("browseGot"));
        setBusy(false);
        return;
      }
    }
    setBusy(false);
    setNote(t("browseUnread"));
  }

  async function save() {
    if (!found) return;
    const draft: RecipeDoc = {
      ...blank(),
      title: found.title,
      description: found.description,
      ingredients: found.ingredients.map((item) => ({ ...item, id: rid("ing"), optional: false })),
      steps: found.steps.map((step) => ({ id: rid("step"), text: step, note: "" })),
      prepMinutes: found.prepMinutes,
      cookMinutes: found.cookMinutes,
      servings: found.servings,
      sourceUrl: source || null,
      sourcePlatform: found.platform,
      extractionStatus: "extracted",
      language: lang,
    };
    const problem = await saveRecipe(draft);
    if (!problem) void navigate({ to: "/recipe/$id", params: { id: draft.id } });
  }

  return (
    <div className="space-y-4">
      <h1 className="font-display text-4xl">{t("browseTitle")}</h1>
      <p className="text-sm text-muted">{t("browseHint")}</p>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          void find();
        }}
      >
        <Field label={t("browsePlaceholder")}>
          <input className={inputClass} value={query} onChange={(event) => setQuery(event.target.value)} />
        </Field>
        <div className="sm:flex sm:items-end">
          <Button type="submit">{busy ? t("loading") : t("browseGo")}</Button>
        </div>
      </form>
      {note && <p className="text-sm text-muted">{note}</p>}
      {found && (
        <article className="rounded-3xl bg-surface p-4 shadow-card">
          <h2 className="font-display text-3xl">{found.title}</h2>
          {source && <p className="mt-1 text-sm text-muted">{source.replace(/^https?:\/\/(www\.)?/, "").split("/")[0]}</p>}
          {found.description && <p className="mt-2 text-muted">{found.description}</p>}
          <h3 className="mt-4 font-display text-xl">{t("ingredients")}</h3>
          <ul className="mt-2 space-y-1">
            {found.ingredients.map((item) => (
              <li key={`${item.quantity ?? ""}-${item.unit}-${item.name}`}>{[item.quantity, item.unit, item.name].filter(Boolean).join(" ")}</li>
            ))}
          </ul>
          <h3 className="mt-4 font-display text-xl">{t("steps")}</h3>
          <ol className="mt-2 list-decimal space-y-2 pl-5">
            {found.steps.map((step) => <li key={step}>{step}</li>)}
          </ol>
          <Button className="mt-5 w-full" type="button" onClick={() => void save()}>{t("browseSaveLibrary")}</Button>
        </article>
      )}
      {hits.length > 0 && (
        <section>
          <h2 className="font-display text-2xl">{t("browseOther")}</h2>
          <ul className="mt-2 space-y-2">
            {hits.map((hit) => (
              <li key={hit.url}>
                <button type="button" className="min-h-11 w-full rounded-2xl border border-line bg-surface px-3 text-left" onClick={() => void openHit(hit)}>
                  <span className="block">{hit.title}</span>
                  <span className="text-sm text-muted">{hit.url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0]}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

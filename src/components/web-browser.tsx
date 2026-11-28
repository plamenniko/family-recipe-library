import { useState } from "react";
import { Button, Field, inputClass } from "@/components/bits";
import { useI18n } from "@/lib/i18n";
import { browserTarget, isSearchPage, readRecipePage, type ReadRecipe } from "@/lib/read-page";
import { blank, rid, useBook, type RecipeDoc } from "@/components/private-pages";

export function WebBrowser() {
  const { t, lang } = useI18n();
  const { saveRecipe } = useBook();
  const [query, setQuery] = useState("banitsa recipe");
  const [page, setPage] = useState("https://www.google.com/search?igu=1&q=banitsa%20recipe");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<ReadRecipe | null>(null);

  function open() {
    const next = browserTarget(query);
    if (!next) return;
    setPage(next);
    setFound(null);
    setNote("");
    if (!isSearchPage(next)) void read(next);
  }

  async function read(target = browserTarget(query)) {
    setBusy(true);
    setNote("");
    setFound(null);
    if (!target || isSearchPage(target)) {
      setNote(t("browseNeedRecipe"));
      setBusy(false);
      return;
    }
    const recipe = await readRecipePage(target);
    setBusy(false);
    if (!recipe) {
      setNote(t("browseUnread"));
      return;
    }
    setFound(recipe);
    setNote(t("browseGot"));
  }

  async function save() {
    if (!found) return;
    const target = browserTarget(query);
    const draft: RecipeDoc = {
      ...blank(),
      title: found.title,
      description: found.description,
      ingredients: found.ingredients.map((item) => ({ ...item, id: rid("ing"), optional: false })),
      steps: found.steps.map((step) => ({ id: rid("step"), text: step, note: "" })),
      prepMinutes: found.prepMinutes,
      cookMinutes: found.cookMinutes,
      servings: found.servings,
      sourceUrl: target,
      sourcePlatform: found.platform,
      extractionStatus: "extracted",
      language: lang,
    };
    const problem = await saveRecipe(draft);
    if (!problem) window.location.assign(`${import.meta.env.BASE_URL}recipe/${draft.id}`);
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
          <Button type="submit">{t("browseGo")}</Button>
          <Button type="button" onClick={() => void read()}>{busy ? t("loading") : t("browseRead")}</Button>
          {found && <Button type="button" onClick={() => void save()}>{t("browseSaveLibrary")}</Button>}
        </div>
      </form>
      {note && <p className="text-sm text-muted">{note}</p>}
      {found && (
        <article className="rounded-3xl bg-surface p-4 shadow-card">
          <h2 className="font-display text-3xl">{found.title}</h2>
          {found.description && <p className="mt-2 text-muted">{found.description}</p>}
          <h3 className="mt-4 font-display text-xl">{t("ingredients")}</h3>
          <ul className="mt-2 space-y-1">
            {found.ingredients.map((item) => (
              <li key={`${item.quantity}-${item.name}`}>{[item.quantity, item.unit, item.name].filter(Boolean).join(" ")}</li>
            ))}
          </ul>
          <h3 className="mt-4 font-display text-xl">{t("steps")}</h3>
          <ol className="mt-2 list-decimal space-y-2 pl-5">
            {found.steps.map((step) => <li key={step}>{step}</li>)}
          </ol>
        </article>
      )}
      <iframe title={t("browseTitle")} src={page} className="h-[70vh] w-full rounded-3xl border border-line bg-surface" />
    </div>
  );
}

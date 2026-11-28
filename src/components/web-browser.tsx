import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Search } from "lucide-react";
import { Button, inputClass } from "@/components/bits";
import { useI18n } from "@/lib/i18n";
import type { ImportedRecipe, SearchHit } from "@/lib/web-search";
import { readRecipePage, searchRecipes } from "@/lib/read-page";
import { blank, CATEGORIES, rid, useBook, type RecipeDoc } from "@/components/private-pages";
import { parseIngredientLine, parseRecipeText } from "../../functions/src/shared/extract";

function looksLikeUrl(value: string) {
  return /^https?:\/\//i.test(value.trim());
}

function googleQuery(value: string) {
  try {
    const url = new URL(value.trim());
    if (!/(^|\.)google\./i.test(url.hostname)) return "";
    return (url.searchParams.get("q") ?? "").replace(/\s+recipe$/i, "").trim();
  } catch {
    return "";
  }
}

function lineOf(item: { quantity: string | null; unit: string; name: string; prep?: string }) {
  const base = [item.quantity, item.unit, item.name].filter(Boolean).join(" ");
  return item.prep ? `${base}, ${item.prep}` : base;
}

export function WebBrowser() {
  const { t, lang } = useI18n();
  const { saveRecipe } = useBook();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [opened, setOpened] = useState<SearchHit | null>(null);
  const [found, setFound] = useState<ImportedRecipe | null>(null);
  const [book, setBook] = useState(CATEGORIES[0]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<"search" | "import" | "save" | null>(null);
  const [note, setNote] = useState("");
  const [caption, setCaption] = useState("");

  async function runSearch(value: string) {
    setOpened(null);
    setFound(null);
    setBusy("search");
    try {
      const rows = await searchRecipes(value);
      setHits(
        rows.map((row) => ({
          title: row.title,
          url: row.url,
          snippet: "",
          site: new URL(row.url).hostname.replace(/^www\./, ""),
        })),
      );
      setNote(rows.length ? "" : t("browseUnread"));
    } catch {
      setHits([]);
      setNote(t("browseUnread"));
    } finally {
      setBusy(null);
    }
  }

  async function take(hit: SearchHit) {
    setOpened(hit);
    setFound(null);
    setEditing(false);
    setCaption("");
    setHits(null);
    setBusy("import");
    setNote("");
    try {
      const recipe = await readRecipePage(hit.url);
      if (!recipe || (recipe.ingredients.length === 0 && recipe.steps.length === 0)) {
        setNote(t("webFailed"));
        return;
      }
      setFound({
        title: recipe.title,
        description: recipe.description,
        ingredients: recipe.ingredients.filter((item) => item.name.trim() && !/^[-–—.]+$/.test(item.name.trim())),
        steps: recipe.steps,
        prepMinutes: recipe.prepMinutes,
        cookMinutes: recipe.cookMinutes,
        servings: recipe.servings,
        image: recipe.imageUrl || null,
        site: hit.site,
      });
      setBook("Uncategorized");
    } catch {
      setNote(t("webFailed"));
    } finally {
      setBusy(null);
    }
  }

  async function find(text = query) {
    const value = text.trim();
    if (!value) return;
    setNote("");
    const fromGoogle = googleQuery(value);
    if (fromGoogle) {
      setQuery(fromGoogle);
      await runSearch(fromGoogle);
      return;
    }
    if (looksLikeUrl(value)) {
      let url: URL;
      try {
        url = new URL(value);
      } catch {
        setNote(t("browseNeedRecipe"));
        return;
      }
      await take({
        title: url.hostname.replace(/^www\./, ""),
        url: url.toString(),
        snippet: "",
        site: url.hostname.replace(/^www\./, ""),
      });
      return;
    }
    await runSearch(value);
  }

  function setIngredient(index: number, text: string) {
    if (!found) return;
    const parsed = parseIngredientLine(text);
    setFound({
      ...found,
      ingredients: found.ingredients.map((item, itemIndex) => (itemIndex === index ? { ...item, ...parsed, name: parsed.name || text } : item)),
    });
  }

  function useCaption() {
    const parsed = parseRecipeText(caption);
    if (!parsed.title && parsed.ingredients.length === 0 && parsed.steps.length === 0) {
      setNote(t("webFailed"));
      return;
    }
    setFound({
      title: parsed.title || opened?.title || "Recipe",
      description: "",
      ingredients: parsed.ingredients.filter((item) => item.name.trim()),
      steps: parsed.steps,
      prepMinutes: null,
      cookMinutes: null,
      servings: 4,
      image: null,
      site: opened?.site ?? "",
    });
    setNote("");
    setEditing(true);
  }

  async function save() {
    if (!found) return;
    setBusy("save");
    const draft: RecipeDoc = {
      ...blank(),
      title: found.title.trim() || opened?.title || "Recipe",
      description: found.description,
      ingredients: found.ingredients.filter((item) => item.name.trim()).map((item) => ({ ...item, id: rid("ing"), optional: false })),
      steps: found.steps.filter(Boolean).map((step) => ({ id: rid("step"), text: step, note: "" })),
      prepMinutes: found.prepMinutes,
      cookMinutes: found.cookMinutes,
      servings: found.servings ?? 4,
      category: book,
      imageData: found.image && found.image.length < 180_000 ? found.image : null,
      sourceUrl: opened?.url ?? null,
      sourcePlatform: found.site || null,
      extractionStatus: "extracted",
      language: lang,
    };
    const problem = await saveRecipe(draft);
    setBusy(null);
    if (problem) {
      setNote(t("webFailed"));
      return;
    }
    await navigate({ to: "/recipe/$id", params: { id: draft.id } });
  }

  const googleHref = `https://www.google.com/search?q=${encodeURIComponent(`${(query || "recipe").trim()} recipe`)}`;

  return (
    <div className="space-y-4">
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void find();
        }}
      >
        {opened ? (
          <button
            type="button"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface"
            onClick={() => {
              setOpened(null);
              setFound(null);
              setNote("");
              setCaption("");
            }}
            aria-label={t("back")}
          >
            <ArrowLeft className="size-5" />
          </button>
        ) : null}
        <label className="flex min-h-12 flex-1 items-center gap-2 rounded-full bg-surface px-4 shadow-card">
          <Search className="size-4 shrink-0 text-muted" />
          <input
            className="min-w-0 flex-1 bg-transparent py-3 outline-none"
            value={opened ? opened.url : query}
            placeholder={t("browsePlaceholder")}
            onChange={(event) => {
              if (opened) {
                setOpened(null);
                setFound(null);
              }
              setQuery(event.target.value);
            }}
          />
        </label>
      </form>

      {!opened && (
        <p className="px-2 text-sm">
          <a className="text-herb underline" href={googleHref} target="_blank" rel="noreferrer">
            {t("webGoogle")}
          </a>
        </p>
      )}

      {!opened && hits === null && busy !== "search" && (
        <div className="px-2 py-16 text-center">
          <h1 className="font-display text-5xl">{t("browseTitle")}</h1>
          <p className="mx-auto mt-3 max-w-md text-muted">{t("browseHint")}</p>
        </div>
      )}

      {busy === "search" && <p className="text-muted">{t("loading")}</p>}

      {!opened && hits && (
        <div className="space-y-2">
          <h1 className="font-display text-3xl">{t("webResults")}</h1>
          {hits.map((hit) => (
            <button
              key={hit.url}
              type="button"
              className="block w-full rounded-3xl bg-surface p-4 text-left shadow-card"
              onClick={() => void take(hit)}
            >
              <p className="text-sm text-muted">{hit.site}</p>
              <p className="mt-1 font-display text-2xl">{hit.title}</p>
              {hit.snippet && <p className="mt-2 line-clamp-3 text-sm text-muted">{hit.snippet}</p>}
            </button>
          ))}
        </div>
      )}

      {opened && busy === "import" && (
        <article className="rounded-3xl bg-surface p-4 shadow-card">
          <p className="text-sm text-muted">{opened.site}</p>
          <h1 className="mt-1 font-display text-4xl">{opened.title}</h1>
          <p className="mt-3 text-muted">{t("webReading")}</p>
        </article>
      )}

      {opened && !found && busy !== "import" && (
        <div className="space-y-3 rounded-3xl bg-surface p-4 shadow-card">
          <p className="text-sm text-muted">{opened.site}</p>
          <h1 className="font-display text-3xl">{opened.title}</h1>
          <textarea
            className={`${inputClass} min-h-36 py-3`}
            value={caption}
            placeholder={t("webPasteHint")}
            onChange={(event) => setCaption(event.target.value)}
          />
          <Button type="button" className="w-full" onClick={useCaption}>
            {t("webStructure")}
          </Button>
        </div>
      )}

      {found && (
        <section className="space-y-4 rounded-3xl bg-surface p-4 shadow-card">
          <div className="flex justify-end">
            <Button type="button" tone="quiet" onClick={() => { setFound(null); setOpened(null); setNote(""); }}>
              {t("webCancel")}
            </Button>
          </div>
          {found.image && (
            <img
              src={found.image}
              alt=""
              className="h-56 w-full rounded-2xl object-cover"
              onError={(event) => {
                event.currentTarget.remove();
              }}
            />
          )}
          {editing ? (
            <input className={inputClass} value={found.title} onChange={(event) => setFound({ ...found, title: event.target.value })} />
          ) : (
            <h1 className="font-display text-4xl">{found.title}</h1>
          )}
          <p className="text-sm text-muted">
            {[found.prepMinutes != null ? `${t("prep")} ${found.prepMinutes}` : "", found.cookMinutes != null ? `${t("cook")} ${found.cookMinutes}` : "", found.servings != null ? `${found.servings} ${t("servings")}` : ""]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <Button type="button" tone="quiet" onClick={() => setEditing((value) => !value)}>{t("webEdit")}</Button>
          <div>
            <h2 className="font-display text-2xl">{t("ingredients")}</h2>
            <ul className="mt-3 space-y-3">
              {found.ingredients.map((item, index) => (
                <li key={`${item.name}-${index}`}>
                  {editing ? (
                    <input className={inputClass} defaultValue={lineOf(item)} onBlur={(event) => setIngredient(index, event.target.value)} />
                  ) : (
                    <p>{lineOf(item)}</p>
                  )}
                </li>
              ))}
            </ul>
            {editing && (
              <Button
                type="button"
                tone="quiet"
                className="mt-3"
                onClick={() => setFound({ ...found, ingredients: [...found.ingredients, { name: "", quantity: null, unit: "", prep: "" }] })}
              >
                {t("ingredients")}
              </Button>
            )}
          </div>
          <div>
            <h2 className="font-display text-2xl">{t("steps")}</h2>
            <ol className="mt-3 list-decimal space-y-3 pl-5">
              {found.steps.map((step, index) => (
                <li key={`${index}-${step.slice(0, 12)}`}>
                  {editing ? (
                    <textarea
                      className={`${inputClass} min-h-20 py-3`}
                      defaultValue={step}
                      onBlur={(event) =>
                        setFound({
                          ...found,
                          steps: found.steps.map((item, itemIndex) => (itemIndex === index ? event.target.value : item)),
                        })
                      }
                    />
                  ) : (
                    <p>{step}</p>
                  )}
                </li>
              ))}
            </ol>
            {editing && (
              <Button type="button" tone="quiet" className="mt-3" onClick={() => setFound({ ...found, steps: [...found.steps, ""] })}>
                {t("steps")}
              </Button>
            )}
          </div>
          <label className="flex items-center justify-between gap-3 rounded-2xl bg-bg px-4 py-3">
            <span>{t("cookbook")}</span>
            <select className="max-w-[60%] bg-transparent" value={book} onChange={(event) => setBook(event.target.value)}>
              {CATEGORIES.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <Button type="button" className="w-full" disabled={busy === "save"} onClick={() => void save()}>
            {busy === "save" ? t("loading") : t("webSheetSave")}
          </Button>
          <p className="text-center text-sm text-muted">
            <Link to="/add">{t("manual")}</Link>
          </p>
        </section>
      )}

      {note && <p className="text-sm text-danger">{note}</p>}
    </div>
  );
}

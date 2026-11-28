import { Link } from "@tanstack/react-router";
import { Heart, Play, Pause, Square, SkipBack, SkipForward, Repeat, Plus } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Button, Field, inputClass, LangSwitch, Notice, Shell } from "@/components/bits";
import { useAccount } from "@/lib/account";
import { useI18n } from "@/lib/i18n";
import { idbGet, idbSet } from "@/lib/idb";
import { publicSiteUrl } from "@/lib/public-config";
import { guideReduce, initialGuide, speechLines, type GuideState } from "../../functions/src/shared/guide";
import { parseRecipeText, scaleQuantity, detectPlatform } from "../../functions/src/shared/extract";
import { aisleFor, mergeShopping, type ShoppingItem } from "../../functions/src/shared/shopping";
import { createShareableRecipe, decodeShareLink, encodeShareLink, isSavableRecipe, recipeShareText, type Ingredient, type PrivateRecipe, type ShareableRecipe, type Step } from "../../functions/src/shared/share";
import { readRecipePage } from "@/lib/read-page";
import { lookupIngredient, type NutrientLine } from "@/lib/nutrition";

export const CATEGORIES = ["Uncategorized", "Breakfast", "Lunch", "Dinner", "Desserts", "Cakes", "Soups", "Salads", "Meat", "Fish", "Vegetarian", "Vegan", "Baking", "Snacks", "Drinks", "Traditional", "Other"];
const TTS: Record<string, string> = { en: "en-US", pl: "pl-PL", bg: "bg-BG", lt: "lt-LT" };

export function rid(prefix: string) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function shareHref(payload: ShareableRecipe) {
  const base = import.meta.env.BASE_URL || "/";
  return `${window.location.origin}${base}shared/open#${encodeShareLink(payload)}`;
}

function shrinkPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const max = 800;
      const scale = Math.min(1, max / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("image"));
        return;
      }
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.72));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image"));
    };
    image.src = url;
  });
}

function weekDates() {
  const today = new Date();
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(monday);
    day.setDate(monday.getDate() + index);
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    return { key, day };
  });
}

export type RecipeDoc = PrivateRecipe & {
  translations?: Record<string, { title: string; description: string }>;
};

export function blank(): RecipeDoc {
  const now = new Date().toISOString();
  return {
    id: rid("rec"),
    ownerId: "",
    title: "",
    description: "",
    ingredients: [{ id: rid("ing"), name: "", quantity: null, unit: "", prep: "", optional: false }],
    steps: [{ id: rid("step"), text: "", note: "" }],
    prepMinutes: null,
    cookMinutes: null,
    servings: 4,
    difficulty: "easy",
    category: "Uncategorized",
    subcategory: "",
    dietaryTags: [],
    cuisine: "",
    notes: "",
    language: "en",
    imageData: null,
    sourceUrl: null,
    sourcePlatform: null,
    extractionStatus: "manual",
    extractionNote: "",
    userEdited: true,
    favourite: false,
    createdAt: now,
    updatedAt: now,
  };
}

function clean(recipe: RecipeDoc, uid: string): RecipeDoc {
  return {
    ...recipe,
    ownerId: uid,
    title: recipe.title.trim(),
    ingredients: recipe.ingredients.filter((item) => item.name.trim()),
    steps: recipe.steps.filter((step) => step.text.trim()),
    updatedAt: new Date().toISOString(),
  };
}

const LOCAL_UID = "local";

export function PrivateOnly({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const account = useAccount();
  if (account.phase === "loading") {
    return <main className="p-6"><p>{t("loading")}</p></main>;
  }
  if (account.phase === "unconfigured") {
    return (
      <Shell>
        <Cookbook uid={LOCAL_UID}>
          <p className="mb-4 text-sm text-muted">{t("localNote")}</p>
          {children}
        </Cookbook>
      </Shell>
    );
  }
  if (account.phase === "signed_out") {
    return (
      <div className="min-h-screen bg-bg p-4">
        <Notice title={t("closedTitle")} body={t("closedBody")} />
        <Link to="/login" className="mt-4 inline-flex min-h-11 items-center text-herb">{t("navLogin")}</Link>
      </div>
    );
  }
  if (account.phase !== "active" || !account.uid) {
    const title = account.phase === "suspended" ? t("statusSuspended") : account.phase === "revoked" ? t("statusRevoked") : t("statusPending");
    return <div className="min-h-screen bg-bg p-4"><Notice title={title} body={t("closedBody")} /></div>;
  }
  return <Shell><Cookbook uid={account.uid}>{children}</Cookbook></Shell>;
}

type WeekPlan = Record<string, { breakfast?: string; lunch?: string; dinner?: string }>;
type Sync = "local" | "synced" | "offline" | "error";
type Book = {
  recipes: RecipeDoc[];
  items: ShoppingItem[];
  shared: { id: string; payload: ReturnType<typeof createShareableRecipe>; ownerId: string }[];
  plan: WeekPlan;
  sync: Sync;
  saveRecipe: (recipe: RecipeDoc) => Promise<string | null>;
  removeRecipe: (id: string) => Promise<void>;
  saveItems: (items: ShoppingItem[]) => Promise<void>;
  savePlan: (plan: WeekPlan) => Promise<void>;
  ready: boolean;
};
const BookContext = createContext<Book | null>(null);
export function useBook() {
  const book = useContext(BookContext);
  if (!book) throw new Error("cookbook");
  return book;
}

function Cookbook({ uid, children }: { uid: string; children: React.ReactNode }) {
  const [recipes, setRecipes] = useState<RecipeDoc[]>([]);
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [shared, setShared] = useState<Book["shared"]>([]);
  const [plan, setPlan] = useState<WeekPlan>({});
  const [sync, setSync] = useState<Sync>("local");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stopRecipes: () => void = () => undefined;
    let stopItems: () => void = () => undefined;
    let stopShared: () => void = () => undefined;
    let cancelled = false;
    setReady(false);
    void (async () => {
      const cachedRecipes = await idbGet<RecipeDoc[]>(uid, "recipes");
      const cachedItems = await idbGet<ShoppingItem[]>(uid, "shopping");
      const cachedPlan = await idbGet<WeekPlan>(uid, "plan");
      if (!cancelled && cachedRecipes) setRecipes(cachedRecipes);
      if (!cancelled && cachedItems) setItems(cachedItems);
      if (!cancelled && cachedPlan) setPlan(cachedPlan);
      if (!cancelled) setReady(true);
      if (!navigator.onLine) {
        setSync("offline");
        return;
      }
      const mod = await import("@/lib/firebase-client");
      const loaded = mod.services();
      if (!loaded || cancelled) return;
      const { onSnapshot, query, collection, where } = await import("firebase/firestore");
      stopRecipes = onSnapshot(
        query(collection(loaded.db, "recipes"), where("ownerId", "==", uid)),
        (snap) => {
          const rows = snap.docs.map((item) => item.data() as RecipeDoc);
          setRecipes(rows);
          void idbSet(uid, "recipes", rows);
          setSync("synced");
        },
        () => setSync("error"),
      );
      stopItems = onSnapshot(collection(loaded.db, "shoppingLists", uid, "items"), (snap) => {
        const rows = snap.docs.map((item) => item.data() as ShoppingItem);
        setItems(rows);
        void idbSet(uid, "shopping", rows);
      });
      stopShared = onSnapshot(
        query(collection(loaded.db, "sharedRecipes"), where("recipientIds", "array-contains", uid)),
        (snap) => setShared(snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<Book["shared"][number], "id">) }))),
      );
    })();
    const onOff = () => { if (!navigator.onLine) setSync("offline"); };
    window.addEventListener("offline", onOff);
    return () => {
      cancelled = true;
      stopRecipes();
      stopItems();
      stopShared();
      window.removeEventListener("offline", onOff);
    };
  }, [uid]);

  async function saveRecipe(recipe: RecipeDoc) {
    const next = clean(recipe, uid);
    if (!isSavableRecipe(next)) return "empty";
    if (next.imageData && next.imageData.length > 180_000) return "image";
    const list = [next, ...recipes.filter((item) => item.id !== next.id)];
    setRecipes(list);
    await idbSet(uid, "recipes", list);
    setSync("local");
    try {
      const mod = await import("@/lib/firebase-client");
      if (!mod.services()) return null;
      await mod.writeDoc(["recipes", next.id], JSON.parse(JSON.stringify(next)) as Record<string, unknown>);
      setSync("synced");
      return null;
    } catch {
      setSync(navigator.onLine ? "error" : "offline");
      return null;
    }
  }

  async function removeRecipe(id: string) {
    const list = recipes.filter((item) => item.id !== id);
    setRecipes(list);
    await idbSet(uid, "recipes", list);
    setSync("local");
    try {
      const mod = await import("@/lib/firebase-client");
      if (!mod.services()) return;
      await mod.removeDoc(["recipes", id]);
      setSync("synced");
    } catch {
      setSync(navigator.onLine ? "error" : "offline");
    }
  }

  async function saveItems(next: ShoppingItem[]) {
    setItems(next);
    await idbSet(uid, "shopping", next);
    setSync("local");
    try {
      const mod = await import("@/lib/firebase-client");
      if (!mod.services()) return;
      const loaded = mod.services();
      if (loaded) {
        const { doc, getDoc } = await import("firebase/firestore");
        const existing = await getDoc(doc(loaded.db, "shoppingLists", uid));
        if (!existing.exists()) await mod.writeDoc(["shoppingLists", uid], { ownerId: uid, memberIds: [] });
      }
      const removed = items.filter((item) => !next.some((row) => row.id === item.id));
      await Promise.all([
        ...next.map((item) => mod.writeDoc(["shoppingLists", uid, "items", item.id], JSON.parse(JSON.stringify(item)))),
        ...removed.map((item) => mod.removeDoc(["shoppingLists", uid, "items", item.id])),
      ]);
      setSync("synced");
    } catch {
      setSync(navigator.onLine ? "error" : "offline");
    }
  }

  async function savePlan(next: WeekPlan) {
    setPlan(next);
    await idbSet(uid, "plan", next);
  }

  return <BookContext.Provider value={{ recipes, items, shared, plan, sync, saveRecipe, removeRecipe, saveItems, savePlan, ready }}>{children}</BookContext.Provider>;
}

function SyncLine() {
  const { t } = useI18n();
  const { sync } = useBook();
  const label = { local: t("syncLocal"), synced: t("syncSynced"), offline: t("syncOffline"), error: t("syncError") }[sync];
  return <p className="text-sm text-muted">{label}</p>;
}

export function HomePage() {
  const { t } = useI18n();
  const { recipes, shared, saveRecipe } = useBook();
  const [online, setOnline] = useState(true);
  const [sheet, setSheet] = useState(false);
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  const recent = [...recipes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 4);
  const favs = recipes.filter((recipe) => recipe.favourite).slice(0, 4);
  return (
    <div className="space-y-6">
      <header className="flex items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl">{t("kitchenHello")}</h1>
          <SyncLine />
        </div>
        <button type="button" className="inline-flex size-12 items-center justify-center rounded-full bg-primary text-primary-fg" onClick={() => setSheet(true)} aria-label={t("addSheetRecipe")}>
          <Plus className="size-6" />
        </button>
      </header>
      {sheet && (
        <div className="fixed inset-0 z-30 flex items-end bg-fg/30 md:items-center md:justify-center" onClick={() => setSheet(false)}>
          <div className="w-full space-y-3 rounded-t-3xl bg-bg p-4 pb-24 md:max-w-md md:rounded-3xl md:pb-4" onClick={(event) => event.stopPropagation()}>
            <Link to="/browse" className="block rounded-3xl bg-surface p-4 shadow-card" onClick={() => setSheet(false)}>
              <span className="font-display text-2xl">{t("addSheetRecipe")}</span>
              <span className="mt-1 block text-sm text-muted">{t("addSheetRecipeHint")}</span>
            </Link>
            <Link to="/library" search={{ category: "" }} className="block rounded-3xl bg-surface p-4 shadow-card" onClick={() => setSheet(false)}>
              <span className="font-display text-2xl">{t("addSheetBook")}</span>
            </Link>
          </div>
        </div>
      )}
      {!online && <p className="rounded-2xl bg-accent px-4 py-3 text-sm">{t("offlineBanner")}</p>}
      {recipes.length === 0 && (
        <section className="rounded-3xl bg-surface p-5 shadow-card">
          <p>{t("emptyKitchen")}</p>
          <p className="mt-2 text-sm text-muted">{t("starterBody")}</p>
          <Button className="mt-4" type="button" onClick={() => void saveRecipe(starter())}>{t("starter")}</Button>
        </section>
      )}
      <RecipeStrip title={t("recent")} recipes={recent} />
      <RecipeStrip title={t("favourites")} recipes={favs} />
      <section>
        <h2 className="font-display text-2xl">{t("categories")}</h2>
        <div className="mt-3 flex gap-2 overflow-x-auto">
          {CATEGORIES.map((category) => (
            <Link key={category} to="/library" search={{ category }} className="shrink-0 rounded-full bg-accent px-3 py-2 text-sm">
              {category}
            </Link>
          ))}
        </div>
      </section>
      <section>
        <h2 className="font-display text-2xl">{t("family")}</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {shared.map((item) => (
            <Link key={item.id} to="/shared/$id" params={{ id: item.id }} className="rounded-3xl bg-surface p-4 shadow-card">
              <h3 className="font-display text-xl">{item.payload.title}</h3>
              <p className="text-sm text-herb">{t("sourceHidden")}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

function starter(): RecipeDoc {
  const recipe = blank();
  recipe.title = "Banitsa";
  recipe.description = "Phyllo pie with eggs and cheese.";
  recipe.language = "bg";
  recipe.category = "Baking";
  recipe.cuisine = "Bulgarian";
  recipe.ingredients = [
    { id: rid("ing"), name: "Phyllo pastry", quantity: "400", unit: "g", prep: "", optional: false },
    { id: rid("ing"), name: "Eggs", quantity: "4", unit: "", prep: "", optional: false },
    { id: rid("ing"), name: "Yogurt", quantity: "400", unit: "g", prep: "", optional: false },
    { id: rid("ing"), name: "Sirene", quantity: "300", unit: "g", prep: "crumbled", optional: false },
  ];
  recipe.steps = [
    { id: rid("step"), text: "Whisk eggs, yogurt and cheese.", note: "" },
    { id: rid("step"), text: "Layer pastry with the filling and bake until golden.", note: "" },
  ];
  recipe.prepMinutes = 20;
  recipe.cookMinutes = 40;
  recipe.extractionStatus = "manual";
  recipe.sourceUrl = null;
  return recipe;
}

function RecipeStrip({ title, recipes }: { title: string; recipes: RecipeDoc[] }) {
  if (!recipes.length) return null;
  return (
    <section>
      <h2 className="font-display text-2xl">{title}</h2>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {recipes.map((recipe) => <RecipeCard key={recipe.id} recipe={recipe} />)}
      </div>
    </section>
  );
}

function RecipeCard({ recipe }: { recipe: RecipeDoc }) {
  const { t } = useI18n();
  const minutes = recipe.prepMinutes != null && recipe.cookMinutes != null ? recipe.prepMinutes + recipe.cookMinutes : null;
  return (
    <Link to="/recipe/$id" params={{ id: recipe.id }} className="overflow-hidden rounded-3xl bg-surface shadow-card">
      {recipe.imageData ? (
        <img src={recipe.imageData} alt="" className="h-36 w-full object-cover" />
      ) : (
        <div className="flex h-36 items-end bg-accent p-3 font-display text-xl">{recipe.category}</div>
      )}
      <div className="space-y-1 p-3">
        <h3 className="font-display text-xl">{recipe.title}</h3>
        <p className="text-sm text-muted">{minutes == null ? t("notSpecified") : `${minutes} ${t("minutes")}`}</p>
      </div>
    </Link>
  );
}

export function LibraryPage({ category = "" }: { category?: string }) {
  const { t } = useI18n();
  const { recipes } = useBook();
  const [q, setQ] = useState("");
  const [grid, setGrid] = useState(true);
  const shown = recipes.filter((recipe) => {
    const blob = `${recipe.title} ${recipe.cuisine} ${recipe.category} ${recipe.ingredients.map((item) => item.name).join(" ")}`.toLowerCase();
    if (q && !blob.includes(q.toLowerCase())) return false;
    if (category && recipe.category !== category) return false;
    return true;
  });
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-4xl">{t("navLibrary")}</h1>
        <button type="button" className="min-h-11 text-sm" onClick={() => setGrid((value) => !value)}>{grid ? t("list") : t("grid")}</button>
      </div>
      <input className={`${inputClass} mt-4`} placeholder={t("search")} value={q} onChange={(event) => setQ(event.target.value)} />
      <div className={grid ? "mt-4 grid grid-cols-2 gap-3" : "mt-4 space-y-3"}>
        {shown.map((recipe) => <RecipeCard key={recipe.id} recipe={recipe} />)}
      </div>
      {shown.length === 0 && <p className="mt-6 text-muted">{t("emptyKitchen")}</p>}
    </div>
  );
}

export function AddPage() {
  const { t, lang } = useI18n();
  const { saveRecipe } = useBook();
  const [draft, setDraft] = useState<RecipeDoc>(() => blank());
  const [url, setUrl] = useState("");
  const [paste, setPaste] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [fixing, setFixing] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const incomingUrl = params.get("url") ?? "";
    const text = params.get("text") ?? "";
    const title = params.get("title") ?? "";
    if (incomingUrl.startsWith("http")) setUrl(incomingUrl);
    const caption = [title, text.startsWith("http") ? "" : text].filter(Boolean).join("\n");
    if (caption) setPaste(caption);
  }, []);

  function applyText(text: string, sourceUrl: string | null, platform: string | null, status: RecipeDoc["extractionStatus"]) {
    const parsed = parseRecipeText(text);
    setDraft((prev) => ({
      ...prev,
      title: parsed.title || prev.title,
      ingredients: parsed.ingredients.length
        ? parsed.ingredients.map((item) => ({ ...item, id: rid("ing"), optional: false }))
        : prev.ingredients,
      steps: parsed.steps.length ? parsed.steps.map((step) => ({ id: rid("step"), text: step, note: "" })) : prev.steps,
      sourceUrl,
      sourcePlatform: platform,
      extractionStatus: status,
      extractionNote: parsed.ingredients.length || parsed.steps.length ? "" : "partial",
      language: lang,
    }));
  }

  return (
    <div className="space-y-4">
      <h1 className="font-display text-4xl">{t("navAdd")}</h1>
      <div className="space-y-3 rounded-3xl bg-surface p-4 shadow-card">
        <Field label="URL">
          <input className={inputClass} value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://" />
        </Field>
        <Button
          type="button"
          onClick={() =>
            void (async () => {
              setError("");
              setNote("");
              const platform = detectPlatform(url);
              if (!platform.ok) {
                setError(t("invalidUrl"));
                return;
              }
              const result = await readRecipePage(url);
              if (!result) {
                setError(t("fetchFailed"));
                setDraft((prev) => ({ ...prev, sourceUrl: url, sourcePlatform: platform.platform.label, extractionStatus: "failed" }));
                return;
              }
              setDraft((prev) => ({
                ...prev,
                title: result.title || prev.title,
                description: result.description || prev.description,
                ingredients: result.ingredients.length
                  ? result.ingredients.map((item) => ({ ...item, id: rid("ing"), optional: false }))
                  : prev.ingredients,
                steps: result.steps.length ? result.steps.map((step) => ({ id: rid("step"), text: step, note: "" })) : prev.steps,
                prepMinutes: result.prepMinutes,
                cookMinutes: result.cookMinutes,
                servings: result.servings ?? prev.servings,
                sourceUrl: url,
                sourcePlatform: result.platform || platform.platform.label,
                extractionStatus: "extracted",
                language: lang,
              }));
              setNote(t("browseGot"));
              setFixing(false);
            })()
          }
        >
          {t("extract")}
        </Button>
        <Field label={t("pasteLabel")}>
          <textarea className={`${inputClass} min-h-28 py-3`} value={paste} onChange={(event) => setPaste(event.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="button" tone="quiet" onClick={() => { applyText(paste, url || null, null, "partial"); setNote(t("failHelp")); setFixing(false); }}>{t("parse")}</Button>
          <Button type="button" tone="quiet" onClick={() => { setDraft(blank()); setFixing(true); }}>{t("manual")}</Button>
          <label className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-line px-4 text-sm">
            {t("photo")}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                void shrinkPhoto(file).then((image) => {
                  if (image.length > 180_000) {
                    setError(t("photoTooBig"));
                    return;
                  }
                  setDraft((prev) => ({ ...prev, imageData: image }));
                  setNote(t("photoNote"));
                  setError("");
                }).catch(() => setError(t("photoTooBig")));
              }}
            />
          </label>
        </div>
        {error && <p className="text-sm text-danger">{error}</p>}
        {note && <p className="text-sm text-muted">{note}</p>}
      </div>
      {draftReady(draft) && !fixing ? (
        <ImportReview
          recipe={draft}
          onChange={setDraft}
          onFix={() => setFixing(true)}
          onSave={() => void saveDraft()}
        />
      ) : (
        <RecipeEditor
          recipe={draft}
          onChange={setDraft}
          onSave={() => void saveDraft()}
        />
      )}
    </div>
  );

  async function saveDraft() {
    const problem = await saveRecipe(draft);
    if (problem === "empty") setError(t("emptyRecipe"));
    else if (problem === "image") setError(t("photoTooBig"));
    else window.location.assign(`${import.meta.env.BASE_URL}recipe/${draft.id}`);
  }
}

function draftReady(recipe: RecipeDoc) {
  return Boolean(
    recipe.title.trim() ||
      recipe.ingredients.some((item) => item.name.trim()) ||
      recipe.steps.some((step) => step.text.trim()),
  );
}

function HighlightedStep({ text, names, onPick }: { text: string; names: string[]; onPick: (name: string) => void }) {
  const usable = [...names]
    .map((name) => name.trim())
    .filter((name) => name.length >= 3)
    .sort((a, b) => b.length - a.length);
  if (!usable.length) return <>{text}</>;
  const pattern = new RegExp(
    `(${usable
      .map((name) => {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return name.includes(" ") ? escaped : `\\b${escaped}\\b`;
      })
      .join("|")})`,
    "gi",
  );
  const parts = text.split(pattern);
  return (
    <>
      {parts.map((part, index) => {
        const hit = usable.find((name) => name.toLowerCase() === part.toLowerCase());
        if (!hit) return <span key={`${part}-${index}`}>{part}</span>;
        return (
          <button key={`${part}-${index}`} type="button" className="font-medium text-herb underline decoration-herb/40" onClick={() => onPick(hit)}>
            {part}
          </button>
        );
      })}
    </>
  );
}

function NutritionPanel({
  ingredients,
  servings,
}: {
  ingredients: { name: string; quantity: string | null; unit: string }[];
  servings: number | null;
}) {
  const { t } = useI18n();
  const [nutrition, setNutrition] = useState<NutrientLine[] | null>(null);
  const [busy, setBusy] = useState(false);
  const found = nutrition?.filter((line) => line.status === "ok") ?? [];
  const portions = Math.max(1, servings ?? 1);
  const per = found.reduce(
    (sum, line) => ({
      kcal: sum.kcal + (line.kcal ?? 0),
      protein: sum.protein + (line.protein ?? 0),
      carbs: sum.carbs + (line.carbs ?? 0),
      fat: sum.fat + (line.fat ?? 0),
    }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  );
  return (
    <section className="rounded-3xl bg-surface p-4 shadow-card">
      <h2 className="font-display text-2xl">{t("nutritionTitle")}</h2>
      <p className="mt-1 text-sm text-muted">{t("nutritionPer")}</p>
      <Button
        className="mt-3"
        type="button"
        tone="quiet"
        onClick={() => {
          setBusy(true);
          void (async () => {
            const lines: NutrientLine[] = [];
            for (const item of ingredients.filter((row) => row.name.trim())) {
              lines.push(await lookupIngredient(item.name, item.quantity, item.unit));
            }
            setNutrition(lines);
            setBusy(false);
          })();
        }}
      >
        {busy ? t("loading") : t("nutritionLook")}
      </Button>
      {found.length > 0 && (
        <p className="mt-4 font-display text-2xl">
          {Math.round(per.kcal / portions)} {t("nutritionKcal")}
          <span className="mt-1 block text-base text-muted">
            {Math.round(per.protein / portions)} g {t("nutritionProtein")} · {Math.round(per.carbs / portions)} g {t("nutritionCarbs")} · {Math.round(per.fat / portions)} g {t("nutritionFat")}
          </span>
        </p>
      )}
      {nutrition && (
        <ul className="mt-3 space-y-2 text-sm">
          {nutrition.map((line) => (
            <li key={line.name}>
              <span className="font-medium">{line.name}</span>
              {line.status === "ok" && (
                <span> · {line.kcal} {t("nutritionKcal")} · {line.protein} g {t("nutritionProtein")} · {line.carbs} g {t("nutritionCarbs")} · {line.fat} g {t("nutritionFat")}</span>
              )}
              {line.status === "missing" && <span className="text-muted"> · {t("nutritionMissing")}</span>}
              {line.status === "unit" && <span className="text-muted"> · {t("nutritionUnit")}</span>}
              {line.status === "error" && <span className="text-muted"> · {t("nutritionFail")}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DishPhoto({ src, tall = false }: { src: string | null; tall?: boolean }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const height = tall ? "h-64" : "h-56";
  if (!src || failed) {
    return <div className={`flex ${height} items-center justify-center rounded-3xl bg-accent px-6 text-center text-muted`}>{t("noDishPhoto")}</div>;
  }
  return <img src={src} alt="" referrerPolicy="no-referrer" className={`${height} w-full rounded-3xl object-cover`} onError={() => setFailed(true)} />;
}

export function ImportReview({
  recipe,
  onChange,
  onFix,
  onSave,
  onCancel,
}: {
  recipe: RecipeDoc;
  onChange: (recipe: RecipeDoc) => void;
  onFix: () => void;
  onSave: () => void;
  onCancel?: () => void;
}) {
  const { t } = useI18n();
  const names = recipe.ingredients.map((item) => item.name);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <DishPhoto src={recipe.imageData} />
      <h1 className="font-display text-4xl">{recipe.title || t("navAdd")}</h1>
      <section>
        <h2 className="font-display text-2xl">{t("ingredients")}</h2>
        <ul className="mt-3 space-y-2">
          {recipe.ingredients.filter((item) => item.name.trim()).map((item) => (
            <li key={item.id} id={`ing-${item.id}`} className="flex justify-between gap-3 border-b border-line py-2">
              <span>{item.name}</span>
              <span className="text-muted">{[item.quantity, item.unit].filter(Boolean).join(" ")}</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="font-display text-2xl">{t("instructions")}</h2>
        <ol className="mt-3 space-y-4">
          {recipe.steps.filter((step) => step.text.trim()).map((step, index) => (
            <li key={step.id} className="flex gap-3">
              <span className="w-6 shrink-0 text-muted">{index + 1}</span>
              <p className="leading-relaxed">
                <HighlightedStep
                  text={step.text}
                  names={names}
                  onPick={(name) => {
                    const hit = recipe.ingredients.find((item) => item.name.toLowerCase() === name.toLowerCase());
                    if (hit) document.getElementById(`ing-${hit.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                />
              </p>
            </li>
          ))}
        </ol>
      </section>
      <NutritionPanel
        ingredients={recipe.ingredients.map((item) => ({ name: item.name, quantity: item.quantity, unit: item.unit }))}
        servings={recipe.servings}
      />
      <div className="rounded-3xl bg-surface p-4 shadow-card">
        <label className="flex min-h-11 items-center justify-between gap-3">
          <span>{t("cookbook")}</span>
          <select
            className="min-h-11 bg-transparent text-right text-muted"
            value={recipe.category}
            onChange={(event) => onChange({ ...recipe, category: event.target.value })}
          >
            {CATEGORIES.map((item) => (
              <option key={item} value={item}>
                {item === "Uncategorized" ? t("uncategorized") : item}
              </option>
            ))}
          </select>
        </label>
        <Button className="mt-3 w-full" type="submit">{t("save")}</Button>
        <button type="button" className="mt-3 flex min-h-11 w-full items-center justify-center text-sm text-muted" onClick={onFix}>
          {t("edit")}
        </button>
        {onCancel ? (
          <button type="button" className="flex min-h-11 w-full items-center justify-center text-sm text-muted" onClick={onCancel}>
            {t("cancel")}
          </button>
        ) : null}
      </div>
    </form>
  );
}

export function RecipeEditor({
  recipe,
  onChange,
  onSave,
}: {
  recipe: RecipeDoc;
  onChange: (recipe: RecipeDoc) => void;
  onSave: () => void;
}) {
  const { t } = useI18n();
  const setIngredient = (id: string, patch: Partial<Ingredient>) =>
    onChange({ ...recipe, ingredients: recipe.ingredients.map((item) => (item.id === id ? { ...item, ...patch } : item)) });
  const setStep = (id: string, patch: Partial<Step>) =>
    onChange({ ...recipe, steps: recipe.steps.map((item) => (item.id === id ? { ...item, ...patch } : item)) });
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <Field label={t("title")}><input className={inputClass} value={recipe.title} onChange={(e) => onChange({ ...recipe, title: e.target.value })} /></Field>
      <Field label={t("description")}><textarea className={`${inputClass} min-h-20 py-3`} value={recipe.description} onChange={(e) => onChange({ ...recipe, description: e.target.value })} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("category")}>
          <select className={inputClass} value={recipe.category} onChange={(e) => onChange({ ...recipe, category: e.target.value })}>
            {CATEGORIES.map((item) => <option key={item}>{item}</option>)}
          </select>
        </Field>
        <Field label={t("cuisine")}><input className={inputClass} value={recipe.cuisine} onChange={(e) => onChange({ ...recipe, cuisine: e.target.value })} /></Field>
        <Field label={t("difficulty")}>
          <select className={inputClass} value={recipe.difficulty} onChange={(e) => onChange({ ...recipe, difficulty: e.target.value })}>
            <option value="easy">{t("easy")}</option>
            <option value="medium">{t("medium")}</option>
            <option value="hard">{t("hard")}</option>
          </select>
        </Field>
        <Field label={t("servings")}><input className={inputClass} type="number" min={1} value={recipe.servings ?? ""} onChange={(e) => onChange({ ...recipe, servings: e.target.value ? Number(e.target.value) : null })} /></Field>
        <Field label={t("prep")}><input className={inputClass} type="number" min={0} value={recipe.prepMinutes ?? ""} onChange={(e) => onChange({ ...recipe, prepMinutes: e.target.value ? Number(e.target.value) : null })} /></Field>
        <Field label={t("cook")}><input className={inputClass} type="number" min={0} value={recipe.cookMinutes ?? ""} onChange={(e) => onChange({ ...recipe, cookMinutes: e.target.value ? Number(e.target.value) : null })} /></Field>
      </div>
      <div className="space-y-2">
        <h2 className="font-display text-2xl">{t("ingredients")}</h2>
        {recipe.ingredients.map((item) => (
          <div key={item.id} className="grid grid-cols-2 gap-2 md:grid-cols-6">
            <input className={inputClass} placeholder={t("quantity")} value={item.quantity ?? ""} onChange={(e) => setIngredient(item.id, { quantity: e.target.value.trim() ? e.target.value : null })} />
            <input className={inputClass} placeholder={t("unit")} value={item.unit} onChange={(e) => setIngredient(item.id, { unit: e.target.value })} />
            <input className={`${inputClass} col-span-2`} placeholder={t("ingredients")} value={item.name} onChange={(e) => setIngredient(item.id, { name: e.target.value })} />
            <input className={inputClass} placeholder={t("prep")} value={item.prep} onChange={(e) => setIngredient(item.id, { prep: e.target.value })} />
            <button type="button" className="min-h-11 text-sm text-danger" onClick={() => onChange({ ...recipe, ingredients: recipe.ingredients.filter((row) => row.id !== item.id) })}>{t("delete")}</button>
          </div>
        ))}
        <Button type="button" tone="quiet" onClick={() => onChange({ ...recipe, ingredients: [...recipe.ingredients, { id: rid("ing"), name: "", quantity: null, unit: "", prep: "", optional: false }] })}>{t("addIngredient")}</Button>
      </div>
      <div className="space-y-2">
        <h2 className="font-display text-2xl">{t("steps")}</h2>
        {recipe.steps.map((step, index) => (
          <div key={step.id} className="space-y-2 rounded-2xl border border-line p-3">
            <textarea className={`${inputClass} min-h-16 py-2`} value={step.text} onChange={(e) => setStep(step.id, { text: e.target.value })} />
            <input className={inputClass} placeholder={t("stepNote")} value={step.note} onChange={(e) => setStep(step.id, { note: e.target.value })} />
            <div className="flex gap-2">
              <button type="button" className="min-h-11 px-2" onClick={() => move(recipe, index, -1, onChange)}>{t("audioPrev")}</button>
              <button type="button" className="min-h-11 px-2" onClick={() => move(recipe, index, 1, onChange)}>{t("audioNext")}</button>
              <button type="button" className="min-h-11 text-danger" onClick={() => onChange({ ...recipe, steps: recipe.steps.filter((row) => row.id !== step.id) })}>{t("delete")}</button>
            </div>
          </div>
        ))}
        <Button type="button" tone="quiet" onClick={() => onChange({ ...recipe, steps: [...recipe.steps, { id: rid("step"), text: "", note: "" }] })}>{t("addStep")}</Button>
      </div>
      <Field label={t("privateNotes")}><textarea className={`${inputClass} min-h-20 py-3`} value={recipe.notes} onChange={(e) => onChange({ ...recipe, notes: e.target.value })} /></Field>
      <Button type="submit">{t("save")}</Button>
    </form>
  );
}

function move(recipe: RecipeDoc, index: number, delta: number, onChange: (recipe: RecipeDoc) => void) {
  const next = [...recipe.steps];
  const target = index + delta;
  if (target < 0 || target >= next.length) return;
  const [row] = next.splice(index, 1);
  next.splice(target, 0, row);
  onChange({ ...recipe, steps: next });
}

export function RecipePage({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const { recipes, saveRecipe, removeRecipe, saveItems, items, ready } = useBook();
  const recipe = recipes.find((item) => item.id === id);
  const [draft, setDraft] = useState<RecipeDoc | null>(null);
  const [servings, setServings] = useState<number | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [friends, setFriends] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [guide, setGuide] = useState<GuideState>(initialGuide());
  useEffect(() => {
    if (recipe && servings == null) setServings(recipe.servings);
  }, [recipe, servings]);
  const factor = recipe?.servings && servings ? servings / recipe.servings : 1;
  const lines = useMemo(
    () =>
      recipe
        ? speechLines({
            title: recipe.title,
            description: recipe.description,
            ingredients: recipe.ingredients,
            steps: recipe.steps,
            mode: guide.mode,
            sourceUrl: recipe.sourceUrl,
            notes: recipe.notes,
          })
        : [],
    [recipe, guide.mode],
  );
  useEffect(() => {
    if (guide.phase !== "playing" || !lines[guide.index]) return;
    const synth = window.speechSynthesis;
    const utter = new SpeechSynthesisUtterance(lines[guide.index]);
    utter.rate = guide.rate;
    utter.lang = TTS[lang] || "en-US";
    utter.onend = () => setGuide((state) => guideReduce(state, { type: "ended" }, lines.length));
    synth.cancel();
    synth.speak(utter);
    return () => synth.cancel();
  }, [guide.nonce, guide.phase, guide.index, guide.rate, lang, lines]);
  if (!ready) return <p className="text-muted">{t("loading")}</p>;
  if (!recipe) return <Notice title={t("permission")} body={t("closedBody")} />;
  const shared = createShareableRecipe(recipe);
  if (draft) {
    return (
      <RecipeEditor
        recipe={draft}
        onChange={setDraft}
        onSave={() => {
          void saveRecipe({ ...draft, userEdited: true }).then((problem) => {
            if (!problem) setDraft(null);
          });
        }}
      />
    );
  }
  return (
    <article className="space-y-5">
      <DishPhoto src={recipe.imageData} tall />
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl">{recipe.title}</h1>
          <p className="text-muted">{recipe.description}</p>
          <SyncLine />
        </div>
        <button type="button" aria-label={t("favourite")} onClick={() => void saveRecipe({ ...recipe, favourite: !recipe.favourite })}>
          <Heart className={recipe.favourite ? "fill-primary text-primary" : "text-muted"} />
        </button>
      </header>
      <p className="text-sm text-muted">
        {t("prep")} {recipe.prepMinutes ?? t("notSpecified")} · {t("cook")} {recipe.cookMinutes ?? t("notSpecified")} · {recipe.category}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" tone="quiet" onClick={() => setDraft(recipe)}>{t("edit")}</Button>
        <Button type="button" tone="danger" onClick={() => { if (window.confirm(t("deleteConfirm"))) void removeRecipe(recipe.id).then(() => window.location.assign(`${import.meta.env.BASE_URL}library`)); }}>{t("delete")}</Button>
      </div>
      <section className="rounded-3xl bg-surface p-4 shadow-card">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl">{t("ingredients")}</h2>
          <div className="flex items-center gap-2">
            <button type="button" className="min-h-11 min-w-11 rounded-full border border-line" onClick={() => setServings(Math.max(1, (servings ?? 1) - 1))}>−</button>
            <span>{servings ?? t("notSpecified")} {t("servings")}</span>
            <button type="button" className="min-h-11 min-w-11 rounded-full border border-line" onClick={() => setServings((servings ?? 1) + 1)}>+</button>
          </div>
        </div>
        <ul className="mt-3 space-y-2">
          {recipe.ingredients.map((item) => (
            <li key={item.id} className="flex items-center gap-2">
              <input type="checkbox" checked={Boolean(picked[item.id])} onChange={(e) => setPicked({ ...picked, [item.id]: e.target.checked })} />
              <span>{scaleQuantity(item.quantity, factor) ?? t("notSpecified")} {item.unit} {item.name}{item.prep ? `, ${item.prep}` : ""}</span>
            </li>
          ))}
        </ul>
        <Button
          className="mt-3"
          type="button"
          onClick={() => {
            const chosen = recipe.ingredients.filter((item) => picked[item.id] !== false);
            const additions: ShoppingItem[] = chosen.map((item) => ({
              id: rid("shop"),
              name: item.name,
              quantity: scaleQuantity(item.quantity, factor),
              unit: item.unit,
              aisle: aisleFor(item.name),
              checked: false,
              sources: [{ recipeId: recipe.id, recipeTitle: recipe.title, quantity: item.quantity }],
            }));
            void saveItems(mergeShopping(items, additions));
          }}
        >
          {t("addToShop")}
        </Button>
      </section>
      <section>
        <h2 className="font-display text-2xl">{t("steps")}</h2>
        <ol className="mt-3 list-decimal space-y-3 pl-5">
          {recipe.steps.map((step) => (
            <li key={step.id}>
              <p>{step.text}</p>
              {step.note && <p className="text-sm text-muted">{step.note}</p>}
            </li>
          ))}
        </ol>
      </section>
      <section className="rounded-3xl bg-accent p-4">
        <h2 className="font-display text-2xl">{t("audioSteps")}</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" onClick={() => setGuide((state) => guideReduce(state, { type: "play" }, lines.length))}><Play className="size-4" />{t("audioPlay")}</Button>
          <Button type="button" tone="quiet" onClick={() => { window.speechSynthesis.pause(); setGuide((state) => guideReduce(state, { type: "pause" }, lines.length)); }}><Pause className="size-4" />{t("audioPause")}</Button>
          <Button type="button" tone="quiet" onClick={() => { window.speechSynthesis.resume(); setGuide((state) => guideReduce(state, { type: "resume" }, lines.length)); }}>{t("audioResume")}</Button>
          <Button type="button" tone="quiet" onClick={() => setGuide((state) => guideReduce(state, { type: "stop" }, lines.length))}><Square className="size-4" />{t("audioStop")}</Button>
          <Button type="button" tone="quiet" onClick={() => setGuide((state) => guideReduce(state, { type: "prev" }, lines.length))}><SkipBack className="size-4" /></Button>
          <Button type="button" tone="quiet" onClick={() => setGuide((state) => guideReduce(state, { type: "next" }, lines.length))}><SkipForward className="size-4" /></Button>
          <Button type="button" tone="quiet" onClick={() => setGuide((state) => guideReduce(state, { type: "repeat" }, lines.length))}><Repeat className="size-4" /></Button>
        </div>
        <label className="mt-3 block text-sm">{t("speed")}
          <input className="mt-1 block w-full" type="range" min={0.7} max={1.6} step={0.1} value={guide.rate} onChange={(e) => setGuide((state) => guideReduce(state, { type: "rate", rate: Number(e.target.value) }, lines.length))} />
        </label>
        <div className="mt-2 flex gap-2">
          <Button type="button" tone="quiet" onClick={() => setGuide((state) => guideReduce(state, { type: "mode", mode: "instructions" }, lines.length))}>{t("audioSteps")}</Button>
          <Button type="button" tone="quiet" onClick={() => setGuide((state) => guideReduce(state, { type: "mode", mode: "full" }, lines.length))}>{t("audioFull")}</Button>
        </div>
      </section>
      {recipe.notes && <section className="rounded-3xl border border-line p-4"><h2 className="font-display text-xl">{t("privateNotes")}</h2><p className="mt-2">{recipe.notes}</p></section>}
      {recipe.sourceUrl && (
        <section className="rounded-3xl border border-line p-4">
          <h2 className="font-display text-xl">{t("privateSource")}</h2>
          <a className="mt-2 inline-flex min-h-11 items-center text-herb" href={recipe.sourceUrl} target="_blank" rel="noreferrer">{t("openOriginal")}</a>
        </section>
      )}
      <NutritionPanel
        ingredients={recipe.ingredients.map((item) => ({
          name: item.name,
          quantity: scaleQuantity(item.quantity, factor),
          unit: item.unit,
        }))}
        servings={servings}
      />
      <section className="rounded-3xl bg-surface p-4 shadow-card">
        <h2 className="font-display text-2xl">{t("sharePreview")}</h2>
        <p className="text-sm text-herb">{t("sourceHidden")}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => {
              const text = recipeShareText(shared);
              const link = shareHref(shared);
              const send = () => {
                if (navigator.share) {
                  void navigator.share({ title: shared.title, text: `${text}\n\n${link}` }).then(() => setMessage(t("shareCopied"))).catch(() => undefined);
                  return;
                }
                void navigator.clipboard.writeText(`${text}\n\n${link}`).then(() => setMessage(t("shareCopied")));
              };
              send();
            }}
          >
            {t("shareDevice")}
          </Button>
        </div>
        <p className="mt-2 font-medium">{shared.title}</p>
        <ul className="mt-2 text-sm">
          {shared.ingredients.map((item) => <li key={item.name}>{item.quantity ?? t("notSpecified")} {item.unit} {item.name}</li>)}
        </ul>
        <p className="mt-3 text-sm">{t("confirmRights")}</p>
        <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          {t("shareConfirm")}
        </label>
        <Field label={t("friendsHandle")}>
          <input className={inputClass} value={friends} onChange={(e) => setFriends(e.target.value)} placeholder={t("handleHint")} />
        </Field>
        <Button
          className="mt-3"
          type="button"
          onClick={() =>
            void (async () => {
              if (!confirmed) {
                setMessage(t("shareConfirm"));
                return;
              }
              const mod = await import("@/lib/firebase-client");
              const loaded = mod.services();
              if (!loaded) return;
              const { doc, getDoc } = await import("firebase/firestore");
              const handle = friends.trim().toLowerCase();
              const found = await getDoc(doc(loaded.db, "handles", handle));
              const recipientId = found.exists() ? String(found.data().uid) : "";
              if (!recipientId) {
                setMessage(t("permission"));
                return;
              }
              const result = await mod.callFn<{ ok: boolean; error?: string }>("shareRecipe", {
                recipeId: recipe.id,
                confirmed,
                recipientIds: [recipientId],
              });
              setMessage(result && result.ok === false ? t("permission") : t("syncSynced"));
            })()
          }
        >
          {t("shareSend")}
        </Button>
        {message && <p className="mt-2 text-sm">{message}</p>}
      </section>
      <section>
        <h2 className="font-display text-2xl">{t("translation")}</h2>
        <p className="text-sm text-muted">{t("translationNote")}</p>
        <textarea
          className={`${inputClass} mt-2 min-h-24 py-3`}
          value={recipe.translations?.[lang]?.title ?? ""}
          placeholder={t("title")}
          onChange={(e) => void saveRecipe({ ...recipe, translations: { ...recipe.translations, [lang]: { title: e.target.value, description: recipe.translations?.[lang]?.description ?? "" } } })}
        />
      </section>
    </article>
  );
}

export function SharedPage({ id }: { id: string }) {
  const { t } = useI18n();
  const account = useAccount();
  const { shared, saveRecipe } = useBook();
  const item = shared.find((row) => row.id === id);
  const [opened, setOpened] = useState<ShareableRecipe | null>(null);
  const [body, setBody] = useState("");
  useEffect(() => {
    if (id !== "open") return;
    setOpened(decodeShareLink(window.location.hash.replace(/^#/, "")));
  }, [id]);
  const payload = id === "open" ? opened : item?.payload ?? null;
  if (!payload) return <Notice title={t("permission")} body={t("closedBody")} />;
  return (
    <article className="space-y-4">
      <h1 className="font-display text-4xl">{payload.title}</h1>
      <p>{payload.description}</p>
      <p className="text-sm text-herb">{t("sourceHidden")}</p>
      <ul>{payload.ingredients.map((row) => <li key={row.name}>{row.quantity ?? t("notSpecified")} {row.unit} {row.name}</li>)}</ul>
      <ol className="list-decimal pl-5">{payload.steps.map((step) => <li key={step.text}>{step.text}</li>)}</ol>
      <Button
        type="button"
        onClick={() => {
          const copy = blank();
          void saveRecipe({
            ...copy,
            title: payload.title,
            description: payload.description,
            ingredients: payload.ingredients.map((row) => ({ ...row, id: rid("ing") })),
            steps: payload.steps.map((row) => ({ ...row, id: rid("step") })),
            prepMinutes: payload.prepMinutes,
            cookMinutes: payload.cookMinutes,
            servings: payload.servings,
            difficulty: payload.difficulty,
            category: payload.category,
            subcategory: payload.subcategory,
            dietaryTags: payload.dietaryTags,
            cuisine: payload.cuisine,
            language: payload.language,
            imageData: payload.imageData,
            sourceUrl: null,
            sourcePlatform: null,
            notes: "",
            extractionStatus: "manual",
            extractionNote: "",
          });
        }}
      >
        {t("saveCopy")}
      </Button>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          void import("@/lib/firebase-client").then(async (mod) => {
            const loaded = mod.services();
            if (!loaded) return;
            const { addDoc, collection } = await import("firebase/firestore");
            await addDoc(collection(loaded.db, "sharedRecipes", id, "comments"), {
              authorId: account.uid,
              body,
              createdAt: new Date().toISOString(),
            });
            setBody("");
          });
        }}
      >
        <input className={inputClass} value={body} onChange={(e) => setBody(e.target.value)} placeholder={t("comment")} />
        <Button type="submit">{t("comment")}</Button>
      </form>
    </article>
  );
}

export function ShoppingPage() {
  const { t } = useI18n();
  const { items, saveItems } = useBook();
  const [name, setName] = useState("");
  const groups = ["produce", "dairy", "bakery", "meat", "spices", "pantry"] as const;
  const label: Record<string, string> = {
    produce: t("aisleProduce"), dairy: t("aisleDairy"), bakery: t("aisleBakery"), meat: t("aisleMeat"), spices: t("aisleSpices"), pantry: t("aislePantry"),
  };
  return (
    <div>
      <h1 className="font-display text-4xl">{t("shopTitle")}</h1>
      <SyncLine />
      <form
        className="mt-4 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          void saveItems(mergeShopping(items, [{
            id: rid("shop"), name: name.trim(), quantity: null, unit: "", aisle: aisleFor(name), checked: false,
            sources: [{ recipeId: null, recipeTitle: null, quantity: null }],
          }]));
          setName("");
        }}
      >
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("shopCustom")} />
        <Button type="submit">{t("navAdd")}</Button>
      </form>
      {items.length === 0 && <p className="mt-6 text-muted">{t("shopEmpty")}</p>}
      {groups.map((group) => {
        const rows = items.filter((item) => item.aisle === group);
        if (!rows.length) return null;
        return (
          <section key={group} className="mt-5">
            <h2 className="font-display text-2xl">{label[group]}</h2>
            <ul className="mt-2 space-y-2">
              {rows.map((item) => (
                <li key={item.id} className="flex items-center gap-2 rounded-2xl bg-surface px-3 py-2">
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={() => void saveItems(items.map((row) => row.id === item.id ? { ...row, checked: !row.checked } : row))}
                  />
                  <span className={item.checked ? "text-muted line-through" : ""}>
                    {item.quantity ?? ""} {item.unit} {item.name}
                  </span>
                  <span className="ml-auto text-xs text-muted">{item.sources.map((source) => source.recipeTitle).filter(Boolean).join(", ")}</span>
                  <button type="button" className="min-h-11 text-sm text-danger" onClick={() => void saveItems(items.filter((row) => row.id !== item.id))}>{t("delete")}</button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <Button className="mt-4" type="button" tone="quiet" onClick={() => void saveItems(items.filter((item) => !item.checked))}>{t("shopClear")}</Button>
    </div>
  );
}

const SLOTS = ["breakfast", "lunch", "dinner"] as const;

export function PlanPage() {
  const { t, lang } = useI18n();
  const { recipes, plan, savePlan, items, saveItems } = useBook();
  const days = weekDates();
  const locale = lang === "pl" ? "pl" : lang === "bg" ? "bg" : lang === "lt" ? "lt" : "en";
  return (
    <div className="space-y-4">
      <h1 className="font-display text-4xl">{t("planTitle")}</h1>
      {recipes.length === 0 && <p className="text-muted">{t("planNone")}</p>}
      {days.map(({ key, day }) => (
        <section key={key} className="rounded-3xl bg-surface p-4 shadow-card">
          <h2 className="font-display text-2xl">{day.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "short" })}</h2>
          <div className="mt-3 space-y-2">
            {SLOTS.map((slot) => (
              <label key={slot} className="block text-sm">
                {slot}
                <select
                  className={`${inputClass} mt-1`}
                  value={plan[key]?.[slot] ?? ""}
                  onChange={(event) => {
                    const next = { ...plan, [key]: { ...plan[key], [slot]: event.target.value || undefined } };
                    void savePlan(next);
                  }}
                >
                  <option value="">{t("planPick")}</option>
                  {recipes.map((recipe) => <option key={recipe.id} value={recipe.id}>{recipe.title}</option>)}
                </select>
              </label>
            ))}
          </div>
          <Button
            className="mt-3"
            type="button"
            tone="quiet"
            onClick={() => {
              const ids = new Set(SLOTS.map((slot) => plan[key]?.[slot]).filter(Boolean));
              const chosen = recipes.filter((recipe) => ids.has(recipe.id));
              const additions: ShoppingItem[] = chosen.flatMap((recipe) => recipe.ingredients.map((item) => ({
                id: rid("shop"),
                name: item.name,
                quantity: item.quantity,
                unit: item.unit,
                aisle: aisleFor(item.name),
                checked: false,
                sources: [{ recipeId: recipe.id, recipeTitle: recipe.title, quantity: item.quantity }],
              })));
              void saveItems(mergeShopping(items, additions));
            }}
          >
            {t("planShop")}
          </Button>
        </section>
      ))}
    </div>
  );
}

export function FriendsPage() {
  const { t } = useI18n();
  const account = useAccount();
  const [handle, setHandle] = useState(account.profile?.handle ?? "");
  const [other, setOther] = useState("");
  const [group, setGroup] = useState("");
  const [message, setMessage] = useState("");
  async function run(name: string, data: Record<string, unknown>) {
    const mod = await import("@/lib/firebase-client");
    const result = await mod.callFn<{ ok?: boolean; error?: string }>(name, data);
    setMessage(result && "error" in result && result.ok === false ? String(result.error) : t("syncSynced"));
  }
  return (
    <div className="space-y-4">
      <h1 className="font-display text-4xl">{t("friendsTitle")}</h1>
      <Field label={t("friendsHandle")}>
        <div className="flex gap-2">
          <input className={inputClass} value={handle} onChange={(e) => setHandle(e.target.value)} />
          <Button type="button" onClick={() => void run("claimHandle", { handle })}>{t("claim")}</Button>
        </div>
      </Field>
      <Field label={t("handleHint")}>
        <div className="flex gap-2">
          <input className={inputClass} value={other} onChange={(e) => setOther(e.target.value)} />
          <Button type="button" onClick={() => void run("sendFriendRequest", { handle: other })}>{t("friendsSend")}</Button>
        </div>
      </Field>
      <Field label={t("group")}>
        <div className="flex gap-2">
          <input className={inputClass} value={group} onChange={(e) => setGroup(e.target.value)} />
          <Button type="button" tone="quiet" onClick={() => void run("createGroup", { name: group })}>{t("createGroup")}</Button>
        </div>
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="button" tone="quiet" onClick={() => void run("respondFriendRequest", { id: other, accept: true })}>{t("friendsAccept")}</Button>
        <Button type="button" tone="quiet" onClick={() => void run("blockUser", { uid: other })}>{t("friendsBlock")}</Button>
        <Button type="button" tone="quiet" onClick={() => void run("removeFriend", { uid: other })}>{t("friendsRemove")}</Button>
      </div>
      {message && <p className="text-sm text-muted">{message}</p>}
      <p className="text-sm text-muted">{t("friendsNone")}</p>
    </div>
  );
}

export function SettingsPage() {
  const { t } = useI18n();
  const { recipes, removeRecipe } = useBook();
  const [rate, setRate] = useState(1);
  return (
    <div className="space-y-4">
      <h1 className="font-display text-4xl">{t("settingsTitle")}</h1>
      <Field label={t("settingsLanguage")}><LangSwitch /></Field>
      <div className="flex gap-2">
        <Button type="button" tone="quiet" onClick={() => { document.documentElement.classList.remove("dark"); localStorage.setItem("frl-theme", "light"); }}>{t("light")}</Button>
        <Button type="button" tone="quiet" onClick={() => { document.documentElement.classList.add("dark"); localStorage.setItem("frl-theme", "dark"); }}>{t("dark")}</Button>
      </div>
      <Field label={t("speed")}>
        <input type="range" min={0.7} max={1.6} step={0.1} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
      </Field>
      <p className="text-sm text-muted">{t("exportWarn")}</p>
      <Button
        type="button"
        tone="quiet"
        onClick={() => {
          const blob = new Blob([JSON.stringify(recipes, null, 2)], { type: "application/json" });
          const link = document.createElement("a");
          link.href = URL.createObjectURL(blob);
          link.download = "my-recipes-private.json";
          link.click();
        }}
      >
        {t("export")}
      </Button>
      <label className="block text-sm">
        {t("import")}
        <input
          type="file"
          accept="application/json"
          className="mt-2 block"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            void file.text().then(async (text) => {
              const rows = JSON.parse(text) as RecipeDoc[];
              const mod = await import("@/lib/firebase-client");
              for (const row of rows) {
                if (!row?.title || !row.id) continue;
                await mod.writeDoc(["recipes", row.id], JSON.parse(JSON.stringify(row)));
              }
            });
          }}
        />
      </label>
      <Button
        type="button"
        tone="danger"
        onClick={() => {
          if (!window.confirm(t("deleteConfirm"))) return;
          void Promise.all(recipes.map((recipe) => removeRecipe(recipe.id)));
        }}
      >
        {t("deleteData")}
      </Button>
      <Button
        type="button"
        tone="danger"
        onClick={() => {
          if (!window.confirm(t("accountConfirm"))) return;
          void import("@/lib/firebase-client").then(async (mod) => {
            await mod.callFn("deleteOwnAccount", {});
            await mod.signOutAccount();
            window.location.assign(import.meta.env.BASE_URL || "/");
          });
        }}
      >
        {t("deleteAccount")}
      </Button>
      <Button type="button" tone="quiet" onClick={() => void import("@/lib/firebase-client").then((mod) => mod.signOutAccount().then(() => window.location.assign(import.meta.env.BASE_URL || "/")))}>{t("signOut")}</Button>
      <div className="flex gap-3 text-sm">
        <Link to="/legal/$doc" params={{ doc: "privacy" }}>{t("privacyTitle")}</Link>
        <Link to="/legal/$doc" params={{ doc: "terms" }}>{t("termsTitle")}</Link>
        <Link to="/legal/$doc" params={{ doc: "copyright" }}>{t("copyTitle")}</Link>
      </div>
      </div>
  );
}

type Overview = {
  ok: boolean;
  users?: number;
  recipes?: number;
  invitations?: number;
  people?: { id: string; displayName?: string; email?: string; status?: string; createdAt?: string; role?: string }[];
  invites?: { id: string; status: string; expiresAt: number; usedBy: string | null }[];
};

export function AdminPage() {
  const { t } = useI18n();
  const account = useAccount();
  const [data, setData] = useState<Overview | null>(null);
  const [days, setDays] = useState(7);
  const [fresh, setFresh] = useState<{ token: string; id: string } | null>(null);
  const [message, setMessage] = useState("");
  const site = publicSiteUrl();
  useEffect(() => {
    if (account.profile?.role !== "owner") return;
    void import("@/lib/firebase-client").then(async (mod) => {
      const result = await mod.callFn<Overview>("adminOverview", {});
      if (result && "ok" in result && result.ok) setData(result);
      else setMessage(t("permission"));
    });
  }, [account.profile?.role, t]);
  if (account.profile?.role !== "owner") return <Notice title={t("adminOnly")} body={t("permission")} />;
  const inviteLink = fresh && site ? `${site}invite/${fresh.token}` : "";
  return (
    <div className="space-y-5">
      <h1 className="font-display text-4xl">{t("adminTitle")}</h1>
      {message && <p className="text-danger">{message}</p>}
      <section className="grid grid-cols-3 gap-3">
        <Stat label={t("users")} value={data?.users ?? "—"} />
        <Stat label={t("recipes")} value={data?.recipes ?? "—"} />
        <Stat label={t("invitations")} value={data?.invitations ?? "—"} />
      </section>
      <section className="rounded-3xl bg-surface p-4 shadow-card">
        <h2 className="font-display text-2xl">{t("newInvite")}</h2>
        <Field label={t("days")}>
          <input className={inputClass} type="number" min={1} max={30} value={days} onChange={(e) => setDays(Number(e.target.value))} />
        </Field>
        <Button
          className="mt-3"
          type="button"
          onClick={() =>
            void import("@/lib/firebase-client").then(async (mod) => {
              const result = await mod.callFn<{ ok: boolean; token?: string; id?: string; error?: string }>("adminCreateInvitation", { days });
              if (result && result.ok && result.token && result.id) setFresh({ token: result.token, id: result.id });
              else setMessage(result && "error" in result ? String(result.error) : t("permission"));
            })
          }
        >
          {t("newInvite")}
        </Button>
        {fresh && (
          <div className="mt-4 space-y-2">
            <p className="break-all text-sm">{fresh.token}</p>
            {inviteLink ? (
              <>
                <p className="break-all text-sm">{inviteLink}</p>
                <canvas ref={(node) => { if (node) void import("qrcode").then((QR) => QR.toCanvas(node, inviteLink, { width: 220, margin: 1 })); }} />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" tone="quiet" onClick={() => void navigator.clipboard.writeText(inviteLink)}>{t("copy")}</Button>
                  <a className="inline-flex min-h-11 items-center rounded-full border border-line px-4" href={`https://wa.me/?text=${encodeURIComponent(inviteLink)}`}>{t("shareWhatsapp")}</a>
                  <a className="inline-flex min-h-11 items-center rounded-full border border-line px-4" href={`mailto:?body=${encodeURIComponent(inviteLink)}`}>{t("shareMail")}</a>
                  <a className="inline-flex min-h-11 items-center rounded-full border border-line px-4" href={`sms:?&body=${encodeURIComponent(inviteLink)}`}>{t("shareSms")}</a>
                  {typeof navigator !== "undefined" && "share" in navigator && (
                    <Button type="button" tone="quiet" onClick={() => void navigator.share({ url: inviteLink })}>{t("share")}</Button>
                  )}
                </div>
              </>
            ) : (
              <p className="text-sm text-muted">{t("noPublicUrl")}</p>
            )}
            <Button type="button" tone="danger" onClick={() => void import("@/lib/firebase-client").then((mod) => mod.callFn("adminRevokeInvitation", { id: fresh.id }))}>{t("revoke")}</Button>
          </div>
        )}
      </section>
      <section>
        <h2 className="font-display text-2xl">{t("users")}</h2>
        <ul className="mt-2 space-y-2">
          {(data?.people ?? []).map((person) => (
            <li key={person.id} className="rounded-2xl bg-surface p-3">
              <p className="font-medium">{person.displayName || person.email}</p>
              <p className="text-sm text-muted">{person.status} · {person.role} · {person.createdAt}</p>
              {person.role !== "owner" && (
                <div className="mt-2 flex gap-2">
                  <Button type="button" tone="quiet" onClick={() => void import("@/lib/firebase-client").then((m) => m.callFn("adminSetUserStatus", { uid: person.id, status: "active" }))}>{t("activate")}</Button>
                  <Button type="button" tone="quiet" onClick={() => void import("@/lib/firebase-client").then((m) => m.callFn("adminSetUserStatus", { uid: person.id, status: "suspended" }))}>{t("suspend")}</Button>
                  <Button type="button" tone="danger" onClick={() => void import("@/lib/firebase-client").then((m) => m.callFn("adminSetUserStatus", { uid: person.id, status: "revoked" }))}>{t("revoke")}</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="font-display text-2xl">{t("invitations")}</h2>
        <ul className="mt-2 space-y-2">
          {(data?.invites ?? []).map((invite) => (
            <li key={invite.id} className="rounded-2xl bg-surface p-3 text-sm">
              <p>{invite.status}</p>
              <p className="text-muted">{t("usedBy")}: {invite.usedBy ?? "—"}</p>
              {invite.status === "pending" && (
                <Button className="mt-2" type="button" tone="quiet" onClick={() => void import("@/lib/firebase-client").then((m) => m.callFn("adminRevokeInvitation", { id: invite.id }))}>{t("revoke")}</Button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-3xl bg-accent p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display text-3xl">{value}</p>
    </div>
  );
}

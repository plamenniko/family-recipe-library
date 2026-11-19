export type ShopSource = {
  recipeId: string | null;
  recipeTitle: string | null;
  quantity: string | null;
};

export type ShoppingItem = {
  id: string;
  name: string;
  quantity: string | null;
  unit: string;
  aisle: string;
  checked: boolean;
  sources: ShopSource[];
};

const AISLES: { id: string; words: string[] }[] = [
  { id: "produce", words: ["apple", "onion", "potato", "carrot", "tomato", "dill", "garlic", "lemon", "jabł", "cebula", "ziemniak", "marchew", "лук", "картоф", "морков", "копър", "чесън", "obuol", "svogūn", "bulv"] },
  { id: "dairy", words: ["milk", "cheese", "yogurt", "butter", "cream", "egg", "mleko", "ser", "masło", "jaj", "мляко", "сирене", "яйц", "масло", "pienas", "sūris", "kiaušin"] },
  { id: "bakery", words: ["bread", "flour", "phyllo", "chleb", "mąka", "хляб", "брашно", "кори", "duona", "miltai"] },
  { id: "meat", words: ["chicken", "beef", "pork", "sausage", "bacon", "kurczak", "kiełbas", "пиле", "надениц", "бекон", "višt", "dešr"] },
  { id: "spices", words: ["salt", "pepper", "cinnamon", "paprika", "sól", "pieprz", "сол", "пипер", "druska"] },
];

export function aisleFor(name: string): string {
  const text = name.toLowerCase();
  return AISLES.find((aisle) => aisle.words.some((word) => text.includes(word)))?.id ?? "pantry";
}

function numeric(quantity: string | null): number | null {
  if (!quantity) return null;
  const value = Number(quantity.replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

export function mergeShopping(list: ShoppingItem[], additions: ShoppingItem[]): ShoppingItem[] {
  const next = list.map((item) => ({ ...item, sources: [...item.sources] }));
  for (const addition of additions) {
    const name = addition.name.trim().toLowerCase();
    const unit = addition.unit.trim().toLowerCase();
    const match = next.find((item) => item.name.trim().toLowerCase() === name && item.unit.trim().toLowerCase() === unit);
    if (!match) {
      next.push({ ...addition, aisle: addition.aisle || aisleFor(addition.name), sources: [...addition.sources] });
      continue;
    }
    const a = numeric(match.quantity);
    const b = numeric(addition.quantity);
    if (a != null && b != null) match.quantity = String(Math.round((a + b) * 100) / 100);
    else if (a == null && b != null) match.quantity = addition.quantity;
    match.sources.push(...addition.sources);
    match.checked = false;
  }
  return next;
}

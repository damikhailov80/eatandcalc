/**
 * Domain model. See CLAUDE.md → "Data model".
 * Shared by apps/mobile and apps/api. Plain TS shapes, ids are strings; DB rows live in packages/db.
 *
 * Key rule: Recipe, CookingSession and Consumption are separate entities.
 * - Recipe is a template and never changes when used.
 * - CookingSession is one real pot on one date; it snapshots its ingredients.
 * - Consumption is grams of one CookingSession eaten by one FamilyMember.
 */

export type Id = string;
/** Calendar date, `YYYY-MM-DD`, in the household's local time. */
export type ISODate = string;

export type Nutrients = {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
};

export type Household = {
  id: Id;
  name: string;
};

/** Account role in a household: the owner manages access (invites, removing accounts); everyone edits data. */
export type HouseholdRole = 'owner' | 'member';

// ---------- Products ----------

export const PRODUCT_CATEGORIES = [
  'meat',
  'fish',
  'dairy',
  'eggs',
  'vegetables',
  'fruits',
  'grains',
  'bakery',
  'legumes',
  'nuts',
  'oils',
  'sweets',
  'convenience',
  'drinks',
  'other',
] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

/** Fast-food chains. A product with a restaurant is a fast-food dish (one portion = `units.pieceM`). */
export const RESTAURANTS = ['mcdonalds', 'kfc', 'burgerking', 'pizzahut', 'other'] as const;
export type Restaurant = (typeof RESTAURANTS)[number];

/** Measures besides grams; each product says how many grams one of them weighs. */
export const UNIT_KEYS = ['ml', 'tsp', 'tbsp', 'pieceS', 'pieceM', 'pieceL'] as const;
export type ExtraUnit = (typeof UNIT_KEYS)[number];
/** `'g'` is always available and weighs 1 g. */
export type UnitKey = 'g' | ExtraUnit;

/** Grams per one unit (`ml` = grams per 1 ml); a missing key = the product isn't measured that way. */
export type ProductUnits = Partial<Record<ExtraUnit, number>>;

export type Product = {
  id: Id;
  name: string;
  category: ProductCategory;
  /** Set = a fast-food dish of this chain (shown under «Фастфуд»); null = an ordinary product. */
  restaurant: Restaurant | null;
  /** Nutrition per 100 g. */
  nutrients: Nutrients;
  units: ProductUnits;
};

/** An amount of a product in one of its units. */
export type Quantity = {
  amount: number;
  unit: UnitKey;
};

// ---------- Recipes (templates) ----------

export type RecipeItem = Quantity & {
  productId: Id;
};

/** A template: ingredients only. Its weight is the sum of raw ingredient grams; cooking never changes it. */
export type Recipe = {
  id: Id;
  name: string;
  items: RecipeItem[];
};

// ---------- Cooking sessions (concrete pots) ----------

/**
 * One ingredient of a real pot. The product's name, nutrients and unit weights are frozen when the row is
 * added: later product edits or deletes never change it (remove the row and add the product again to refresh).
 */
export type CookingItem = Quantity & {
  /** The product it was taken from; may no longer exist. */
  productId: Id | null;
  name: string;
  /** Per 100 g, as the product was when added. */
  nutrients: Nutrients;
  units: ProductUnits;
};

export type CookingSession = {
  id: Id;
  date: ISODate;
  name: string;
  /** Recipe it was started from, if any (null once the recipe is deleted). */
  recipeId: Id | null;
  /** Recipe multiplier ×1..×4 the amounts were taken with. */
  recipeScale: number | null;
  /** Session it was copied from ("Приготовить снова"), if any. */
  copiedFromId: Id | null;
  items: CookingItem[];
  /** Empty pot, grams. */
  potWeightG: number | null;
  /** Pot with the finished dish, grams. Cooked weight = gross − pot. */
  grossWeightG: number | null;
};

// ---------- Family ----------

export type Sex = 'male' | 'female';

export type NormRecord = { date: ISODate; norms: Nutrients };

/** Body weight on a day, kilograms. */
export type WeightRecord = { date: ISODate; kg: number };

export type FamilyMember = {
  id: Id;
  householdId: Id;
  name: string;
  sex: Sex;
  /** Avatar color, one of theme `memberColors`. */
  color: string;
  /** Daily norms in effect (resolved for a date with `normOn`). */
  norms: Nutrients;
  /** Norm records by date ascending: each applies from its date to the next; before the first, the first. */
  normHistory: NormRecord[];
  /** Weight records by date ascending (one per day). */
  weights: WeightRecord[];
  /** Days left out of stats and history, date ascending (meals entered incompletely). */
  skippedDays: ISODate[];
  archived?: boolean;
};

// ---------- Daily planner ----------

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

/** Grams of a dish eaten by one member. */
export type Consumption = {
  memberId: Id;
  grams: number;
  /** How it was entered ("1 шт (сред.)", "1 порц."); null = in grams. */
  amount: number | null;
  /** `portion` = a whole recipe (the dish's `weightG`). */
  unit: UnitKey | 'portion' | null;
};

/**
 * A dish served in a meal: a frozen copy of a cooking session, a recipe or a product (name, KBJU per 100 g, weight).
 * Edits or deletes of the source never change it; the source ids only help suggest "как в прошлый раз".
 */
export type MealDish = {
  id: Id;
  sessionId: Id | null;
  recipeId: Id | null;
  productId: Id | null;
  /** The product's chain when copied (fast food); null otherwise. */
  restaurant: Restaurant | null;
  name: string;
  /** Per 100 g. */
  nutrients: Nutrients;
  /** Date of the cooking session (null for a product). */
  sourceDate: ISODate | null;
  /** Session: the cooked weight; recipe: one portion (the recipe's weight); product: null. */
  weightG: number | null;
  /** Per 100 g is of the raw weight (the session was not weighed). */
  rawWeight: boolean;
  /** Grams per unit of the product when copied; `{}` for sessions and recipes. */
  units: ProductUnits;
  consumptions: Consumption[];
};

/** Stored only while it has dishes; the app draws empty breakfast / lunch / dinner itself. */
export type Meal = {
  id: Id;
  date: ISODate;
  type: MealType;
  createdAt: string;
  dishes: MealDish[];
};

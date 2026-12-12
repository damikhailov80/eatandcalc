/**
 * API contract between apps/mobile and apps/api.
 * Every response body is described by a zod schema; the server validates before sending,
 * the client parses on receipt.
 */
import { z } from 'zod';

import { PRODUCT_CATEGORIES, RESTAURANTS, UNIT_KEYS } from './domain';
import { memberColors } from './tokens';

export const HouseholdSchema = z.object({
  id: z.string(),
  name: z.string(),
});

export const HouseholdRoleSchema = z.enum(['owner', 'member']);

/** A Google account that belongs to the household. */
export const AccountSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  image: z.string().nullable(),
  role: HouseholdRoleSchema,
});
export type Account = z.infer<typeof AccountSchema>;

export const MeResponseSchema = z.object({
  user: AccountSchema,
  household: HouseholdSchema,
  accounts: z.array(AccountSchema),
});
export type MeResponse = z.infer<typeof MeResponseSchema>;

/** `GET /api/sync`: changes whenever anyone writes to the household (or the account moves to another one). */
export const SyncResponseSchema = z.object({
  householdId: z.string(),
  revision: z.number().int(),
});
export type SyncResponse = z.infer<typeof SyncResponseSchema>;

// ---------- Invites ----------

/** Invite codes: 8 characters from an alphabet without look-alikes (0/O, 1/I/L). */
export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 8;

/** Normalizes user input ("abcd-efgh", spaces) to the stored form ("ABCDEFGH"). */
export const normalizeInviteCode = (input: string) => input.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Invite code from a scanned QR: the landing link (`…/invite/<code>`), the deep link (`eatandcalc://join/<code>`)
 * or a bare code. `null` when the text is not an invite.
 */
export function parseInviteCode(text: string): string | null {
  const fromLink = /\/(?:invite|join)\/([^/?#\s]+)/.exec(text.trim())?.[1];
  const code = normalizeInviteCode(fromLink ?? text);
  const valid = code.length === INVITE_CODE_LENGTH && [...code].every((c) => INVITE_ALPHABET.includes(c));
  return valid ? code : null;
}

/** Valid until the owner revokes it or creates a new code (no expiry). */
export const InviteSchema = z.object({ code: z.string() });
export type Invite = z.infer<typeof InviteSchema>;

export const InviteResponseSchema = z.object({ invite: InviteSchema.nullable() });
export type InviteResponse = z.infer<typeof InviteResponseSchema>;

const InviteCodeSchema = z.string().transform(normalizeInviteCode).pipe(z.string().length(INVITE_CODE_LENGTH));

export const JoinRequestSchema = z.object({
  code: InviteCodeSchema,
  /** Products edited on both sides where the family's version stays (otherwise the joiner's wins). */
  keepFamily: z.array(z.string()).max(2000).default([]),
  /** The same for catalog recipes edited on both sides. */
  keepFamilyRecipes: z.array(z.string()).max(2000).default([]),
});
export type JoinRequest = z.input<typeof JoinRequestSchema>;

export const OkResponseSchema = z.object({ ok: z.literal(true) });

// ---------- Family members ----------

/** Calendar date `YYYY-MM-DD` (the household's local date). */
export const ISODateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const norm = z.number().min(0).max(9999);

export const NormsSchema = z.object({ kcal: norm, protein: norm, fat: norm, carbs: norm });

/** A member's norm in effect from `date` until the next record (one per day). */
export const MemberNormSchema = z.object({ date: ISODateSchema, norms: NormsSchema });
export type MemberNormDto = z.infer<typeof MemberNormSchema>;

/** Body weight, kilograms. */
export const WeightKgSchema = z.number().min(1).max(400);

/** A member's weight on `date` (one per day). */
export const MemberWeightSchema = z.object({ date: ISODateSchema, kg: WeightKgSchema });
export type MemberWeightDto = z.infer<typeof MemberWeightSchema>;

export const FamilyMemberInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  sex: z.enum(['male', 'female']),
  color: z.enum(memberColors),
  norms: NormsSchema,
  /** Date of the first norm record on create (the family's local today); missing = the server's UTC date. */
  normsDate: ISODateSchema.optional(),
});
export type FamilyMemberInput = z.infer<typeof FamilyMemberInputSchema>;

/** PATCH: name, sex, color. `norms` comes only from old apps (saved as today's record when it differs). */
export const FamilyMemberUpdateSchema = FamilyMemberInputSchema.omit({ normsDate: true }).extend({
  norms: NormsSchema.optional(),
});
export type FamilyMemberUpdate = z.infer<typeof FamilyMemberUpdateSchema>;

export const FamilyMemberSchema = FamilyMemberInputSchema.omit({ normsDate: true }).extend({
  id: z.string(),
  color: z.string(),
  /** The latest record (what old apps show); new apps resolve the norm per date from `normHistory`. */
  norms: NormsSchema,
  /** Norm records by date ascending; empty from an old server. */
  normHistory: z.array(MemberNormSchema).default([]),
  /** Weight records by date ascending; empty from an old server. */
  weights: z.array(MemberWeightSchema).default([]),
  /** Days left out of stats (date ascending); empty from an old server. */
  skippedDays: z.array(ISODateSchema).default([]),
});
export type FamilyMemberDto = z.infer<typeof FamilyMemberSchema>;

export const FamilyMembersResponseSchema = z.object({ members: z.array(FamilyMemberSchema) });
export const FamilyMemberResponseSchema = z.object({ member: FamilyMemberSchema });

/** PUT /api/family-members/:id/norms: the record on `date` (replaced if it exists); `from` = the record moved here. */
export const PutMemberNormRequestSchema = z.object({
  date: ISODateSchema,
  norms: NormsSchema,
  from: ISODateSchema.optional(),
});
export type PutMemberNormRequest = z.infer<typeof PutMemberNormRequestSchema>;

/** PUT /api/family-members/:id/weights: the record on `date` (replaced if it exists); `from` = the record moved here. */
export const PutMemberWeightRequestSchema = z.object({
  date: ISODateSchema,
  kg: WeightKgSchema,
  from: ISODateSchema.optional(),
});
export type PutMemberWeightRequest = z.infer<typeof PutMemberWeightRequestSchema>;

// ---------- Products ----------

const macro = z.number().min(0).max(100);
const unitWeight = z.number().positive().max(10_000);

export const NutrientsSchema = z.object({
  kcal: z.number().min(0).max(1000),
  protein: macro,
  fat: macro,
  carbs: macro,
});

/** Grams per one unit; keys from `UNIT_KEYS`. */
export const ProductUnitsSchema = z.partialRecord(z.enum(UNIT_KEYS), unitWeight);

export const RestaurantSchema = z.enum(RESTAURANTS);

/** Editable product data (an own product, or a family's override of a catalog product). */
export const ProductDataSchema = z.object({
  name: z.string().trim().min(1).max(80),
  category: z.enum(PRODUCT_CATEGORIES),
  /**
   * Fast-food chain (null = an ordinary product). Missing = unchanged (apps before fast food don't send it).
   * A catalog product's chain is fixed: it is never part of the family's override.
   */
  restaurant: RestaurantSchema.nullable().optional(),
  /** Per 100 g. */
  nutrients: NutrientsSchema,
  units: ProductUnitsSchema,
});
export type ProductData = z.infer<typeof ProductDataSchema>;

export const ProductSourceSchema = z.enum(['catalog', 'own']);
export type ProductSource = z.infer<typeof ProductSourceSchema>;

/** A product as the family sees it: catalog values with the family's edits applied, plus flags. */
export const ProductSchema = ProductDataSchema.extend({
  restaurant: RestaurantSchema.nullable().default(null),
  id: z.string(),
  /** `catalog` = from the shared list; `own` = added by the family. */
  source: ProductSourceSchema,
  /** A catalog product the family edited (`original` holds the catalog values). */
  modified: z.boolean(),
  hidden: z.boolean(),
  /** In the signed-in account's favorites (favorites are per account). */
  favorite: z.boolean(),
  original: ProductDataSchema.nullable(),
});
export type ProductDto = z.infer<typeof ProductSchema>;

/** A catalog product the joiner's household and the family both edited, differently. */
export const JoinConflictSchema = z.object({ id: z.string(), mine: ProductDataSchema, family: ProductDataSchema });
export type JoinConflict = z.infer<typeof JoinConflictSchema>;


export const ProductsResponseSchema = z.object({ products: z.array(ProductSchema) });
export const ProductResponseSchema = z.object({ product: ProductSchema });

// ---------- Recipes ----------

export const UnitKeySchema = z.enum(['g', ...UNIT_KEYS]);

/** One ingredient: an amount of a product in one of its units. */
export const RecipeItemSchema = z.object({
  productId: z.string().min(1),
  amount: z.number().positive().max(100_000),
  unit: UnitKeySchema,
});
export type RecipeItemDto = z.infer<typeof RecipeItemSchema>;

/** Editable recipe data (an own recipe, or a family's override of a catalog recipe). */
export const RecipeDataSchema = z.object({
  name: z.string().trim().min(1).max(80),
  items: z.array(RecipeItemSchema).min(1).max(100),
});
export type RecipeData = z.infer<typeof RecipeDataSchema>;

/** A recipe as the family sees it; flags mean the same as for products. Weight and KBJU follow from products. */
export const RecipeSchema = RecipeDataSchema.extend({
  id: z.string(),
  source: ProductSourceSchema,
  modified: z.boolean(),
  hidden: z.boolean(),
  favorite: z.boolean(),
  original: RecipeDataSchema.nullable(),
});
export type RecipeDto = z.infer<typeof RecipeSchema>;

/**
 * One side's version of a recipe in a join conflict, resolved on the server: the joiner can't see the family's
 * own products yet. Weight and kcal are computed with that side's products.
 */
export const JoinRecipeVersionSchema = z.object({
  name: z.string(),
  items: z.array(z.object({ name: z.string(), amount: z.number(), unit: UnitKeySchema })),
  grams: z.number(),
  kcal: z.number(),
});
export type JoinRecipeVersion = z.infer<typeof JoinRecipeVersionSchema>;

/** A catalog recipe the joiner's household and the family both edited, differently. */
export const JoinRecipeConflictSchema = z.object({
  id: z.string(),
  mine: JoinRecipeVersionSchema,
  family: JoinRecipeVersionSchema,
});
export type JoinRecipeConflict = z.infer<typeof JoinRecipeConflictSchema>;

/** `GET /api/household/join/preview?code=`: what joining would need decided. */
export const JoinPreviewResponseSchema = z.object({
  conflicts: z.array(JoinConflictSchema),
  /** Missing from servers older than recipe merging. */
  recipeConflicts: z.array(JoinRecipeConflictSchema).default([]),
});
export type JoinPreviewResponse = z.infer<typeof JoinPreviewResponseSchema>;
export const JoinPreviewQuerySchema = z.object({ code: InviteCodeSchema });

export const RecipesResponseSchema = z.object({ recipes: z.array(RecipeSchema) });
export const RecipeResponseSchema = z.object({ recipe: RecipeSchema });

// ---------- Cooking sessions ----------

/** One row of a real pot with the product frozen as it was when added (`CookingItem`). */
export const CookingItemSchema = z.object({
  productId: z.string().min(1).nullable(),
  name: z.string().trim().min(1).max(80),
  /** Per 100 g. */
  nutrients: NutrientsSchema,
  units: ProductUnitsSchema,
  amount: z.number().positive().max(100_000),
  unit: UnitKeySchema,
});
export type CookingItemDto = z.infer<typeof CookingItemSchema>;

const potWeight = z.number().min(0).max(100_000).nullable();

/** Editable data of a cooking session. */
export const CookingDataSchema = z.object({
  name: z.string().trim().min(1).max(80),
  date: ISODateSchema,
  recipeId: z.string().min(1).nullable(),
  recipeScale: z.number().int().min(1).max(4).nullable(),
  copiedFromId: z.string().min(1).nullable(),
  items: z.array(CookingItemSchema).min(1).max(100),
  potWeightG: potWeight,
  grossWeightG: potWeight,
});
export type CookingData = z.infer<typeof CookingDataSchema>;

export const CookingSchema = CookingDataSchema.extend({
  id: z.string(),
  createdAt: z.string(),
});
export type CookingDto = z.infer<typeof CookingSchema>;

export const CookingListResponseSchema = z.object({ sessions: z.array(CookingSchema) });
export const CookingResponseSchema = z.object({ session: CookingSchema });

// ---------- Daily planner ----------

export const MealTypeSchema = z.enum(['breakfast', 'lunch', 'dinner', 'snack']);

/** A unit a dish is eaten in: a product's unit, or `portion` = a whole recipe (its weight is the dish's `weightG`). */
export const DishUnitSchema = z.enum([...UnitKeySchema.options, 'portion']);
export type DishUnit = z.infer<typeof DishUnitSchema>;

export const ConsumptionSchema = z.object({
  memberId: z.string().min(1),
  grams: z.number().positive().max(10_000),
  /** How it was entered ("1 шт (сред.)", "1 порц."); null = in grams. Missing from older apps / servers. */
  amount: z.number().positive().max(10_000).nullable().default(null),
  unit: DishUnitSchema.nullable().default(null),
});
export type ConsumptionDto = z.infer<typeof ConsumptionSchema>;

/** Who ate how much; one row per member. */
const ConsumptionsSchema = z
  .array(ConsumptionSchema)
  .max(50)
  .refine((list) => new Set(list.map((c) => c.memberId)).size === list.length);

/** A dish's name and KBJU per 100 g as copied from its source, kept when they are edited in the meal. */
export const DishOriginalSchema = z.object({ name: z.string(), nutrients: NutrientsSchema });
export type DishOriginal = z.infer<typeof DishOriginalSchema>;

/** Name and KBJU per 100 g of this dish only (the source is never changed); missing = keep them as they are. */
const DishEditSchema = {
  name: z.string().trim().min(1).max(80).optional(),
  nutrients: NutrientsSchema.optional(),
};

/** A frozen copy of a cooking session, a recipe or a product served in a meal (`MealDish`). */
export const MealDishSchema = z.object({
  id: z.string(),
  sessionId: z.string().nullable(),
  recipeId: z.string().nullable().default(null),
  productId: z.string().nullable(),
  /** The product's chain when copied (fast food). */
  restaurant: RestaurantSchema.nullable().default(null),
  name: z.string(),
  /** Per 100 g. */
  nutrients: NutrientsSchema,
  sourceDate: ISODateSchema.nullable(),
  /** Session: the cooked weight; recipe: one portion (the recipe's weight); product: null. */
  weightG: z.number().nullable(),
  rawWeight: z.boolean(),
  /** Grams per unit of the product when copied; `{}` for sessions and recipes. */
  units: ProductUnitsSchema.default({}),
  /** The source's copy before the name / KBJU were edited in the meal; null = not edited. */
  original: DishOriginalSchema.nullable().default(null),
  consumptions: z.array(ConsumptionSchema),
});
export type MealDishDto = z.infer<typeof MealDishSchema>;

export const MealSchema = z.object({
  id: z.string(),
  date: ISODateSchema,
  type: MealTypeSchema,
  createdAt: z.string(),
  dishes: z.array(MealDishSchema),
});
export type MealDto = z.infer<typeof MealSchema>;

/** `GET /api/meals?from=&to=` (dates inclusive, at most ~a year). */
export const MealsQuerySchema = z.object({ from: ISODateSchema, to: ISODateSchema });
export const MealsResponseSchema = z.object({ meals: z.array(MealSchema) });
export const MealResponseSchema = z.object({ meal: MealSchema });

/**
 * `POST /api/meals/dishes`: adds a dish to an existing meal (`mealId`) or to a new meal of `type` on `date`.
 * The server copies the source as the family sees it now.
 */
export const AddDishRequestSchema = z.object({
  date: ISODateSchema,
  mealId: z.string().min(1).nullable(),
  type: MealTypeSchema,
  source: z.union([
    z.object({ sessionId: z.string().min(1) }),
    z.object({ recipeId: z.string().min(1) }),
    z.object({ productId: z.string().min(1) }),
  ]),
  consumptions: ConsumptionsSchema,
  ...DishEditSchema,
});
export type AddDishRequest = z.input<typeof AddDishRequestSchema>;

/** `PATCH /api/meals/dishes/:id`: replaces who ate how much (and the dish's own name / KBJU when given). */
export const UpdateDishRequestSchema = z.object({ consumptions: ConsumptionsSchema, ...DishEditSchema });
export type UpdateDishRequest = z.input<typeof UpdateDishRequestSchema>;
export type ConsumptionInput = z.input<typeof ConsumptionSchema>;

export const ApiErrorSchema = z.object({
  error: z.string(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

/** Error code the server returns when a Google account is not on the family allowlist. */
export const NOT_ALLOWED_ERROR = 'NOT_IN_FAMILY';

/** Error codes of household/family endpoints (never 401/403, so the client doesn't sign out). */
export const ApiErrors = {
  validation: 'VALIDATION',
  notFound: 'NOT_FOUND',
  ownerOnly: 'OWNER_ONLY',
  inviteInvalid: 'INVITE_INVALID',
  alreadyMember: 'ALREADY_MEMBER',
  householdNotEmpty: 'HOUSEHOLD_NOT_EMPTY',
  ownerCannotLeave: 'OWNER_CANNOT_LEAVE',
  cannotRemoveSelf: 'CANNOT_REMOVE_SELF',
  productInUse: 'PRODUCT_IN_USE',
  lastNorm: 'LAST_NORM',
} as const;

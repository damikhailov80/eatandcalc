import {
  cookedWeight,
  cookingTotals,
  formatDayMonth,
  formatDayTitle,
  formatGrams,
  formatInt,
  formatNumberInput,
  formatOne,
  fromISODate,
  recipeTotals,
  restaurantLabels,
  shiftISODate,
  todayISO,
  type ConsumptionDto,
  type ConsumptionInput,
  type FamilyMemberDto,
  type Nutrients,
  type DishUnit,
  type ProductUnits,
  type Restaurant,
} from '@eatandcalc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import { DishEditor, sameLook, type DishLook } from '@/components/day/DishEditor';
import { PortionRow } from '@/components/day/PortionRow';
import { familyErrorMessage } from '@/components/family/errors';
import { Button, Card, IconButton, Screen, StateMessage, StickyFooter, Text } from '@/components/ui';
import { api } from '@/lib/api';
import { useFamilyMembers } from '@/lib/family';
import {
  dayEaten,
  defaultDishUnit,
  dishUnitGrams,
  dishUnits,
  eatenOf,
  findDish,
  lastSplit,
  MEAL_TITLES,
  useWeekMeals,
  weekStart,
  type MealType,
} from '@/lib/day';
import { queryClient, queryKeys } from '@/lib/query';
import { colors, fonts, macroColors, radii, spacing } from '@/theme';

type Params = {
  date: string;
  /** Existing dish. */
  id?: string;
  /** New dish: the meal (empty = a new one of `type`) and what is served: a cooking session, a recipe or a product. */
  type?: MealType;
  meal?: string;
  session?: string;
  recipe?: string;
  product?: string;
};

/** What the screen shows about the dish: the stored copy, or the source as it is now (new dish). */
type DishInfo = {
  name: string;
  /** "Готовка 15 ноября · 1 100 г", "Рецепт", "Продукт", "McDonald's". */
  source: string;
  per100: Nutrients;
  rawWeight: boolean;
  /** Grams per unit (products); `{}` = grams only. */
  units: ProductUnits;
  /** One portion = the whole recipe (recipes only). */
  portionG: number | null;
  /** Fast-food chain of a product dish. */
  restaurant: Restaurant | null;
};

const sessionSource = (date: string, weightG: number | null) =>
  `Готовка ${formatDayMonth(fromISODate(date))}${weightG ? ` · ${formatGrams(weightG)}` : ''}`;

/** Per member: switched on, grams, the unit the amount is entered in. */
type Portion = { on: boolean; grams: number; unit: DishUnit };
type Split = Record<string, Portion>;

/** New dish: everyone on at 0 (in portions for a recipe, pieces for a product when it has them). */
function initialSplit(
  members: readonly FamilyMemberDto[],
  consumptions: readonly ConsumptionDto[] | null,
  measure: DishInfo,
): Split {
  const split: Split = {};
  for (const m of members) {
    const c = consumptions?.find((x) => x.memberId === m.id);
    if (consumptions) {
      const unit = c?.unit && dishUnitGrams(measure, c.unit) != null ? c.unit : 'g';
      split[m.id] = { on: !!c, grams: c?.grams ?? 0, unit: c ? unit : defaultDishUnit(measure) };
    } else {
      const unit = defaultDishUnit(measure);
      split[m.id] = { on: true, grams: 0, unit };
    }
  }
  return split;
}

/**
 * «Разделить»: what the checked members have entered in total (one portion while nothing is entered) shared
 * equally between them, in pieces. Null when there is nothing to share (fewer than two checked, no piece weight).
 */
function evenSplit(split: Split, measure: DishInfo): { split: Split; pieces: number; people: number } | null {
  const piece = dishUnitGrams(measure, 'pieceM');
  const on = Object.entries(split).filter(([, s]) => s.on);
  if (!piece || on.length < 2) return null;
  const entered = on.reduce((g, [, s]) => g + s.grams, 0);
  const total = entered > 0 ? entered : piece;
  const next: Split = { ...split };
  for (const [id, s] of on) next[id] = { ...s, grams: total / on.length, unit: 'pieceM' };
  return { split: next, pieces: total / piece, people: on.length };
}

/** Split a dish between family members (`Distribute`): a new dish of a meal, or who ate how much of an existing one. */
export default function DishScreen() {
  const {
    date,
    id,
    type = 'lunch',
    meal = '',
    session: sessionId,
    recipe: recipeId,
    product: productId,
  } = useLocalSearchParams<Params>();
  const meals = useWeekMeals(date);
  // «Как в прошлый раз» looks through this week and the one before.
  const prevWeek = useWeekMeals(shiftISODate(weekStart(date), -7));
  const members = useFamilyMembers(date);
  const sessions = useQuery({ queryKey: queryKeys.cooking, queryFn: api.cookingList, enabled: !id && !!sessionId });
  const products = useQuery({
    queryKey: queryKeys.products,
    queryFn: api.products,
    enabled: !id && (!!productId || !!recipeId),
  });
  const recipes = useQuery({ queryKey: queryKeys.recipes, queryFn: api.recipes, enabled: !id && !!recipeId });

  const found = id && meals.data ? findDish(meals.data, id) : null;
  const session = sessionId ? sessions.data?.find((s) => s.id === sessionId) : undefined;
  const product = productId ? products.data?.find((p) => p.id === productId) : undefined;
  const recipe = recipeId ? recipes.data?.find((r) => r.id === recipeId) : undefined;

  const info = useMemo<DishInfo | null>(() => {
    if (found) {
      const d = found.dish;
      const source = d.sourceDate
        ? sessionSource(d.sourceDate, d.weightG)
        : d.recipeId
          ? `Рецепт${d.weightG ? ` · порция ${formatGrams(d.weightG)}` : ''}`
          : d.restaurant
            ? restaurantLabels[d.restaurant]
            : d.productId
              ? 'Продукт'
              : '';
      const portionG = !d.sourceDate && d.weightG ? d.weightG : null;
      return {
        name: d.name,
        source,
        per100: d.nutrients,
        rawWeight: d.rawWeight,
        units: d.units,
        portionG,
        restaurant: d.restaurant,
      };
    }
    if (session) {
      const t = cookingTotals(session.items, cookedWeight(session.grossWeightG, session.potWeightG));
      return {
        name: session.name,
        source: sessionSource(session.date, t.weightG),
        per100: t.per100,
        rawWeight: !t.weighed,
        units: {},
        portionG: null,
        restaurant: null,
      };
    }
    if (recipe && products.data) {
      const t = recipeTotals(recipe.items, new Map(products.data.map((p) => [p.id, p])));
      return {
        name: recipe.name,
        source: `Рецепт · порция ${formatGrams(t.grams)}`,
        per100: t.per100,
        rawWeight: false,
        units: {},
        portionG: t.grams > 0 ? t.grams : null,
        restaurant: null,
      };
    }
    if (product) {
      return {
        name: product.name,
        source: product.restaurant ? restaurantLabels[product.restaurant] : 'Продукт',
        per100: product.nutrients,
        rawWeight: false,
        units: product.units,
        portionG: null,
        restaurant: product.restaurant,
      };
    }
    return null;
  }, [found, session, recipe, product, products.data]);

  const previous = useMemo(
    () =>
      id
        ? null
        : lastSplit([...(prevWeek.data ?? []), ...(meals.data ?? [])], { sessionId, recipeId, productId }, date),
    [id, prevWeek.data, meals.data, sessionId, recipeId, productId, date],
  );

  const eatenElsewhere = useMemo(() => dayEaten(meals.data ?? [], date, id), [meals.data, date, id]);

  // Name and KBJU edited for this dish only; null = as stored (existing dish) or as the source (new one).
  const [look, setLook] = useState<DishLook | null>(null);
  const [editing, setEditing] = useState(false);
  const stored = info ? { name: info.name, nutrients: info.per100 } : null;
  const original = found?.dish.original ?? stored;
  const shown = look ?? stored;
  const edited = !!shown && !!original && !sameLook(shown, original);
  // Sent only when it changes what is stored (an old server ignores it).
  const lookEdit = look && stored && !sameLook(look, stored) ? { name: look.name, nutrients: look.nutrients } : {};
  const closeEditor = useCallback(() => setEditing(false), []);
  const saveLook = useCallback((next: DishLook) => {
    setLook(next);
    setEditing(false);
  }, []);

  const [split, setSplit] = useState<Split | null>(null);
  const ready = info && members.data && (!id || found);
  if (ready && !split) setSplit(initialSplit(members.data, found ? found.dish.consumptions : null, info));

  const consumptions = useMemo<ConsumptionInput[]>(() => {
    if (!split || !info) return [];
    const own = Object.entries(split).flatMap(([memberId, s]): ConsumptionInput[] => {
      if (!s.on || s.grams <= 0) return [];
      const per = dishUnitGrams(info, s.unit);
      return [{ memberId, grams: s.grams, amount: per && s.unit !== 'g' ? s.grams / per : null, unit: s.unit }];
    });
    // Members no longer on the list (archived) keep what they ate.
    const known = new Set(Object.keys(split));
    const kept = found ? found.dish.consumptions.filter((c) => !known.has(c.memberId)) : [];
    return [...own, ...kept];
  }, [split, found, info]);

  const done = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.meals });
    queryClient.invalidateQueries({ queryKey: queryKeys.cooking });
    router.back();
  };
  const onError = (e: unknown) => Alert.alert('Не получилось', familyErrorMessage(e));
  const save = useMutation({
    mutationFn: () =>
      id
        ? api.updateDish(id, { consumptions, ...lookEdit })
        : api.addDish({
            date,
            mealId: meal || null,
            type,
            source: productId ? { productId } : recipeId ? { recipeId } : { sessionId: sessionId ?? '' },
            consumptions,
            ...lookEdit,
          }),
    onSuccess: done,
    onError,
  });
  const remove = useMutation({ mutationFn: () => api.deleteDish(id ?? ''), onSuccess: done, onError });
  const busy = save.isPending || remove.isPending;

  const confirmRemove = () =>
    Alert.alert(`Убрать «${info?.name ?? 'блюдо'}» из приёма пищи?`, undefined, [
      { text: 'Отмена', style: 'cancel' },
      { text: 'Убрать', style: 'destructive', onPress: () => remove.mutate() },
    ]);

  const mealType = found?.meal.type ?? type;
  const subtitle = `${MEAL_TITLES[mealType]} · ${formatDayTitle(date, todayISO())}`;

  const loading =
    meals.isPending ||
    members.isPending ||
    (!id && !!sessionId && sessions.isPending) ||
    (!id && (!!productId || !!recipeId) && products.isPending) ||
    (!id && !!recipeId && recipes.isPending);
  const failed = meals.isError || members.isError || sessions.isError || products.isError || recipes.isError;
  let body;
  if (loading) {
    body = (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  } else if (failed) {
    body = (
      <StateMessage
        icon="wifi-off"
        title="Нет связи с сервером"
        text="Приложение работает только онлайн. Проверьте интернет."
        actionTitle="Повторить"
        onAction={() => {
          if (meals.isError) meals.refetch();
          if (members.isError) members.refetch();
          if (sessions.isError) sessions.refetch();
          if (products.isError) products.refetch();
          if (recipes.isError) recipes.refetch();
        }}
      />
    );
  } else if (!info || !shown || !split || !members.data) {
    body = <StateMessage icon="silverware-variant" title="Блюдо не найдено" text="Возможно, его уже убрали." />;
  } else {
    const total = consumptions.reduce((g, c) => g + c.grams, 0);
    const unitOptions = dishUnits(info);
    // Fast food is often shared: one fries between two.
    const even = info.restaurant ? evenSplit(split, info) : null;
    body = (
      <>
        <Card style={styles.summary}>
          <View style={styles.nameRow}>
            <Text variant="h3" style={styles.name}>{shown.name}</Text>
            <IconButton
              icon={edited ? 'pencil' : 'pencil-outline'}
              variant="plain"
              color={edited ? colors.warn : colors.textMuted}
              label="Изменить название и КБЖУ"
              onPress={() => setEditing(true)}
            />
          </View>
          <View style={styles.metaRow}>
            {info.source ? <Text variant="caption">{info.source}</Text> : null}
            {info.rawWeight ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText} color={colors.warn}>сырой вес</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.stats}>
            <Stat label="ккал" value={formatInt(shown.nutrients.kcal)} color={macroColors.kcal} />
            <Stat label="белки" value={formatOne(shown.nutrients.protein)} color={macroColors.protein} />
            <Stat label="жиры" value={formatOne(shown.nutrients.fat)} color={macroColors.fat} />
            <Stat label="углев." value={formatOne(shown.nutrients.carbs)} color={macroColors.carbs} />
          </View>
          <Text variant="caption">На 100 г</Text>
        </Card>

        <Card style={styles.split}>
          <View style={styles.splitHead}>
            <Text variant="h3" style={styles.splitTitle}>Кто сколько съест</Text>
            <Text style={styles.sum}>{formatGrams(total)}</Text>
          </View>
          {previous || even ? (
            <View style={styles.quick}>
              {previous ? (
                <Button
                  title="Как в прошлый раз"
                  variant="soft"
                  onPress={() => setSplit(initialSplit(members.data ?? [], previous, info))}
                />
              ) : null}
              {even ? (
                <Button
                  title={`Разделить ${formatNumberInput(even.pieces)} шт на ${even.people}`}
                  variant="soft"
                  onPress={() => setSplit(even.split)}
                />
              ) : null}
            </View>
          ) : null}
          {members.data.length ? (
            members.data.map((m) => {
              const s = split[m.id] ?? { on: false, grams: 0, unit: 'g' };
              return (
                <PortionRow
                  key={m.id}
                  member={m}
                  on={s.on}
                  grams={s.grams}
                  unit={s.unit}
                  units={unitOptions}
                  measure={info}
                  per100={shown.nutrients}
                  eatenElsewhere={eatenOf(eatenElsewhere, m.id)}
                  onToggle={() => setSplit({ ...split, [m.id]: { ...s, on: !s.on } })}
                  onChange={(next) => setSplit({ ...split, [m.id]: { ...s, on: true, ...next } })}
                />
              );
            })
          ) : (
            <Text variant="caption">Добавьте членов семьи на вкладке «Семья».</Text>
          )}
        </Card>
      </>
    );
  }

  if (editing && shown && original) {
    return <DishEditor value={shown} original={original} onDone={saveLook} onClose={closeEditor} />;
  }

  const saveTitle = id ? 'Сохранить' : `Сохранить в ${MEAL_TITLES[mealType].toLowerCase()}`;
  return (
    <Screen
      title={id ? 'Блюдо' : 'Новое блюдо'}
      onBack={() => router.back()}
      actions={
        id && found ? (
          <IconButton
            icon="trash-can-outline"
            variant="plain"
            color={colors.textMuted}
            label="Убрать из приёма пищи"
            disabled={busy}
            onPress={confirmRemove}
          />
        ) : undefined
      }
      footer={
        <StickyFooter>
          <Button
            title={saveTitle}
            large
            disabled={busy || !info || consumptions.length === 0}
            onPress={() => save.mutate()}
          />
        </StickyFooter>
      }>
      <Text variant="label" color={colors.textMuted} style={styles.subtitle}>{subtitle}</Text>
      {body}
    </Screen>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue} color={color}>{value}</Text>
      <Text variant="caption">{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: 48, alignItems: 'center' },
  subtitle: { marginTop: -spacing.sm },
  summary: { gap: spacing.sm },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginVertical: -spacing.sm },
  name: { flex: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  badge: { borderRadius: radii.pill, paddingHorizontal: 6, paddingVertical: 1, backgroundColor: colors.warnSoft },
  badgeText: { fontFamily: fonts.bodySemibold, fontSize: 11 },
  stats: { flexDirection: 'row' },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: { fontFamily: fonts.bodyBold, fontSize: 18 },
  split: { paddingBottom: spacing.sm },
  splitHead: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm, paddingBottom: spacing.sm },
  splitTitle: { flex: 1 },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  sum: { fontFamily: fonts.bodySemibold, fontSize: 13 },
});

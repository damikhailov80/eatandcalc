import { formatDayTitle, RESTAURANTS, restaurantLabels, todayISO, type ProductDto, type Restaurant } from '@eatandcalc/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, StyleSheet, View, type ListRenderItem } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CookingRow } from '@/components/cooking/CookingRow';
import { ProductRow } from '@/components/products/ProductRow';
import { RecipeRow } from '@/components/recipes/RecipeRow';
import { Card, Chip, ChipRow, IconButton, SearchField, SegmentedControl, StateMessage, Text } from '@/components/ui';
import { api } from '@/lib/api';
import { filterCooking, toCookingView, withDayTitles, type CookingView } from '@/lib/cooking';
import { MEAL_TITLES, type MealType } from '@/lib/day';
import { filterLabels, filterProducts, type ProductFilter } from '@/lib/products';
import { queryKeys } from '@/lib/query';
import { filterRecipes, productsById, toRecipeView, type RecipeFilter, type RecipeView } from '@/lib/recipes';
import { colors, fonts, spacing } from '@/theme';

type Params = { date: string; type: MealType; meal?: string };

type Source = 'cooking' | 'recipes' | 'products' | 'fastfood';
const SOURCES = [
  { value: 'cooking', label: 'Готовки' },
  { value: 'recipes', label: 'Рецепты' },
  { value: 'products', label: 'Продукты' },
  { value: 'fastfood', label: 'Фастфуд' },
] as const;
/** Sources listed from the products query. */
const isProductSource = (s: Source): s is 'products' | 'fastfood' => s === 'products' || s === 'fastfood';
/** «Избранное» / «Все» chips, the same for recipes and products. */
const FILTERS = ['favorites', 'all'] as const satisfies readonly (RecipeFilter & ProductFilter)[];
type FavoritesOrAll = (typeof FILTERS)[number];

/** One line of the list: the current source's items, then «Другие» (matches from the other sources) while searching. */
type Row =
  | { kind: 'others'; key: string }
  | { kind: 'group'; key: string; label: string }
  | { kind: 'empty'; key: string }
  | { kind: 'day'; key: string; date: string }
  | { kind: 'session'; key: string; view: CookingView }
  | { kind: 'recipe'; key: string; view: RecipeView }
  | { kind: 'product'; key: string; product: ProductDto; first: boolean; last: boolean };

const rowKey = (row: Row) => row.key;
/** Product rows stick together as one card; everything else is spaced. */
const Separator = ({ leadingItem }: { leadingItem?: Row }) =>
  leadingItem?.kind === 'product' && !leadingItem.last ? null : <View style={styles.separator} />;
const productRows = (list: readonly ProductDto[], prefix: string): Row[] =>
  list.map((product, i) => ({
    kind: 'product',
    key: `${prefix}-${product.id}`,
    product,
    first: i === 0,
    last: i === list.length - 1,
  }));
const listProps = {
  contentContainerStyle: { padding: spacing.xl },
  keyboardShouldPersistTaps: 'handled',
  keyboardDismissMode: 'on-drag',
  initialNumToRender: 10,
  windowSize: 7,
} as const;

/**
 * "+ Блюдо": what goes into the meal — a cooking session (weighed pot), a recipe (its KBJU per 100 g, e.g. coffee
 * with sugar), a product or a fast-food dish (a product with a chain). Then the split screen replaces this one,
 * so "back" returns to the day.
 */
export default function AddDishScreen() {
  const { date, type, meal = '' } = useLocalSearchParams<Params>();
  const sessions = useQuery({ queryKey: queryKeys.cooking, queryFn: api.cookingList });
  const recipes = useQuery({ queryKey: queryKeys.recipes, queryFn: api.recipes });
  const products = useQuery({ queryKey: queryKeys.products, queryFn: api.products });
  const [source, setSource] = useState<Source>('cooking');
  const [query, setQuery] = useState('');
  const [chosen, setFilter] = useState<FavoritesOrAll | null>(null);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);

  const byId = useMemo(() => productsById(products.data), [products.data]);
  const recipesById = useMemo(() => new Map((recipes.data ?? []).map((r) => [r.id, r])), [recipes.data]);

  const searching = query.trim() !== '';

  // «Избранное» first when there is anything in it; a search looks through everything.
  const favoritesCount = useMemo(() => {
    if (source === 'recipes') return filterRecipes(recipes.data ?? [], byId, { filter: 'favorites', query: '' }).length;
    if (isProductSource(source))
      return filterProducts(products.data ?? [], { kind: source, filter: 'favorites', query: '' }).length;
    return 0;
  }, [source, recipes.data, products.data, byId]);
  const filter: FavoritesOrAll = searching ? 'all' : (chosen ?? (favoritesCount > 0 ? 'favorites' : 'all'));

  const rows = useMemo(() => {
    const rowsOf = (s: Source, current: boolean): Row[] => {
      const prefix = current ? s : `other-${s}`;
      if (s === 'cooking')
        return withDayTitles(filterCooking(sessions.data ?? [], query).map((v) => toCookingView(v, recipesById, byId))).map(
          (r) =>
            r.kind === 'day'
              ? { kind: 'day', key: `${prefix}-day-${r.date}`, date: r.date }
              : { kind: 'session', key: `${prefix}-${r.view.session.id}`, view: r.view },
        );
      if (s === 'recipes')
        return filterRecipes(recipes.data ?? [], byId, { filter: current ? filter : 'all', query })
          .filter((r) => !r.hidden)
          .map((r) => ({ kind: 'recipe', key: `${prefix}-${r.id}`, view: toRecipeView(r, byId) }));
      const list = filterProducts(products.data ?? [], {
        kind: s,
        filter: current ? filter : 'all',
        restaurant: current && s === 'fastfood' ? restaurant : null,
        query,
      });
      return productRows(list, prefix);
    };
    const own = rowsOf(source, true);
    if (!searching) return own;
    const others = SOURCES.filter((o) => o.value !== source).flatMap((o) => {
      const found = rowsOf(o.value, false);
      return found.length ? [{ kind: 'group', key: `group-${o.value}`, label: o.label } as Row, ...found] : [];
    });
    if (!others.length) return own;
    return [...(own.length ? own : [{ kind: 'empty', key: 'empty' } as Row]), { kind: 'others', key: 'others' } as Row, ...others];
  }, [source, searching, query, filter, restaurant, sessions.data, recipes.data, products.data, recipesById, byId]);

  const pickSession = useCallback(
    (v: CookingView) => router.replace({ pathname: '/day/dish', params: { date, type, meal, session: v.session.id } }),
    [date, type, meal],
  );
  const pickRecipe = useCallback(
    (v: RecipeView) => router.replace({ pathname: '/day/dish', params: { date, type, meal, recipe: v.recipe.id } }),
    [date, type, meal],
  );
  const pickProduct = useCallback(
    (p: ProductDto) => router.replace({ pathname: '/day/dish', params: { date, type, meal, product: p.id } }),
    [date, type, meal],
  );

  const today = todayISO();
  const renderRow = useCallback<ListRenderItem<Row>>(
    ({ item }) => {
      switch (item.kind) {
        case 'others':
          return <Text variant="h2" style={styles.others}>Другие</Text>;
        case 'group':
          return <Text variant="caption" style={styles.group}>{item.label}</Text>;
        case 'empty':
          return (
            <Card>
              <Text variant="h3">Ничего не нашлось</Text>
            </Card>
          );
        case 'day':
          return <Text variant="h3" style={styles.day}>{formatDayTitle(item.date, today)}</Text>;
        case 'session':
          return <CookingRow view={item.view} onPress={pickSession} />;
        case 'recipe':
          return <RecipeRow view={item.view} onPress={pickRecipe} />;
        case 'product':
          return <ProductRow product={item.product} first={item.first} last={item.last} onPress={pickProduct} />;
      }
    },
    [today, pickSession, pickRecipe, pickProduct],
  );

  // The search stays: it shows what matches in the new source too.
  const changeSource = (next: Source) => {
    setSource(next);
    setFilter(null);
    setRestaurant(null);
  };

  const placeholder = {
    cooking: 'Название готовки',
    recipes: 'Рецепт или продукт',
    products: 'Поиск продукта',
    fastfood: 'Поиск блюда',
  }[source];
  const header = (
    <>
      <SearchField value={query} onChangeText={setQuery} placeholder={placeholder} />
      {source === 'cooking' || searching ? null : (
        <ChipRow>
          {FILTERS.map((f) => (
            <Chip key={f} label={filterLabels[f]} selected={f === filter} onPress={() => setFilter(f)} />
          ))}
        </ChipRow>
      )}
      {source === 'fastfood' ? (
        <ChipRow>
          {RESTAURANTS.map((r) => (
            <Chip
              key={r}
              label={restaurantLabels[r]}
              selected={r === restaurant}
              onPress={() => setRestaurant(r === restaurant ? null : r)}
            />
          ))}
        </ChipRow>
      ) : null}
    </>
  );
  const empty = (
    <Card>
      <Text variant="h3">{searching || source !== 'cooking' ? 'Ничего не нашлось' : 'Готовок пока нет'}</Text>
    </Card>
  );

  let body;
  if (sessions.isPending || recipes.isPending || products.isPending) {
    body = (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  } else if (sessions.isError || recipes.isError || products.isError) {
    body = (
      <StateMessage
        icon="wifi-off"
        title="Нет связи с сервером"
        text="Приложение работает только онлайн. Проверьте интернет."
        actionTitle="Повторить"
        onAction={() => {
          if (sessions.isError) sessions.refetch();
          if (recipes.isError) recipes.refetch();
          if (products.isError) products.refetch();
        }}
      />
    );
  } else {
    body = (
      <FlatList
        data={rows}
        keyExtractor={rowKey}
        renderItem={renderRow}
        ItemSeparatorComponent={Separator}
        ListHeaderComponent={header}
        ListHeaderComponentStyle={styles.listHeader}
        ListEmptyComponent={empty}
        {...listProps}
      />
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={styles.root} behavior="height">
        <View style={styles.header}>
          <IconButton icon="chevron-left" label="Назад" variant="plain" onPress={() => router.back()} />
          <View style={styles.headerText}>
            <Text style={styles.title}>{`В «${MEAL_TITLES[type] ?? 'приём пищи'}»`}</Text>
            <Text variant="caption">{formatDayTitle(date, today)}</Text>
          </View>
        </View>
        <SegmentedControl
          options={SOURCES}
          value={source}
          onChange={changeSource}
          accessibilityLabel="Что добавить"
          style={styles.sources}
        />
        {body}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  headerText: { flex: 1 },
  title: { fontSize: 20, fontFamily: fonts.headingHeavy },
  sources: { marginTop: spacing.md, marginHorizontal: spacing.xl },
  day: { marginTop: spacing.sm },
  others: { marginTop: spacing.xl },
  group: { marginTop: spacing.xs, textTransform: 'uppercase' },
  listHeader: { gap: spacing.md, marginBottom: spacing.md },
  separator: { height: 10 },
});

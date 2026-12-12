import { NutrientsSchema, type DishOriginal } from '@eatandcalc/shared';
import { useEffect, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

import {
  NutrientsCard,
  nutrientsText,
  parseNutrientsDraft,
  sameNutrients,
  type NutrientsDraft,
} from '@/components/products/ProductForm';
import { Button, Screen, StickyFooter, TextField } from '@/components/ui';

/** A dish's name and KBJU per 100 g. */
export type DishLook = DishOriginal;

export const sameLook = (a: DishLook, b: DishLook) => a.name === b.name && sameNutrients(a.nutrients, b.nutrients);

export type DishEditorProps = {
  value: DishLook;
  /** As copied from the source: «Как было». */
  original: DishLook;
  onDone: (value: DishLook) => void;
  onClose: () => void;
};

/** Name and KBJU per 100 g of this dish in the meal only: the product, recipe or cooking session stay as they are. */
export function DishEditor({ value, original, onDone, onClose }: DishEditorProps) {
  const [name, setName] = useState(value.name);
  const [nutrients, setNutrients] = useState<NutrientsDraft>(() => nutrientsText(value.nutrients));

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  const parsed = parseNutrientsDraft(nutrients);
  const valid = parsed != null && NutrientsSchema.safeParse(parsed).success;
  const trimmed = name.trim();
  const ready = valid && trimmed.length > 0;
  const asOriginal = parsed != null && sameLook({ name: trimmed, nutrients: parsed }, original);

  return (
    <Screen
      title="Блюдо"
      onBack={onClose}
      footer={
        <StickyFooter>
          <Button
            title="Готово"
            large
            disabled={!ready}
            onPress={() => parsed && ready && onDone({ name: trimmed, nutrients: parsed })}
          />
        </StickyFooter>
      }>
      <TextField
        label="Название"
        value={name}
        onChangeText={setName}
        placeholder="Например, Колбаса докторская"
        maxLength={80}
        autoCapitalize="sentences"
      />
      <NutrientsCard value={nutrients} onChange={setNutrients} />
      {asOriginal ? null : (
        <View style={styles.reset}>
          <Button
            title="Как было"
            variant="soft"
            onPress={() => {
              setName(original.name);
              setNutrients(nutrientsText(original.nutrients));
            }}
          />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  reset: { alignItems: 'flex-start' },
});
